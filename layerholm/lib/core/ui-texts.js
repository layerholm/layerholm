// Core › UI: image dimensions, API routes for status, log and UI (QR code, graphic, background), see lib/core/core.js.
import { reachableAddresses } from '../http/listen-scope.js';
import fs from 'node:fs';
import path from 'node:path';
import { qrMatrix } from '../util/qr.js';
import { readRawLimited, routeHandler, sendBuffer, MB } from '../http/routes-helper.js';
import os from 'node:os';
import { niceError } from '../power/pv.js';
import { settingSet } from './setting-save.js';
import { logDownloadName } from '../util/user-file-names.js';
import { cameraGate } from '../camera/camera-gate.js';

/** largest own graphic (logo, image in the UI) */
const UI_IMAGE_MAX_BYTES = 3 * MB;
/** largest background image */
const BACKGROUND_MAX_BYTES = 6 * MB;
// Limit image dimensions: a small PNG of 30 000 × 30 000 pixels would paralyze every browser
const BACKGROUND_MAX_SIDE_PX = 8000;
const BACKGROUND_MAX_PIXELS = 40e6;
const BACKGROUND_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** first 4 bytes of every PNG file (\x89PNG) */
const PNG_MAGIC = 0x89504e47;
/** white margin of the QR code of the app address, in modules */
const QR_QUIET_ZONE = 4;
/** entries per page in the log if ?limit is missing */
const LOG_PAGE_DEFAULT = 200;
/** at most this many entries in the log download */
const LOG_DOWNLOAD_LIMIT = 1000;

/**
 * What createImageSize adds to the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreImageSizes
 * @property {(b: Buffer, type: string) => { w: number; h: number; } | null} imgSize Width and height from the file header (PNG IHDR, JPEG SOFn,
 *   WebP VP8/VP8L/VP8X), without an image library.
 */
/** @typedef {import('./types.js').AppRequest} AppRequest */
/** @typedef {import('./types.js').AppResponse} AppResponse */
/** @typedef {import('./types.js').JsonBody} JsonBody */
/** @typedef {import('./types.js').ApiRoute} ApiRoute */
/** @typedef {import('./types.js').RouteTable} RouteTable */
/** @typedef {import('./core.js').Core} Core */

/**
 * Width and height of images (PNG, JPEG, WebP) from the file header, for own graphics and the background image.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createImageSize(core) {
  /**
   * Width and height from the file header (PNG IHDR, JPEG SOFn, WebP VP8/VP8L/VP8X), without an image library.
   * @param {Buffer} b Bilddatei
   * @param {string} type MIME type (image/png, image/webp, otherwise JPEG)
   * @returns {{w: number, h: number}|null} dimensions or null for an unknown/broken header
   */
  function imgSize(b, type) {
    try {
      if (type === 'image/png') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
      if (type === 'image/webp') return webpSize(b);
      return jpegSize(b);
    } catch { /* broken file header (too short): then there are simply no dimensions */ }
    return null;
  }
  /** WebP: 14 bits per side (VP8L/VP8) or 24 bits (VP8X) */
  const WEBP_14_BIT_MASK = 0x3fff;
  /**
   * Returns dimensions depending on the sub-format.
   * @param {Buffer} b WebP file
   * @returns {{w: number, h: number}|null} dimensions depending on the sub-format
   */
  function webpSize(b) {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8L') { const v = b.readUInt32LE(21); return { w: 1 + (v & WEBP_14_BIT_MASK), h: 1 + ((v >> 14) & WEBP_14_BIT_MASK) }; }
    if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & WEBP_14_BIT_MASK, h: b.readUInt16LE(28) & WEBP_14_BIT_MASK };
    return null;
  }
  // JPEG: SOF0–SOF15 carry the dimensions; C4 (Huffman), C8 (reserved) and CC (arithmetic) are not SOF markers
  const JPEG_NON_SOF = [0xc4, 0xc8, 0xcc];
  /**
   * Returns dimensions from the first SOF segment.
   * @param {Buffer} b JPEG file
   * @returns {{w: number, h: number}|null} dimensions from the first SOF segment
   */
  function jpegSize(b) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1], len = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && !JPEG_NON_SOF.includes(marker)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
    return null;
  }

  Object.assign(core, /** @satisfies {CoreImageSizes} */ ({ imgSize }));
}

