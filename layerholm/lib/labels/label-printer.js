// Control network label printers directly (function "label_printer", off by default, test phase).
//
// Flow: The browser draws the label (the existing SVG labels) into a black-and-white image at the resolution of the
// printer and sends the dots here. The server translates them into the language of the printer and sends them over
// TCP (port 9100, "RAW") to the printer. No driver, no third-party library.
//
//   Brother QL (QL-700/710W/720NW/800/810W/820NWB, QL-1100/1110NWB): raster commands per Brother's "Raster Command
//     Reference" – initialize, raster mode, media info, cutting, per image line "g" + bytes, finally print (0x1A).
//     Brother expects every line mirrored and with a fixed margin on the right (per label width, see MEDIA).
//   ZPL (Zebra and compatible, e.g. TSC/Godex with ZPL emulation): ^XA … ^GFA (graphic as hex) … ^XZ.
//
// Other printers (Dymo, Niimbot, USB printers …): via the normal print dialog of the browser (system printer) – not via this file.
// Settings: label_printers = [{ id, name, type: brother_ql|zpl, host, port, model, media, dpi }]
import { strictNumber } from '../core/input-values.js';
import { brokenAddress } from '../util/util.js';
import net from 'node:net';
import { settingSet } from '../core/setting-save.js';
import { mustExist } from '../http/http-error.js';
import { cutText } from '../../shared/cut-text.js';

// Brother labels: width/length in mm, printable dots (300 dpi), margin on the right in dots, continuous or die-cut
export const BROTHER_MEDIA = {
  '62': { label: '62 mm endlos (DK-22205)', w: 62, l: 0, dots: 696, len: 0, offset: 12, die: false },
  '29': { label: '29 mm endlos (DK-22210)', w: 29, l: 0, dots: 306, len: 0, offset: 6, die: false },
  '38': { label: '38 mm endlos (DK-22225)', w: 38, l: 0, dots: 413, len: 0, offset: 12, die: false },
  '50': { label: '50 mm endlos (DK-22223)', w: 50, l: 0, dots: 554, len: 0, offset: 12, die: false },
  '62x29': { label: '62 × 29 mm Einzeletiketten (DK-11209)', w: 62, l: 29, dots: 696, len: 271, offset: 12, die: true },
  '29x90': { label: '29 × 90 mm Adressetiketten (DK-11201)', w: 29, l: 90, dots: 306, len: 991, offset: 6, die: true },
  '62x100': { label: '62 × 100 mm Versandetiketten (DK-11202)', w: 62, l: 100, dots: 696, len: 1109, offset: 12, die: true },
  '102': { label: '102 mm endlos (DK-22243, nur QL-1100/1110)', w: 102, l: 0, dots: 1164, len: 0, offset: 12, die: false, wide: true },
};
// print head: QL-7xx/8xx 720 dots (90 bytes per line), QL-1100/1110 1296 dots (162 bytes)
const BROTHER_MODELS = { 'QL-700': 90, 'QL-710W': 90, 'QL-720NW': 90, 'QL-800': 90, 'QL-810W': 90, 'QL-820NWB': 90, 'QL-1100': 162, 'QL-1110NWB': 162 };

/**
  * Black-and-white page: 1 bit per dot, 1 = black, rows padded to full bytes, most significant bit on the left.
 * @typedef {{ w: number, h: number, bits: Buffer }} LabelPage
 */

/**
 * @typedef {object} BrotherMedium label kind (see BROTHER_MEDIA)
 * @property {string} label
 * @property {number} w width mm
  * @property {number} l length mm (0 = continuous)
 * @property {number} dots printable dots
 * @property {number} len lines per die-cut label
 * @property {number} offset right margin in dots
 * @property {boolean} die die-cut?
  * @property {boolean} [wide] only for wide print heads
 */

/**
 * Bytes per image line.
 * @param {number} w width in dots
 * @returns {number}
 */
const rowBytes = (w) => Math.ceil(w / 8);

