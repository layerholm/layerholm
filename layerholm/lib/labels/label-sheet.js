// Label sheet: paper labels with a QR code for spools, small parts and compartments as an HTML page for printing
// (or saving as PDF) – for label printers (one label per page) or A4 sheets. Plus color sample tiles as 3MF.
import { qrMatrix } from '../util/qr.js';
import { swatchParts } from '../profiles/pattern-geometry.js';
import { model3mf } from '../library/model-3mf.js';
import { escapeAttribute } from '../core/input-values.js';
import { varietyGroupKey } from '../inventory/varieties.js';
import { qrLink } from '../util/qr-link.js';
import { binOfCode } from '../inventory/bins.js';
import { acceptValue } from '../core/legacy-values.js';
import { MARKET_ITEMS_SQL } from '../inventory/market.js';
import { purchaseHidden } from '../core/view-visibility.js';
import { partLines } from './part-lines.js';

/** Formats: w/h = label in mm; A4 sheets additionally columns, rows, page margins (mx/my) and column gap (gx) */
const FORMATS = {
  '62x29': { w: 62, h: 29, label: 'Etikettendrucker 62 × 29 mm (QL)' },
  '54x17': { w: 54, h: 17, label: 'Etikettendrucker 54 × 17 mm (QL, DK-11204)' },
  '50x30': { w: 50, h: 30, label: 'Etikettendrucker 50 × 30 mm (Niimbot, Phomemo …)' },
  '40x30': { w: 40, h: 30, label: 'Etikettendrucker 40 × 30 mm' },
  'a4-70x37': { w: 70, h: 37, cols: 3, rows: 8, mx: 0, my: 0.5, label: 'A4-Bogen 70 × 37 mm (3 × 8, z. B. Avery 3474)' },
  'a4-63x38': { w: 63.5, h: 38.1, cols: 3, rows: 7, mx: 7.2, my: 15.1, gx: 2.5, label: 'A4-Bogen 63,5 × 38,1 mm (3 × 7, z. B. Avery L7160)' },
};
/** at most this many color samples in one 3MF (fit on one print plate) */
const MAX_SWATCHES = 40;
/** Quiet zone around the QR code in modules */
const QR_QUIET_ZONE = 1;
/** Character widths relative to the font size (Arial), for groups of letters; all others count CHAR_WIDTH */
/** @type {[RegExp, number][]} */
const CHAR_WIDTHS = [[/[ijl.,:;'|!I]/, 0.28], [/[ frt()/·-]/, 0.34], [/[mMWw@%]/, 0.87], [/[A-ZÄÖÜ]/, 0.69]];
const CHAR_WIDTH = 0.56;
/** bold text is this much wider */
const BOLD_WIDER = 1.07;
/** a line that is too long may shrink this much, after that it is shortened */
const MIN_FONT_SCALE = 0.6;
/** number and date share a line only while it keeps this share of its size */
const ONE_LINE_SCALE = 0.72;
/** below this font size in mm the date gets a line of its own without the word before it */
const READABLE_MM = 2;

/**
  * Dark QR modules as an SVG path (one 1×1 square per module, shifted by the quiet zone).
 * @param {boolean[][]} matrix
 * @param {number} quietZone
 * @returns {string}
 */
function qrModulesPath(matrix, quietZone) {
  let rects = '';
  matrix.forEach((row, y) => row.forEach((dark, x) => { if (dark) rects += `M${x + quietZone} ${y + quietZone}h1v1h-1z`; }));
  return rects;
}

/**
 * Width in mm that a text takes at a font size.
 * @param {unknown} text
 * @param {number} size
 * @param {boolean} [bold]
 * @returns {number}
 */
const textMm = (text, size, bold) => [...String(text || '')].reduce((sum, c) => sum + (CHAR_WIDTHS.find(([re]) => re.test(c))?.[1] ?? CHAR_WIDTH), 0)
  * size * (bold ? BOLD_WIDER : 1);

/**
 * Font size of one line: smaller if it is too long, down to `floor` times the size; what is still too long is cut by fitText.
 * @param {unknown} text
 * @param {number} size wanted font size
 * @param {number} textWidth space for text in mm
 * @param {{ floor?: number, bold?: boolean }} [how] floor = smallest share of the size, 0 = the text is never cut
 * @returns {number}
 */
export function fontSize(text, size, textWidth, { floor = MIN_FONT_SCALE, bold = false } = {}) {
  const need = textMm(text, size, bold);
  return need > textWidth ? Math.max(size * floor, size * (textWidth / need)) : size;
}

/**
 * A text line of a label: base = the size it wants, min = the smallest it may shrink to, whole = it holds a date and is never cut.
 * @typedef {{ text: string, base: number, min: number, bold: boolean, whole: boolean }} LabelLine
 */
/** Wanted font size of the four lines: share of the label height and the largest size in mm */
const LINE_SIZES = [[0.17, 5.6], [0.14, 4.6], [0.13, 4.2], [0.11, 3.4]];
/** Room in mm that stays free below the last baseline */
const BOTTOM_MM = 1;

/**
 * The lines with their wanted sizes: as large as the height allows, the first one bold.
 * @param {string[]} lines
 * @param {number} height label height in mm
 * @param {Set<string>} whole lines with a date
 * @returns {LabelLine[]}
 */
const textLines = (lines, height, whole) => lines.map((text, i) => {
  const [share, most] = LINE_SIZES[i] || LINE_SIZES[3];
  const base = Math.min(height * share, most);
  return { text: String(text || ''), base, min: base * MIN_FONT_SCALE, bold: i === 0, whole: whole.has(text) };
});

/** Font size a line gets: smaller if it is too long, a line with a date until it fits. @param {LabelLine} line @param {number} textWidth @returns {number} */
const sizeOf = (line, textWidth) => fontSize(line.text, line.base, textWidth, { floor: line.whole ? 0 : line.min / line.base, bold: line.bold });

/** Baselines of the lines (y in mm): line height = font size, gap 42 % of the font size. @param {number[]} sizes @returns {number[]} */
function baselines(sizes) {
  const ys = [];
  let y = 1.2;
  for (const size of sizes) { y += size; ys.push(y); y += size * 0.42; }
  return ys;
}

/** Does the last written line still stand on the label? @param {LabelLine[]} lines @param {number} textWidth @param {number} height @returns {boolean} */
function allOnLabel(lines, textWidth, height) {
  const last = lines.findLastIndex((line) => line.text);
  return baselines(lines.map((line) => sizeOf(line, textWidth)))[last] <= height - BOTTOM_MM;
}

/**
 * Where a line that would be cut breaks: after the last word (or hyphen) with which the first part still fits, else after the first word.
 * @param {LabelLine} line
 * @param {number} textWidth
 * @returns {[string, string]|null} the two parts, null = it fits or has no place to break
 */
function breakLine(line, textWidth) {
  /** Fits without being cut? */
  const fits = (/** @type {string} */ text) => textMm(text, line.min, line.bold) <= textWidth;
  if (line.whole || fits(line.text)) return null;
  const places = [...line.text.matchAll(/[ /-]/g)].map((m) => m.index + 1).filter((at) => at < line.text.length);
  const cut = places.filter((at) => fits(line.text.slice(0, at).trimEnd())).pop() ?? places[0];
  const head = line.text.slice(0, cut).trimEnd();
  return cut && !head.endsWith(':') ? [head, line.text.slice(cut).trimStart()] : null; // "Ort:" stays with its place
}

/**
 * A line that is too long goes on in an empty line below it, or in a new one while there is room on the label.
 * @param {LabelLine[]} lines
 * @param {number} textWidth
 * @param {number} height label height in mm
 * @returns {LabelLine[]}
 */
function wrapLines(lines, textWidth, height) {
  const out = [...lines];
  for (let i = 0; i < out.length; i++) {
    const line = out[i], parts = breakLine(line, textWidth);
    if (!parts) continue;
    const [head, rest] = parts, empty = out[i + 1]?.text === '';
    // the rest is never written larger than the first part
    const next = { ...line, text: rest, base: Math.min(empty ? out[i + 1].base : line.base, sizeOf({ ...line, text: head }, textWidth)) };
    next.min = Math.min(line.min, next.base);

    const wrapped = [...out.slice(0, i), { ...line, text: head }, next, ...out.slice(empty ? i + 2 : i + 1)];
    if (empty || allOnLabel(wrapped, textWidth, height)) out.splice(0, out.length, ...wrapped);
  }
  return out;
}

/**
 * Number and date of a spool: in one line if it stays readable, otherwise split over two or three lines.
 * @param {string[]} lines four lines, the last one is the number of the lid or spool
 * @param {string} since "offen 24.12.2026" or "gekauft 24.12.2026", empty = no date
 * @param {number} textWidth
 * @param {number} height label height in mm
 * @returns {{ lines: string[], whole: Set<string> }} whole = lines that must not be cut
 */
function dateLines(lines, since, textWidth, height) {
  const id = lines[3];
  if (!since) return { lines, whole: new Set() };
  const size = Math.min(height * 0.11, 3.4);
  const day = since.split(' ')[1], one = `${id} · ${since}`;
  let tail = [one];
  if (textMm(one, size * ONE_LINE_SCALE) > textWidth) tail = textMm(since, READABLE_MM) > textWidth ? [id, ...since.split(' ')] : [id, since];
  const head = lines.slice(0, 3);
  while (head.length + tail.length > 4 && head.at(-1) === '') head.pop();
  return { lines: [...head, ...tail], whole: new Set(tail.filter((t) => t.includes(day))) };
}

/**
  * Shorten the text if it does not fit even with a smaller font.
 * @param {unknown} text
  * @param {number} size font size
 * @param {number} textWidth
 * @param {boolean} [bold]
 * @returns {string}
 */
export function fitText(text, size, textWidth, bold) {
  const all = String(text), room = textWidth + 0.01;
  if (textMm(all, size, bold) <= room) return all;
  let kept = all.slice(0, -1);
  while (kept.length > 3 && textMm(`${kept}…`, size, bold) > room) kept = kept.slice(0, -1);
  return `${kept.trimEnd()}…`;
}

/** Label layouts: standard = QR left and four lines, qr-large = bigger QR with two lines, text-only = no QR, four lines over the full width. */
export const LAYOUTS = {
  standard: 'Standard: QR links, Text rechts',
  'qr-large': 'QR-Code groß: weniger Text, besser zu scannen',
  'text-only': 'Nur Text: ohne QR-Code, volle Breite',
};
/** Share of the label width the QR code may take in the qr-large layout */
const QR_LARGE_SHARE = 0.55;
/** Share of the label width the QR code may take in the standard layout */
const QR_STANDARD_SHARE = 0.4;
/** Gap between QR code and text in mm; text-only labels start this far from the edge */
const TEXT_GAP_MM = 2.5;
/** Extra room in mm the colour bar takes before the text */
const COLOR_BAR_SHIFT_MM = 2.2;

/**
 * Size of the QR code and the text lines per layout.
 * @param {string} layout Key of LAYOUTS (unknown = standard)
 * @param {string[]} lines Four text lines
 * @param {number} w Label width in mm
 * @param {number} h Label height in mm
 * @returns {{ side: number, lines: string[] }} side = edge of the QR code in mm (0 = none)
 */
function layoutGeometry(layout, lines, w, h) {
  if (layout === 'text-only') return { side: 0, lines };
  if (layout === 'qr-large') return { side: Math.min(h - 2, w * QR_LARGE_SHARE), lines: [lines[0], '', '', lines[3]] };
  return { side: Math.min(h - 2, w * QR_STANDARD_SHARE), lines };
}

const COLOR_BAR_Y = 1.5; // mm from the top edge of the label
/** The colour bar of a label; a filament with several colours gets one part for each. @param {string[]} colors @param {number} x @param {number} height @returns {string} */
const colorBarSvg = (colors, x, height) => colors.map((c, i) => `<rect x="${x}" y="${COLOR_BAR_Y + (height * i) / colors.length}" width="1.6" height="${height / colors.length}" `
  + `fill="${escapeAttribute(c)}" stroke="#000" stroke-width="0.15"/>`).join('');

/**
 * One label as SVG: QR code on the left, optionally a colour bar, up to four text lines on the right (first one bold); `layout` changes that.
 * @param {{ url: string, lines: string[], since?: string, color?: string|null, w: number, h: number, layout?: string }} label
 * @returns {string}
 */
function labelSvg({ url, lines: allLines, since = '', color, w, h, layout = 'standard' }) {
  const { side, lines: shown } = layoutGeometry(layout, allLines, w, h);
  // Capital letters: smaller QR code (alphanumeric mode)
  const matrix = qrMatrix(url.toUpperCase()), qrSize = matrix.length + 2 * QR_QUIET_ZONE;
  const barX = side ? side + 2 : 1.5, textX = (side ? side : 0) + TEXT_GAP_MM + (color ? COLOR_BAR_SHIFT_MM : 0), textWidth = w - textX - 1;
  const { lines: dated, whole } = dateLines(shown, since, textWidth, h);
  const lines = wrapLines(textLines(dated, h, whole), textWidth, h);
  const sizes = lines.map((line) => sizeOf(line, textWidth)), ys = baselines(sizes);
  const colorBar = color ? colorBarSvg(String(color).split(','), barX, h - 3) : '';
  const texts = lines.map(({ text, bold }, i) => (text ? `<text x="${textX}" y="${ys[i].toFixed(2)}" font-family="Arial, Helvetica, sans-serif" font-size="${sizes[i].toFixed(2)}" `
    + `font-weight="${bold ? 700 : 400}">${escapeAttribute(fitText(text, sizes[i], textWidth, bold))}</text>` : '')).join('');
  const qr = side ? `<g transform="translate(1 1) scale(${side / qrSize})" shape-rendering="crispEdges"><path d="${qrModulesPath(matrix, QR_QUIET_ZONE)}" fill="#000"/></g>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}mm" height="${h}mm"><rect width="${w}" height="${h}" fill="#fff"/>
${qr}
${colorBar}
${texts}</svg>`;
}

/** No page break after the last label: some printer drivers feed an empty label for it (report of a tester with a Niimbot B1) */
const LAST_PAGE = '.sheet:last-of-type,.one:last-of-type{page-break-after:auto}';

/** CSS of the print page: A4 sheet as a grid or one label per page. @param {Record<string, any>} format @returns {string} */
function pageCss(format) {
  const f = format;
  if (f.cols) {
    return `@page{size:A4;margin:0}body{margin:0}.sheet{width:210mm;height:297mm;padding:${f.my}mm ${f.mx}mm;box-sizing:border-box;display:grid;`
      + `grid-template-columns:repeat(${f.cols},${f.w}mm);grid-auto-rows:${f.h}mm;column-gap:${f.gx || 0}mm;page-break-after:always}`
      + `.sheet svg{width:${f.w}mm;height:${f.h}mm;display:block}${LAST_PAGE}`;
  }
  return `@page{size:${f.w}mm ${f.h}mm;margin:0}body{margin:0}.one{width:${f.w}mm;height:${f.h}mm;page-break-after:always;overflow:hidden}.one svg{display:block}${LAST_PAGE}`;
}

/** Page content: labels distributed on A4 sheets or one per page. @param {Record<string, any>} format @param {string[]} svgs @returns {string} */
function pageBody(format, svgs) {
  if (!format.cols) return svgs.map((s) => `<div class="one">${s}</div>`).join('');
  const perSheet = format.cols * format.rows;
  const sheets = [];
  for (let i = 0; i < svgs.length; i += perSheet) sheets.push(svgs.slice(i, i + perSheet));
  return sheets.map((p) => `<div class="sheet">${p.join('')}</div>`).join('');
}

/** On screen only: the bar with the buttons, sheets scaled down on small screens, the hint fitting mouse or finger */
const SCREEN_CSS = '@media screen{body{background:#888;padding:12px}.sheet,.one{background:#fff;margin:0 auto 12px;box-shadow:0 2px 8px #0005}'
  + '.hint{font:14px sans-serif;color:#000;background:#fff;border-radius:8px;padding:10px;max-width:210mm;box-sizing:border-box;margin:0 auto 10px}'
  + '.bar{display:flex;gap:10px;margin:0 0 8px}.bar>*{font:16px sans-serif;min-height:44px;box-sizing:border-box;display:flex;align-items:center;'
  + 'padding:0 18px;border:1px solid #555;border-radius:8px;background:#fff;color:#000;text-decoration:none;cursor:pointer}.phone{display:none}'
  + '.paper{display:block;margin:0 0 8px}.paper select{display:block;font:16px sans-serif;min-height:44px;width:100%;max-width:420px;margin-top:4px}}'
  + '@media screen and (pointer:coarse){.desk{display:none}.phone{display:inline}}'
  + '@media screen and (max-width:850px){.sheet{zoom:.55}}@media screen and (max-width:520px){.sheet{zoom:.42}}@media print{.hint{display:none}}';

/** Choice of the paper (print-page.js reloads the page with it and remembers it for this device). @param {string} chosen key of FORMATS @returns {string} */
const paperChoice = (chosen) => `<label class="paper">Papier im Drucker<select data-format>${Object.entries(FORMATS).map(([key, f]) =>
  `<option value="${key}"${key === chosen ? ' selected' : ''}>${escapeAttribute(f.label)}</option>`).join('')}</select></label>`;

/** Bar above the labels, not on paper: way back, print button, paper and how to print. @type {(head: string, chosen: string) => string} head = number (escaped) */
const sheetBar = (head, chosen) => `<div class="hint"><div class="bar"><a href="../../#labels" data-back>← Zurück</a><button type="button" data-print>Drucken</button></div>`
  + `${paperChoice(chosen)}${head}. Stell im Druckdialog dieselbe Papiergröße ein. `
  + `<span class="desk">Drucken geht auch mit <b>Strg+P</b>. Wähle Skalierung „100 %“ oder „Tatsächliche Größe“ und Ränder „Keine“. `
  + 'Du kannst die Seite auch als PDF speichern.</span><span class="phone">Passiert beim Antippen nichts, öffne „Teilen“ oder das Menü und wähle „Drucken“. '
  + 'Wähle Skalierung „100 %“ und Ränder „Keine“.</span></div>';

/** Price tag of a part packed for a market: no QR code, the price first. @param {any} i @returns {object} */
const priceItem = (i) => {
  const [product, ...variant] = String(i.name).split(' · ');
  return { url: 'X', layout: 'text-only', lines: [`${Number(i.price).toFixed(2).replace('.', ',')} €`, product, variant.join(' · '), ''] };
};

/** Opening date of a spool, otherwise the day it was bought. @param {Record<string, any>} s @returns {string} */
function sinceOf(s) {
  const day = String(s.opened_at || s.purchase_date || '').split('-').reverse().join('.');
  return !day ? '' : s.opened_at ? `offen ${day}` : `gekauft ${day}`;
}

/** Label of a spool: link via the lid number (if present), otherwise via the spool number. @param {Record<string, any>} s spool @param {string} base base address */
const spoolItem = (s, base) => ({ url: s.cap_no ? qrLink(base, 'R', s.cap_no) : qrLink(base, 'S', s.id), color: [s.color_hex, s.more_colors].filter(Boolean).join(',') || null,
  lines: [s.manufacturer || '', s.material || '', s.color || '', s.cap_no ? `Deckel ${s.cap_no}` : `Rolle ${s.id}`], since: sinceOf(s) });

/**
 * Label sheet and color samples, routes /api/labels/formats|"bogen.html"|"muster.3mf".
 * @param {import('../inventory/stock-workshop.js').StockWorkbenchContext} ctx
 * @param {{ varietyIdOf: (variety: object) => number }} varieties
 * @returns {{ handleRoutes: (req: any, res: any, action: string, url: URL) => boolean }}
 */
export function createLabelSheet({ db, HttpError, send, getRow, qrBase }, { varietyIdOf }) {
  /**
   * Label of a small part.
   * @param {Record<string, any>} p small part
   * @param {string} base
   * @returns {object}
   */
  const partItem = (p, base) => ({ url: `${base}/#small-parts?id=${p.id}`,
    lines: [p.name, p.category || '', p.location ? `Ort: ${p.location}` : '', p.min != null ? `min. ${p.min} ${p.unit}` : ''] });

  /** Label of a compartment (with the assigned storage location). @param {string} code @param {string} base @returns {object} */
  const compartmentItem = (code, base) => {
    const bin = binOfCode(db, code);
    if (bin) return { url: qrLink(base, 'F', code), lines: [`Fach ${bin.bin}`, bin.location, '', ''] };
    const mapping = db.prepare('SELECT location FROM label_map WHERE code = ?').get(code);
    return { url: qrLink(base, 'F', code), lines: [`Fach ${code}`, mapping ? mapping.location : '', '', ''] };
  };

  /**
   * Contents of the labels (link, lines, color) per kind.
   * @param {string} kind 'spool' | 'part' (small part) | 'print' (finished part) | 'compartment' | 'price'
   * @param {any[]} ids numbers or compartment codes
   * @param {any} req for the base address of the QR codes
   * @returns {object[]}
   */
  function labelItems(kind, ids, req) {
    const base = qrBase(req);
    if (kind === 'spool') return ids.map((id) => getRow('spools', id)).filter(Boolean).map((s) => spoolItem(s, base));
    if (kind === 'part') return ids.map((id) => db.prepare('SELECT * FROM parts WHERE id = ?').get(id)).filter(Boolean).map((p) => partItem(p, base));
    if (kind === 'print') return ids.map((id) => getRow('prints', id)).filter(Boolean).map((p) => ({ url: qrLink(base, 'D', p.id), ...partLines(db, p) }));
    if (kind === 'compartment') return ids.map((c) => String(c).toUpperCase()).map((c) => compartmentItem(c, base));
    if (kind === 'price') return ids.map((id) => db.prepare(`${MARKET_ITEMS_SQL} WHERE i.id = ?`).get(id)).filter(Boolean).map(priceItem);
    throw new HttpError(400, 'Unbekannte Etikettenart');
  }

  /**
    * Print page (HTML) with all labels; without scripts, print hint only on screen.
   * @param {string} kind
   * @param {Array<number|string>} ids
    * @param {string|null} formatKey key from FORMATS (unknown: 62 × 29 mm)
   * @param {any} req
   * @param {string} [layout] key of LAYOUTS
   * @returns {string}
   */
  function sheetHtml(kind, ids, formatKey, req, layout = 'standard') {
    const chosen = Object.hasOwn(FORMATS, formatKey || '') ? String(formatKey) : '62x29', f = FORMATS[chosen];
    const items = labelItems(kind, ids, req);
    if (!items.length) throw new HttpError(400, 'Nichts ausgewählt');
    const svgs = items.map((it) => labelSvg(/** @type {any} */ ({ layout, ...it, w: f.w, h: f.h })));
    const head = `${items.length} Etikett${items.length === 1 ? '' : 'en'}`;
    return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Etiketten: ${escapeAttribute(f.label)}</title><style>${pageCss(f)}
${SCREEN_CSS}</style></head>
<body>${sheetBar(head, chosen)}${pageBody(f, svgs)}<script src="../../print-page.js"></script></body></html>`;
  }

  /**
    * Color sample tiles as 3MF: only one per variety. With NFC the variety number is also on the tile
    * (for writing the chip).
   * @param {number[]} ids spools
   * @param {boolean} [nfc]
   * @returns {Buffer}
   */
  function swatch3mf(ids, nfc = false) {
    const spools = ids.map((id) => getRow('spools', id)).filter(Boolean);
    if (!spools.length) throw new HttpError(400, 'Keine Rolle ausgewählt');
    if (spools.length > MAX_SWATCHES) throw new HttpError(400, `Höchstens ${MAX_SWATCHES} Muster pro Datei`);
    const seen = new Set();
    const list = spools.filter((s) => { const k = varietyGroupKey(s); if (seen.has(k)) return false; seen.add(k); return true; });
    return model3mf(list.map((s) => {
      const nr = nfc ? varietyIdOf(s) : null;
      return { name: `Muster ${s.manufacturer || ''} ${s.material || ''} ${s.color || ''}`.trim(),
        parts: swatchParts({ lines: [s.manufacturer || '', `${s.material || ''}`.trim(), `${s.color || ''}${nr ? ` T${nr}` : ''}`], nfc }) };
    }), { title: 'Farbmuster' });
  }

  /** List from ?ids=1,2,3. @param {URL} url @returns {string[]} */
  const idsParam = (url) => String(url.searchParams.get('ids') || '').split(',').map((x) => x.trim()).filter(Boolean);

  /** Layout from ?layout= (unknown: standard). @param {URL} url @returns {string} */
  const layoutParam = (url) => (Object.hasOwn(LAYOUTS, url.searchParams.get('layout') || '') ? String(url.searchParams.get('layout')) : 'standard');

  /**
   * One single label as SVG (to save as an image in the browser): labels/item.svg?kind=&id=&format=&layout=.
   * @param {any} req
   * @param {any} res
   * @param {URL} url
   * @returns {void}
   */
  function sendItemSvg(req, res, url) {
    const kind = String(acceptValue('label.kind', url.searchParams.get('kind') || ''));
    const rawId = url.searchParams.get('id') || '';
    const id = /^[1-9]\d*$/.test(rawId) ? Number(rawId) : rawId; // compartment codes stay text (labelItems upper-cases them)
    const [item] = labelItems(kind, [id], req);
    if (!item) throw new HttpError(404, 'Nicht gefunden');
    const f = FORMATS[url.searchParams.get('format') || ''] || FORMATS['62x29'];
    res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(labelSvg({ ...item, w: f.w, h: f.h, layout: layoutParam(url) }));
  }

  /** Send the print page. Compartments have text codes ("1-01"), spools and parts have numbers. @param {any} req @param {any} res @param {URL} url @returns {void} */
  function sendSheet(req, res, url) {
    const kind = acceptValue('label.kind', url.searchParams.get('kind') || 'spool');
    if (kind === 'price' && purchaseHidden(req.me)) throw new HttpError(403, 'Preisschilder brauchen das Recht für Preise');
    const ids = kind === 'compartment' ? idsParam(url) : idsParam(url).map(Number).filter(Boolean);
    const html = sheetHtml(kind, ids, url.searchParams.get('format'), req, layoutParam(url));
    // Own <style> (dimensions per label format) and one script of the app → its own, stricter security policy
    res.printPage = true;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
  }

  /**
   * Routes (GET only): labels/formats, labels/layouts, labels/item.svg?kind=&id=&format=&layout=, labels/sheet.html?kind=&ids=&format=, labels/sample.3mf?ids=&nfc=1.
   * @param {any} req
   * @param {any} res
   * @param {string} action
   * @param {URL} url
   * @returns {boolean}
   */
  function handleRoutes(req, res, action, url) {
    if (req.method !== 'GET') return false;
    if (action === 'layouts') { send(res, 200, LAYOUTS); return true; }
    if (action === 'formats') { send(res, 200, Object.fromEntries(Object.entries(FORMATS).map(([k, v]) => [k, v.label]))); return true; }
    if (action === 'sheet.html') { sendSheet(req, res, url); return true; }
    if (action === 'item.svg') { sendItemSvg(req, res, url); return true; }
    if (action === 'sample.3mf') {
      const file = swatch3mf(idsParam(url).map(Number).filter(Boolean), url.searchParams.get('nfc') === '1');
      res.writeHead(200, { 'Content-Type': 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml', 'Content-Disposition': 'attachment; filename="Farbmuster.3mf"' });
      res.end(file);
      return true;
    }
    return false;
  }

  return { handleRoutes };
}