/**
 * POST status/camera { id }: delete the camera error of a printer. Admin only (ADMIN_ONLY in lib/auth/auth.js, area „status“).
 * @param {import('./types.js').AppRequest} req request with { id }
 * @param {import('node:http').ServerResponse} res response
 * @param {Core} core shared store (readBody, reply, logEvent, HttpError)
 * @returns {Promise<boolean>}
 */
async function statusCameraReset(req, res, core) {
  const id = Number((await core.readBody(req)).id);
  if (!Number.isInteger(id) || id <= 0) throw new core.HttpError(400, 'Drucker fehlt');
  const n = cameraGate.reset(id);
  if (n) core.logEvent('info', 'Kamera', `Kamerafehler zurückgesetzt (Drucker ${id})`, (req.me && req.me.name) || null);
  return core.reply(res, 200, { ok: true, reset: n });
}
/**
 * What createUiRoutes adds to the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreUiRoutes
 * @property {({ req, res, method, action }: ApiRoute) => Promise<boolean>} statusRoutes /api/status/…
 * @property {({ res, url, method, action }: ApiRoute) => boolean} logRoutes
 * @property {(body: JsonBody) => Promise<Record<string, any>>} pvTest
 * @property {(route: ApiRoute) => boolean | Promise<boolean>} uiRoutes /api/ui/…
 */
/**
 * Save an own image; a full storage refuses it like every other upload.
 * @param {{ storage: { canWrite: (bytes: number) => boolean }, HttpError: Core['HttpError'] }} core
 * @param {string} file target
 * @param {Buffer} buf image
 * @returns {void}
 */
function ownImageWrite({ storage, HttpError }, file, buf) {
  if (!storage.canWrite(buf.length)) throw new HttpError(507, 'Speicher fast voll. Datei nicht gespeichert. Räume unter Einstellungen › Speicherplatz auf.');
  fs.writeFileSync(file, buf);
}

/**
 * The status for everyone but admins: without the folders on the computer (p14c, question 3).
 * @param {any} report result of systemStatus()
 * @returns {any}
 */
function statusWithoutFolders(report) {
  /** A status text without the folder at its end. */
  const plain = (/** @type {string} */ text) => text.replace(/(?: · |: )(?:[A-Za-z]:\\|\\\\|\/).*$/, '');
  return { ...report, items: report.items.map((/** @type {{ text: string }} */ i) => ({ ...i, text: plain(i.text) })),
    drives: report.drives.map((/** @type {{ path: string }} */ d) => ({ ...d, path: '' })) };
}