/** Dot of a page: 1 = black, 0 = white. @param {LabelPage} p @param {number} x @param {number} y @returns {number} */
const pixel = (p, x, y) => (p.bits[y * rowBytes(p.w) + (x >> 3)] >> (7 - (x & 7))) & 1;
const MAX_COPIES = 50;
const DEFAULT_HEAD_BYTES = 90;
const WIDE_HEAD_BYTES = 162;
const CONTINUOUS_FEED_DOTS = 35; // feed margin for continuous tape
const BROTHER_DPI = 300;
const ZPL_DEFAULT_DPI = 203;
const BROTHER_DEFAULT_MODEL = 'QL-820NWB';
const BROTHER_DEFAULT_MEDIA = '62';
/** Null bytes before initializing: clear a half-transferred job in the printer (wide head needs more) */
const CLEAR_BYTES = { normal: 200, wide: 400 };
const SEND_TIMEOUT_MS = 15000;
const SEND_GRACE_MS = 1000;        // after the last byte: time for a reset to show up
const TEST_FRAME_DOTS = 4;       // frame width of the test page
const TEST_SQUARE_START = 10;    // distance of the marker square from the edge
const TEST_SQUARE_MAX = 60;      // at most this large (otherwise a quarter of the page)
/** Limit copies to 1 up to MAX_COPIES. @param {number} copies @returns {number} */
const clampCopies = (copies) => Math.max(1, Math.min(MAX_COPIES, copies));

/**
  * Commands before each page: raster mode, media info, cutting, margin, no compression.
 * @param {BrotherMedium} m
 * @param {number} lines image lines of the page
 * @param {number} pageIndex 0 = first page
 * @returns {Buffer[]}
 */
function brotherPageHeader(m, lines, pageIndex) {
  // Media info: valid fields (kind, width, length, quality), kind (0x0A continuous, 0x0B die-cut), width, length, rows, page
  const mediaInfo = Buffer.from([0x1b, 0x69, 0x7a, 0x8e, m.die ? 0x0b : 0x0a, m.w, m.l, 0, 0, 0, 0, pageIndex === 0 ? 0 : 1, 0]);
  mediaInfo.writeUInt32LE(lines, 7);
  return [
    Buffer.from([0x1b, 0x69, 0x61, 0x01]), // raster mode
    mediaInfo,
    Buffer.from([0x1b, 0x69, 0x4d, 0x40]), // cut automatically
    Buffer.from([0x1b, 0x69, 0x41, 0x01]), // after every label
    Buffer.from([0x1b, 0x69, 0x4b, 0x08]), // cut at the end
    Buffer.from([0x1b, 0x69, 0x64, m.die ? 0 : CONTINUOUS_FEED_DOTS, 0]), // feed margin
    Buffer.from([0x4d, 0x00]), // no compression
  ];
}

/**
  * One image line for the print head: mirrored and shifted right by the margin of the medium.
 * @param {LabelPage} p
 * @param {number} y line
 * @param {number} width used width in dots
 * @param {BrotherMedium} m
 * @param {number} headBytes bytes per line of the print head
 * @returns {Buffer}
 */
function brotherGridLine(p, y, width, m, headBytes) {
  const line = Buffer.alloc(headBytes);
  if (y >= p.h) return line; // die-cut labels: rest of the label length empty
  for (let x = 0; x < width; x++) {
    if (!pixel(p, x, y)) continue;
    const b = m.offset + (width - 1 - x);
    line[b >> 3] |= 0x80 >> (b & 7);
  }
  return line;
}

/**
 * Pages as Brother QL raster data.
 * @param {Array<{ w: number, h: number, bits: Buffer }>} pages
 * @param {{ model?: string, media?: string, copies?: number }} [options]
 * @returns {Buffer}
 */
export function brotherGrid(pages, { model = BROTHER_DEFAULT_MODEL, media = BROTHER_DEFAULT_MEDIA, copies = 1 } = {}) {
  const m = BROTHER_MEDIA[media];
  if (!m) throw new Error('Unbekannte Etikettenart');
  const headBytes = BROTHER_MODELS[model] || DEFAULT_HEAD_BYTES;
  if (m.wide && headBytes < WIDE_HEAD_BYTES) throw new Error('102-mm-Etiketten gehen nur mit QL-1100/1110');
  /** @type {Buffer[]} */
  const parts = [Buffer.alloc(headBytes === WIDE_HEAD_BYTES ? CLEAR_BYTES.wide : CLEAR_BYTES.normal), Buffer.from([0x1b, 0x40])]; // clear the buffer, initialize
  const all = [];
  for (let c = 0; c < clampCopies(copies); c++) all.push(...pages);
  all.forEach((p, i) => {
    const width = Math.min(p.w, m.dots);
    const lines = m.die ? m.len : p.h;
    parts.push(...brotherPageHeader(m, lines, i));
    for (let y = 0; y < lines; y++) parts.push(Buffer.from([0x67, 0x00, headBytes]), brotherGridLine(p, y, width, m, headBytes));
    parts.push(Buffer.from([i === all.length - 1 ? 0x1a : 0x0c])); // print (last page with feed) or next page
  });
  return Buffer.concat(parts);
}

/**
 * Pages as ZPL (per page ^XA … ^GFA graphic … ^XZ).
 * @param {LabelPage[]} pages
  * @param {{ copies?: number, dpi?: number }} [options] dpi is only assumed (ZPL counts in dots)
 * @returns {Buffer}
 */
export function zplGrid(pages, { copies = 1, dpi = ZPL_DEFAULT_DPI } = {}) {
  return Buffer.from(pages.map((p) => {
    const bytesPerRow = rowBytes(p.w);
    const total = bytesPerRow * p.h;
    const hex = p.bits.subarray(0, total).toString('hex').toUpperCase();
    return `^XA^CI28^PW${p.w}^LL${p.h}^LH0,0^FO0,0^GFA,${total},${total},${bytesPerRow},${hex}^FS^PQ${clampCopies(copies)}^XZ\n`;
  }).join(''), 'latin1');
}

/**
 * Why the label printer did not take the data, in German.
 * @param {NodeJS.ErrnoException} e socket error
 * @param {string} host
 * @param {number} port
 * @returns {string}
 */
function sendReason(e, host, port) {
  const code = String(e.code || e.message);
  if (code === 'ECONNREFUSED') return `${host}:${port} lehnt ab (Drucker aus oder anderer Port?)`;
  if (code === 'ECONNRESET' || code === 'EPIPE') return `${host}:${port} hat die Verbindung abgebrochen. Prüfe am Drucker, ob das Etikett vollständig kam`;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `Den Namen ${host} kennt das Netz nicht. Prüfe die Adresse`;
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH' || code === 'EHOSTDOWN') return `${host} ist nicht erreichbar. Ist der Drucker eingeschaltet und im Netz?`;
  return code === 'ETIMEDOUT' ? `${host}:${port} antwortet nicht` : `${host}:${port}: Verbindung fehlgeschlagen (${code})`;
}

/**
 * Raw data to the printer (TCP, usually port 9100). The port answers nothing: success means the printer closed the connection in order, or
 * reported no error for a moment after the last byte (a reset would arrive by then).
 * @param {string} host
 * @param {number} port
 * @param {Buffer} data
 * @param {number} [timeoutMs]
 * @returns {Promise<{ ok: true, bytes: number }>}
 * @throws {Error} if the printer does not answer or rejects
 */