/**
 * API routes status, log, PV test and UI (QR code, addresses, own graphic, background image).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createUiRoutes(core) {
  const { today, HttpError, db, DATA_DIR, appLog, logEvent, reply, getSettings, pv, imgSize, virusScan, systemStatus } = core;
  // ---------- Status and log ----------
  /** /api/status/… @param {ApiRoute} route @returns {Promise<boolean>} */
  async function statusRoutes({ req, res, method, action }) {
    if (!action && method === 'GET') return reply(res, 200, req.me && req.me.role !== 'admin' ? statusWithoutFolders(systemStatus()) : systemStatus());
    if (action === 'camera' && method === 'POST') return statusCameraReset(req, res, core);
    if (action !== 'virus-scan' || method !== 'POST') return false;
    const scan = await virusScan.update(true);
    logEvent(scan.ok ? 'info' : 'warn', 'Virenscan', scan.text);
    return reply(res, 200, scan);
  }
  // Log (admin only, see auth.js): ?level=error,warn&q=…&before=<id>
  /** Routes of the log ('Mehr › Status › Protokoll'). @param {ApiRoute} route @returns {boolean} */
  function logRoutes({ res, url, method, action }) {
    if (method !== 'GET') return false;
    if (!action) {
      const sp = url.searchParams;
      return reply(res, 200, appLog.list({ level: sp.get('level') || '', q: sp.get('q') || '', before: sp.get('before') || 0, limit: sp.get('limit') || LOG_PAGE_DEFAULT }));
    }
    if (action !== 'download') return false;
    const rows = appLog.list({ limit: LOG_DOWNLOAD_LIMIT }).items.reverse();
    const headers = { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="${logDownloadName(today())}"` };
    return sendBuffer(res, headers, rows.map((x) => `${x.ts}\t${x.level}\t${x.area || ''}\t${x.user || ''}\t${x.text}`).join('\n'));
  }
  // PV via Home Assistant: state and test (the key never goes back to the browser)
  /**
   * Test the connection to the PV system via Home Assistant.
   * @param {JsonBody} body ha_url, ha_token, ha_grid_entity, ha_grid_invert
   * @returns {Promise<Record<string, any>>} ok and measured values or error
   */
  async function pvTest(body) {
    const settings = { url: String(body.ha_url || '').trim().replace(/(?<!\/)\/+$/, ''), token: body.ha_token, entity: String(body.ha_grid_entity || '').trim(),
      invert: 'ha_grid_invert' in body ? !!body.ha_grid_invert : undefined };
    try { return { ok: true, ...(await pv.test(settings)) }; } catch (e) { return { ok: false, error: niceError(e) }; }
  }

  // ---------- UI: QR code, addresses, own graphic, background image ----------
  /**
   * QR code (SVG) for the address of the app, for opening on the phone. Own addresses only (http/https), no arbitrary texts.
   * @param {URL} url ?text= (web address)
   * @returns {string} SVG
   */
  function appQrSvg(url) {
    const text = String(url.searchParams.get('text') || '');
    if (!/^https?:\/\/[^\s]{1,200}$/.test(text)) throw new HttpError(400, 'Nur eine Web-Adresse');
    const matrix = qrMatrix(text), n = matrix.length, q = QR_QUIET_ZONE;
    let pathData = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (matrix[y][x]) pathData += `M${x + q} ${y + q}h1v1h-1z`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * q} ${n +
      2 * q}" width="220" height="220" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${pathData}" fill="#000"/></svg>`;
  }
  // typical home networks first; 172.x (Docker, WSL, Hyper-V) and 169.254.x (no address received) to the back
  /**
   * Rank of an IP address for display (home network first).
   * @param {string} ip
   * @returns {number} smaller = first
   */
  function addressRank(ip) {
    if (/^192\.168\./.test(ip)) return 0;
    if (/^10\./.test(ip)) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 3;
    if (/^169\.254\./.test(ip)) return 4;
    return 2;
  }
  // Addresses at which the app is reachable in the home network (for the QR code in the wizard)
  /** Addresses at which the app is reachable in the network. @returns {{ host: string, local: string, ips: string[], only_this_pc: boolean }} */
  function appAddresses() {
    const port = Number(process.env.PUBLIC_PORT || 0);
    const portSuffix = port ? `:${port}` : '';
    const ips = Object.values(os.networkInterfaces()).flat().filter((x) => x && x.family === 'IPv4' && !x.internal).map((x) => x.address).sort((p, q) =>
      addressRank(p) - addressRank(q));
    const host = os.hostname(), reachable = reachableAddresses(ips);
    return { host, local: `http://${host}.local${portSuffix}`, ips: reachable.map((ip) => `http://${ip}${portSuffix}`), only_this_pc: !reachable.length && !!ips.length };
  }
  /** Change fields of the setting ui. @param {Record<string, any>} changes @returns {import('node:sqlite').StatementResultingChanges} */
  const saveUiSetting = (changes) => settingSet(db, 'ui', { ...(getSettings().ui || {}), ...changes });
  /** Is the content a PNG image? @param {Buffer} buf @returns {boolean} */
  const isPng = (buf) => buf.length >= 8 && buf.readUInt32BE(0) === PNG_MAGIC;
  // own graphic for the print animation (instead of an emoji): as PNG in the data folder
  /**
   * Routes for the own graphic (upload, fetch, delete).
   * @param {AppRequest} req
   * @param {AppResponse} res
   * @param {string} method
   * @returns {Promise<boolean>}
   */
  async function uiImageRoutes(req, res, method) {
    const file = path.join(DATA_DIR, 'print-graphic.png');
    /**
     * Remember the own graphic of the UI (null = none).
     * @param {number|null} value timestamp (null = no graphic)
     * @returns {import('node:sqlite').StatementResultingChanges}
     */
    const setImage = (value) => saveUiSetting({ emoji_img: value, use_img: !!value });
    if (method === 'GET') {
      if (!fs.existsSync(file)) throw new HttpError(404, 'Keine Grafik');
      return sendBuffer(res, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' }, fs.readFileSync(file));
    }
    if (method === 'PUT') {
      const buf = await readRawLimited(req, UI_IMAGE_MAX_BYTES, 'Grafik zu groß (höchstens 3 MB)', HttpError);
      if (!isPng(buf)) throw new HttpError(400, 'Nur PNG erlaubt');
      ownImageWrite(core, file, buf);
      setImage(Date.now());
      return reply(res, 200, getSettings().ui);
    }
    if (method !== 'DELETE') return false;
    fs.rmSync(file, { force: true });
    setImage(null);
    return reply(res, 200, getSettings().ui);
  }
  /** Image kind from the file header. @param {Buffer} buf @returns {'image/jpeg'|'image/png'|'image/webp'|null} */
  function backgroundTypeOf(buf) {
    if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
    if (buf.length > 8 && buf.readUInt32BE(0) === PNG_MAGIC) return 'image/png';
    if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
    return null;
  }
  /**
   * Check the background image (kind, size, dimensions) and save it.
   * @param {AppRequest} req body = image
   * @param {string} file target
   * @returns {Promise<string>} Bildart
   */
  async function saveBackground(req, file) {
    const buf = await readRawLimited(req, BACKGROUND_MAX_BYTES, 'Bild zu groß (höchstens 6 MB)', HttpError);
    const type = backgroundTypeOf(buf);
    if (!type) throw new HttpError(400, 'Erlaubt sind JPEG, PNG und WebP');
    const dim = imgSize(buf, type);
    if (!dim) throw new HttpError(400, 'Bildgröße nicht lesbar');
    if (dim.w > BACKGROUND_MAX_SIDE_PX || dim.h > BACKGROUND_MAX_SIDE_PX || dim.w * dim.h > BACKGROUND_MAX_PIXELS) {
      throw new HttpError(400, `Bild zu groß (${dim.w} × ${dim.h} Pixel, höchstens 8000 × 8000)`);
    }
    ownImageWrite(core, file, buf);
    return type;
  }
  // Background image of the app (for all devices): JPEG/PNG/WebP, already downscaled in the browser
  /**
   * Routes for the background image (upload, fetch, delete).
   * @param {AppRequest} req
   * @param {AppResponse} res
   * @param {string} method
   * @returns {Promise<boolean>}
   */
  async function uiBackgroundRoutes(req, res, method) {
    const file = path.join(DATA_DIR, 'background.img');
    /** Remember the background image of the UI (null = none). @type {(value: number|null, type: string|null) => import('node:sqlite').StatementResultingChanges} */
    const setBackground = (value, type) => saveUiSetting({ bg: value, bg_type: type || null });
    if (method === 'GET') {
      if (!fs.existsSync(file)) throw new HttpError(404, 'Kein Hintergrundbild');
      // Type from the fixed list only (an imported backup could otherwise bring e.g. text/html along)
      const storedType = (getSettings().ui || {}).bg_type;
      // Address changes with ?v=
      const headers = { 'Content-Type': BACKGROUND_TYPES.includes(storedType) ? storedType : 'image/jpeg', 'Cache-Control': 'private, max-age=31536000' };
      return sendBuffer(res, headers, fs.readFileSync(file));
    }
    if (method === 'PUT') {
      const type = await saveBackground(req, file);
      setBackground(Date.now(), type);
      return reply(res, 200, getSettings().ui);
    }
    if (method !== 'DELETE') return false;
    fs.rmSync(file, { force: true });
    setBackground(null, null);
    return reply(res, 200, getSettings().ui);
  }
  /** @type {RouteTable} */
  const UI_ROUTES = {
    qr: { GET: ({ res, url }) => sendBuffer(res, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' }, appQrSvg(url)) },
    addresses: { GET: ({ res }) => reply(res, 200, appAddresses()) },
  };
  /** /api/ui/… @param {ApiRoute} route @returns {boolean|Promise<boolean>} */
  function uiRoutes(route) {
    const { req, res, method, action } = route;
    if (action === 'image') return uiImageRoutes(req, res, method);
    if (action === 'background') return uiBackgroundRoutes(req, res, method);
    const handler = routeHandler(UI_ROUTES, action, method);
    return handler ? handler(route) : false;
  }

  Object.assign(core, /** @satisfies {CoreUiRoutes} */ ({ statusRoutes, logRoutes, pvTest, uiRoutes }));
}