export function sendRaw(host, port, data, timeoutMs = SEND_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    let grace = /** @type {NodeJS.Timeout|undefined} */ (undefined);
    /** Settle once: timers off, error or success. */
    const finish = (/** @type {string} */ reason) => {
      clearTimeout(timer);
      clearTimeout(grace);
      socket.destroy();
      if (reason) reject(new Error(reason)); else resolve({ ok: true, bytes: data.length });
    };
    const timer = setTimeout(() => finish(`${host}:${port} antwortet nicht`), timeoutMs);
    socket.on('error', (e) => finish(sendReason(e, host, port)));
    socket.on('close', (failed) => { if (!failed && socket.writableFinished) finish(''); else finish(sendReason({ name: '', message: '', code: 'ECONNRESET' }, host, port)); });
    socket.resume(); // status bytes a printer might send are read and dropped, otherwise its closing is never seen
    socket.on('connect', () => socket.end(data, () => { grace = setTimeout(() => finish(''), SEND_GRACE_MS); }));
  });
}

/**
  * Test page: frame, diagonals and stripes – shows alignment, margin and mirroring.
 * @param {number} w width in dots
  * @param {number} h height in dots
 * @returns {LabelPage}
 */
export function testPage(w, h) {
  const bytesPerRow = rowBytes(w), bits = Buffer.alloc(bytesPerRow * h);
  const set = (x, y) => { if (x >= 0 && y >= 0 && x < w && y < h) bits[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7); };
  for (let x = 0; x < w; x++) for (let k = 0; k < TEST_FRAME_DOTS; k++) { set(x, k); set(x, h - 1 - k); }
  for (let y = 0; y < h; y++) for (let k = 0; k < TEST_FRAME_DOTS; k++) { set(k, y); set(w - 1 - k, y); }
  for (let i = 0; i < Math.min(w, h); i++) { set(i, i); set(i + 1, i); }
  // filled square at the top left: shows whether the label arrives mirrored
  const start = TEST_SQUARE_START, maxSize = TEST_SQUARE_MAX;
  for (let y = start; y < start + Math.min(maxSize, h / 4); y++) for (let x = start; x < start + Math.min(maxSize, w / 4); x++) set(x, y);
  return { w, h, bits };
}

const MAX_PRINTERS = 10;
const DEFAULT_RAW_PORT = 9100;
const MAX_PAGES = 50;
// Upper limits against mistakes (and against huge print jobs in memory): at most 100 labels per job
// (pages × copies) and 50 000 image lines in total (≈ 6 m of continuous tape at 300 dpi)
const MAX_LABELS_PER_JOB = 100;
const MAX_LINES_PER_JOB = 50000;
const MAX_PAGE_W = 2000;
const MAX_PAGE_H = 5000;
const ZPL_DPIS = [ZPL_DEFAULT_DPI, 300, 600];
const MAX_PORT = 65535;
const MM_PER_INCH = 25.4;
const MAX_ID_CHARS = 20;
const MAX_NAME_CHARS = 40;
const ZPL_LABEL_MM = { minW: 10, maxW: 120, defaultW: 62, minH: 10, maxH: 300, defaultH: 29 }; // label size for ZPL
const PAGE_WIDTH_TOLERANCE_DOTS = 2; // rounding when drawing in the browser

/**
  * Network label printers (Brother QL, ZPL): settings and printing via /api/label-printers.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: import('../core/types.js').SendFn,
 *   readBody: import('../core/types.js').ReadBodyFn,
 *   getSettings: () => Record<string, any>, featOn: (name: string) => boolean, logEvent: Function }} deps
 * @returns {{ handle: Function, list: () => object[] }}
 */
export function createLabelPrinter({ db, HttpError, send, readBody, getSettings, featOn, logEvent }) {
  const list = () => { const value = getSettings().label_printers; return Array.isArray(value) ? value : []; };
  /**
   * Store the printer list in the settings.
   * @param {object[]} printers
   * @returns {any} result of run()
   */
  const save = (printers) => settingSet(db, 'label_printers', printers);
  /**
    * Check one printer from the form and bring it to allowed values.
   * @param {Record<string, any>} p input
   * @param {number} i position in the list
   * @returns {Record<string, any>}
   */
  const cleanPrinter = (p, i) => {
    const type = p.type === 'zpl' ? 'zpl' : 'brother_ql';
    const host = String(p.host || '').trim();
    if (!/^[a-z0-9.-]{1,253}$/i.test(host)) throw new HttpError(400, `Drucker ${i + 1}: Adresse (IP oder Name) fehlt`);
    if (brokenAddress(host) && !list().some((o) => o.host === host)) throw new HttpError(400, `Drucker ${i + 1}: IP-Adresse ungültig (Beispiel: 192.168.1.50)`);
    const port = strictNumber(p.port, `Drucker ${i + 1}: Port`, { min: 1, max: MAX_PORT, whole: true }) ?? DEFAULT_RAW_PORT;
    const id = String(p.id || `ed${Date.now().toString(36)}${i}`).replace(/[^\w-]/g, '').slice(0, MAX_ID_CHARS);
    const name = cutText(String(p.name || '').trim(), MAX_NAME_CHARS) || `Etikettendrucker ${i + 1}`;
    /** @type {Record<string, any>} */
    const out = { id, name, type, host, port };
    if (type === 'brother_ql') {
      out.model = BROTHER_MODELS[p.model] ? p.model : BROTHER_DEFAULT_MODEL;
      out.media = BROTHER_MEDIA[p.media] ? p.media : BROTHER_DEFAULT_MEDIA;
      out.dpi = BROTHER_DPI;
    } else {
      const size = ZPL_LABEL_MM;
      out.dpi = ZPL_DPIS.includes(Number(p.dpi)) ? Number(p.dpi) : ZPL_DEFAULT_DPI;
      // empty = the standard label; unreadable or impossible is refused, not silently replaced
      out.w_mm = strictNumber(p.w_mm, 'Etikett Breite (mm)', { min: size.minW, max: size.maxW }) ?? size.defaultW;
      out.h_mm = strictNumber(p.h_mm, 'Etikett Höhe (mm)', { min: size.minH, max: size.maxH }) ?? size.defaultH;
    }
    return out;
  };
  /** Check the whole printer list from the form. @param {unknown} arr @returns {Record<string, any>[]} */
  const clean = (arr) => {
    if (!Array.isArray(arr) || arr.length > MAX_PRINTERS) throw new HttpError(400, 'Höchstens 10 Etikettendrucker');
    return arr.map(cleanPrinter);
  };
  /**
    * Label size in dots for the browser (it draws the label exactly this large).
   * @param {Record<string, any>} p printer
   * @returns {{ dpi: number, w: number, h: number|null, w_mm: number, h_mm: number|null }}
   */
  const geometry = (p) => {
    if (p.type === 'brother_ql') {
      const m = BROTHER_MEDIA[p.media];
      return { dpi: BROTHER_DPI, w: m.dots, h: m.die ? m.len : null, w_mm: m.w, h_mm: m.l || null };
    }
    return { dpi: p.dpi, w: Math.round((p.w_mm / MM_PER_INCH) * p.dpi), h: Math.round((p.h_mm / MM_PER_INCH) * p.dpi), w_mm: p.w_mm, h_mm: p.h_mm };
  };
  /** Printer for the UI: with label size and readable label kind. @param {Record<string, any>} p @returns {object} */
  const toPublic = (p) => ({
    ...p, geometry: geometry(p),
    media_label: p.type === 'brother_ql' ? BROTHER_MEDIA[p.media].label : `${p.w_mm} × ${p.h_mm} mm, ${p.dpi} dpi`,
  });
  /** Translate pages into the printer language. @param {Record<string, any>} p @param {LabelPage[]} pages @param {number} copies @returns {Buffer} */
  const encode = (p, pages, copies) => (p.type === 'brother_ql'
    ? brotherGrid(pages, { model: p.model, media: p.media, copies })
    : zplGrid(pages, { copies, dpi: p.dpi }));
  const sendToPrinter = (p, data) => sendRaw(p.host, p.port, data).catch((e) => { throw new HttpError(502, e.message); });

  /**
    * Check pages drawn by the browser (size, data amount, fits on the label).
   * @param {unknown} rawPages
    * @param {{ w: number }} geo label size
   * @returns {LabelPage[]}
   */
  function parsePages(rawPages, geo) {
    return (Array.isArray(rawPages) ? rawPages : []).slice(0, MAX_PAGES).map((x) => {
      const w = Math.round(Number(x.w)), h = Math.round(Number(x.h));
      const bits = Buffer.from(String(x.bits || ''), 'base64');
      if (!(w > 0 && w <= MAX_PAGE_W && h > 0 && h <= MAX_PAGE_H) || bits.length < rowBytes(w) * h) throw new HttpError(400, 'Etikett-Bild ungültig');
      if (w > geo.w + PAGE_WIDTH_TOLERANCE_DOTS) throw new HttpError(400, `Etikett ist ${w} Punkte breit, der Drucker kann ${geo.w}`);
      return { w, h, bits };
    });
  }
  /**
    * Print a test label (for continuous tape half as long as wide).
   * @param {import('node:http').ServerResponse} res
   * @param {Record<string, any>} p printer
   * @param {any} me
   * @returns {Promise<any>}
   */
  async function printTest(res, p, me) {
    const geo = geometry(p);
    const result = await sendToPrinter(p, encode(p, [testPage(geo.w, geo.h || Math.round(geo.w / 2))], 1));
    logEvent('info', 'Etiketten', `Testetikett an ${p.name}`, me && me.name);
    return send(res, 200, result);
  }
  /**
    * Print labels drawn by the browser (with upper limits per job).
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {Record<string, any>} p printer
   * @param {any} me
   * @returns {Promise<any>}
   */
  async function printLabels(req, res, p, me) {
    const body = await readBody(req);
    const pages = parsePages(body.pages, geometry(p));
    if (!pages.length) throw new HttpError(400, 'Kein Etikett');
    const copies = strictNumber(body.copies, 'Kopien', { min: 1, max: MAX_COPIES, whole: true }) ?? 1;
    const labels = pages.length * copies;
    if (labels > MAX_LABELS_PER_JOB) throw new HttpError(400, `Zu viele Etiketten auf einmal (${labels}). Höchstens 100 je Druck`);
    if (pages.reduce((n, x) => n + x.h, 0) * copies > MAX_LINES_PER_JOB) throw new HttpError(400, 'Der Druck ist zu lang. Drucke in kleineren Teilen');
    const result = await sendToPrinter(p, encode(p, pages, copies));
    logEvent('info', 'Etiketten', `${pages.length} Etikett(en) an ${p.name}`, me && me.name);
    return send(res, 200, { ...result, labels: pages.length });
  }

  /**
   * Routes /api/label-printers[/<id>/test|"drucken"].
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {string[]} parts path parts
   * @param {any} me logged-in user
   * @returns {Promise<boolean>} true = handled
   */
  async function handle(req, res, parts, me) {
    if (parts[0] !== 'label-printers') return false;
    if (!featOn('label_printer')) throw new HttpError(404, 'Etikettendrucker sind unter Einstellungen › Funktionen ausgeschaltet');
    const method = req.method, id = parts[1], action = parts[2];
    if (!id && method === 'GET') {
      return send(res, 200, { printers: list().map(toPublic), media: BROTHER_MEDIA, models: Object.keys(BROTHER_MODELS) }), true;
    }
    if (!id && method === 'PUT') {
      if (!me || me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
      const printers = clean((await readBody(req)).printers);
      save(printers);
      return send(res, 200, { printers: printers.map(toPublic) }), true;
    }
    const p = mustExist(list().find((x) => x.id === id), 'Etikettendrucker nicht gefunden');
    if (action === 'test' && method === 'POST') return await printTest(res, p, me), true;
    if (action === 'print' && method === 'POST') return await printLabels(req, res, p, me), true;
    throw new HttpError(404, 'Unbekannt');
  }
  return { handle, list };
}
