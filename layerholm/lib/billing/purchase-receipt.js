// Purchase receipts (function "purchase_receipts"): a receipt (shop, purchase date, receipt number, total, warranty, line items and a
// file – PDF, photo or e-invoice) belongs to one or more devices (printer, AMS), each device with its own amount
// (e.g. printer 1,299 €, bundled AMS "included in delivery" 0 €). Data and cost rule: lib/billing/purchase-receipt-data.js.
// The files are in the data folder under purchase-receipts/ (so they go into the migration package, lib/backup/migration.js); the file name on
// disk is always assigned by the server – the name from the browser is only displayed (no path trick possible).
//   GET    purchase-receipts                 all devices with receipt details (+ all receipts, not for view-only users)
//   GET    purchase-receipts/<printer|ams>/<id> one device
//   PUT    purchase-receipts/'<art>'/<id>      details about the device { purchase_date, receipt_no, shop, price, warranty_months } (Admin)
//   PUT    purchase-receipts/'<art>'/<id>/file?name= upload the file as raw data (creates the receipt if needed)        (admin)
//   GET    purchase-receipts/'<art>'/<id>/file download the file (not for view-only users)
//   DELETE purchase-receipts/'<art>'/<id>/file delete the file                                                      (admin)
//   GET    purchase-receipts/receipt[/<bid>] receipts or one receipt with devices, line items, remainder (not for view-only users)
//   POST   purchase-receipts/receipt         new receipt { purchase_date, receipt_no, shop, warranty_months, total, positions, 'geraete' } (admin)
//   PUT    purchase-receipts/receipt/<bid>   change the receipt ('geraete' = [{ kind, id, amount, position, included }] replaces the assignment) (admin)
//   DELETE purchase-receipts/receipt/<bid>   delete the receipt including its file                                (admin)
//   PUT|GET|DELETE purchase-receipts/receipt/<bid>/file file of the receipt
//   POST   purchase-receipts/receipt/<bid>/parse read the stored file again → suggestion with line items  (admin)
//   POST   purchase-receipts/parse           file as raw data → suggestion (lib/billing/receipt-reader.js), stores nothing (admin)
//   GET    purchase-receipts/parse           switches for automatic receipt reading / text recognition (OCR) and whether Tesseract is present (admin)
//   PUT    purchase-receipts/parse           set the switches { auto, ocr }                                (admin)
// View-only users get only the purchase date and warranty – shop, price, receipt number and file are business data.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readRawLimited, sendFileStream, MB } from '../http/routes-helper.js';
import { attachmentHeader } from '../util/util.js';
import { readReceipt, ocrStatus } from './receipt-reader.js';
import { llmOn } from '../ai/llm.js';
import { purchaseHidden } from '../core/view-visibility.js';
import { aiOnHomeNetwork } from './receipt-redaction.js';
import { looksLikeXml } from './receipt-reader/e-invoice.js';
import { createPurchaseReceiptData, KINDS, DEFAULT_WARRANTY_MONTHS } from './purchase-receipt-data.js';
import { settingSet } from '../core/setting-save.js';
import { cutText } from '../../shared/cut-text.js';

export { addMonths, DEFAULT_WARRANTY_MONTHS } from './purchase-receipt-data.js';
/** largest receipt file – a phone photo or a multi-page PDF fits easily */
const RECEIPT_MAX_BYTES = 15 * MB;
const NAME_MAX = 120;
// Name on disk: type or "beleg", number, random part, extension – only such a name is ever read (protection against ../ from an imported database)
const STORED_RE = /^(printer|ams|beleg)-\d{1,9}-[0-9a-f]{16}\.(pdf|jpg|png|webp|xml)$/;
const PNG_MAGIC = '89504e470d0a1a0a';
/** allowed file types: extension and content type (xml = e-invoice, XRechnung) */
const FILE_TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', xml: 'application/xml' };
/** this much of the start of an XML file is enough to recognise an e-invoice */
const XML_HEAD_CHARS = 4096;
const E_INVOICE_RE = /CrossIndustryInvoice|urn:oasis:names:specification:ubl:schema:xsd:(Invoice|CreditNote)-2/;
// Switches of the receipt reader (settings table, default: on)
const SETTING_AUTO = 'receipt_auto';
const SETTING_OCR = 'receipt_ocr';
/** Receipts unredacted to an AI outside the home network (default: off = redacted, decision of 01.12.) */
const SETTING_UNREDACTED = 'receipt_ai_unmasked';
const MIN_FILE_BYTES = 12;           // this much is needed to recognise the file type (WebP header)
const STORED_RANDOM_BYTES = 8;       // random part of the file name (16 hex characters, see STORED_RE)
const TOO_BIG_MESSAGE = 'Datei zu groß (höchstens 15 MB)';

/**
 * Recognise the file type from the file header – the browser's value does not count (it can be forged at will).
 * @param {Buffer} buf
 * @returns {keyof typeof FILE_TYPES | null}
 */
export function receiptTypeOf(buf) {
  if (buf.length < MIN_FILE_BYTES) return null;
  if (buf.toString('latin1', 0, 5) === '%PDF-') return 'pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('hex', 0, 8) === PNG_MAGIC) return 'png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return looksLikeXml(buf) && E_INVOICE_RE.test(buf.toString('utf8', 0, XML_HEAD_CHARS)) ? 'xml' : null;
}

/**
 * Displayed file name: without path and control characters, shortened.
 * @param {string|null} raw name from the browser
 * @param {string} ext recognised extension
 * @returns {string}
 */
function cleanFileName(raw, ext) {
  const base = cutText(String(raw || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim(), NAME_MAX);
  return base || `Kaufbeleg.${ext}`;
}

/**
 * @typedef {object} PurchaseReceiptDeps
 * @property {import('../core/types.js').Db} db
 * @property {string} DATA_DIR
 * @property {import('../core/types.js').HttpErrorClass} HttpError
 * @property {import('../core/types.js').SendFn} send
 * @property {import('../core/types.js').ReadBodyFn} readBody
 * @property {import('../core/types.js').TodayFn} today
 * @property {import('../core/types.js').FeatOnFn} featOn
 * @property {<T>(fn: () => T) => T} [transaction] several write operations together (receipt and assignments)
 * @property {(bytes: number) => boolean} [canWrite] enough space in the data folder?
 * @property {() => import('../ai/llm.js').LlmConfig|null} [kiConfig] configured AI (last stage of the receipt reader)
 */

/**
 * Receipt files in the folder purchase-receipts/: store, deliver, delete, read.
 * @param {{ DIR: string, HttpError: import('../core/types.js').HttpErrorClass, canWrite: (bytes: number) => boolean }} deps
 * @returns {Record<string, any>} see the return value at the end
 */
function createPurchaseReceiptFiles({ DIR, HttpError, canWrite }) {
  /** Path of a stored file – only for names matching STORED_RE, otherwise null. @param {string|null|undefined} stored @returns {string|null} */
  function storedPath(stored) {
    if (!stored || !STORED_RE.test(stored)) return null;
    const full = path.join(DIR, stored);
    return path.dirname(full) === DIR ? full : null;
  }
  /** Delete the stored receipt file if present. @type {(stored: string|null|undefined) => void} */
  const removeStored = (stored) => { const full = storedPath(stored); if (full) fs.rmSync(full, { force: true }); };

  /**
   * Read and check the uploaded file: size limited, type from the file header, enough space.
   * @param {import('../core/types.js').AppRequest} req
   * @returns {Promise<{ buf: Buffer, ext: keyof typeof FILE_TYPES }>}
   */
  async function receive(req) {
    if ((Number(req.headers['content-length']) || 0) > RECEIPT_MAX_BYTES) throw new HttpError(413, TOO_BIG_MESSAGE);
    const buf = await readRawLimited(req, RECEIPT_MAX_BYTES, TOO_BIG_MESSAGE, HttpError);
    const ext = receiptTypeOf(buf);
    if (!ext) throw new HttpError(415, 'Erlaubt sind PDF, Foto (JPEG, PNG, WebP) und E-Rechnung (XML)');
    if (!canWrite(buf.length)) throw new HttpError(507, 'Zu wenig Speicherplatz für den Beleg');
    return { buf, ext };
  }
  /**
   * Store the checked file under its own name (fully written first, then visible).
   * @param {{ buf: Buffer, ext: keyof typeof FILE_TYPES }} got
   * @param {number} bid receipt ID (part of the file name)
   * @param {URL} url ?name= file name for display
   * @returns {{ file: string, name: string, type: string, size: number }}
   */
  function write({ buf, ext }, bid, url) {
    const stored = `beleg-${bid}-${crypto.randomBytes(STORED_RANDOM_BYTES).toString('hex')}.${ext}`;
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, `.${stored}.tmp`), buf);
    fs.renameSync(path.join(DIR, `.${stored}.tmp`), path.join(DIR, stored));
    return { file: stored, name: cleanFileName(url.searchParams.get('name'), ext), type: FILE_TYPES[ext], size: buf.length };
  }

  /**
   * Send the file – type from the fixed list, as an attachment (the browser must not run any of it as a page).
   * @param {import('../core/types.js').AppResponse} res
   * @param {import('../core/types.js').DbRow|undefined} doc
   * @returns {boolean}
   */
  function download(res, doc) {
    const full = storedPath(doc && doc.file);
    if (!full || !fs.existsSync(full)) throw new HttpError(404, 'Kein Beleg hinterlegt');
    const ext = /** @type {keyof typeof FILE_TYPES} */ (path.extname(full).slice(1));
    sendFileStream(res, { 'Content-Type': FILE_TYPES[ext], 'Content-Disposition': attachmentHeader(doc.file_name || `Kaufbeleg.${ext}`),
      'Content-Length': fs.statSync(full).size, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }, full);
    return true;
  }
  /** Content of a stored file (for reading it again). @param {import('../core/types.js').DbRow|undefined} doc @returns {Promise<Buffer>} */
  async function readStored(doc) {
    const full = storedPath(doc && doc.file);
    if (!full || !fs.existsSync(full)) throw new HttpError(404, 'Kein Beleg hinterlegt');
    return fs.promises.readFile(full);
  }
  return { receive, write, download, removeStored, readStored };
}

/**
 * Receipt reader part: switches for automatic reading / text recognition (OCR) and suggestion from a file.
 * @param {{ db: import('../core/types.js').Db, kiConfig: () => import('../ai/llm.js').LlmConfig|null }} deps
 * @returns {Record<string, any>} see the return value at the end
 */
function createPurchaseReceiptReader({ db, kiConfig: aiConfig }) {
  /**
   * Switch from the settings table (missing = default).
   * @param {string} key
   * @param {boolean} [defaults] if not set
   * @returns {boolean}
   */
  function switchOn(key, defaults = true) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    try { return row ? !!Number(JSON.parse(String(row.value))) : defaults; } catch { return defaults; }
  }
  /** Save the receipt reader switch (on/off). @type {(key: string, on: boolean) => void} */
  const setSwitch = (key, on) => {
    settingSet(db, key, on ? 1 : 0);
  };
  /**
   * Switches and state of the text recognition (for the dialog).
   * @param {boolean} [fresh=false] search for Tesseract again
   * @returns {Promise<{ auto: boolean, ocr: boolean, ocr_available: boolean, ocr_version: string|null, ocr_langs: string[], ki: boolean,
   *   ai_outside: boolean, ai_unredacted: boolean }>} ai_outside: AI outside the home network
   */
  async function status(fresh = false) {
    const ocr = await ocrStatus(fresh);
    const ai = aiConfig();
    return { auto: switchOn(SETTING_AUTO), ocr: switchOn(SETTING_OCR), ocr_available: ocr.available, ocr_version: ocr.version, ocr_langs: ocr.langs,
      ki: !!ai && llmOn(ai), ai_outside: !!ai && llmOn(ai) && !aiOnHomeNetwork(ai), ai_unredacted: switchOn(SETTING_UNREDACTED, false) };
  }
  /**
   * Read the file content → suggestion { date, number, vendor, total, positions, source, confidence, message }.
   * @param {Buffer} buf
   * @param {string} mime
   * @param {boolean} [force=false] also when automatic reading is switched off (explicitly requested)
   * @returns {Promise<object>}
   */
  async function suggest(buf, mime, force = false) {
    if (!force && !switchOn(SETTING_AUTO)) return { off: true, message: 'Automatisches Auslesen ist ausgeschaltet.' };
    return readReceipt(buf, mime, { ocr: switchOn(SETTING_OCR), ki: aiConfig(), aiRedact: !switchOn(SETTING_UNREDACTED, false) });
  }
  /**
   * Set the switches from the input.
   * @param {import('../core/types.js').JsonBody} body { auto, ocr }
   * @returns {void}
   */
  function setSwitches(body) {
    if ('auto' in body) setSwitch(SETTING_AUTO, !!body.auto);
    if ('ocr' in body) setSwitch(SETTING_OCR, !!body.ocr);
    if ('ai_unredacted' in body) setSwitch(SETTING_UNREDACTED, !!body.ai_unredacted);
  }
  return { status, suggest, setSwitches };
}

/**
 * Without a transaction passed in: savepoint (also works inside an already running transaction).
 * @param {import('../core/types.js').Db} db
 * @returns {<T>(fn: () => T) => T}
 */
function savepointTransaction(db) {
  return (fn) => {
    db.exec('SAVEPOINT kaufbeleg');
    try {
      const r = fn();
      db.exec('RELEASE kaufbeleg');
      return r;
    } catch (e) {
      db.exec('ROLLBACK TO kaufbeleg'); db.exec('RELEASE kaufbeleg');
      throw e;
    }
  };
}

/**
 * Purchase receipts for printers and AMS.
 * @param {PurchaseReceiptDeps} deps
 * @returns {{ handle: (req: import('../core/types.js').AppRequest, res: import('../core/types.js').AppResponse, parts: string[], url: URL) => Promise<boolean>,
 *   info: (kind: string, id: number, viewer?: boolean) => import('./purchase-receipt-data.js').PurchaseReceiptInfo|null, DIR: string }}
 */
export function createPurchaseReceipt({ db, DATA_DIR, HttpError, send, readBody, today, featOn, transaction = savepointTransaction(db), canWrite = () => true,
  kiConfig: aiConfig = () => null }) {
  const DIR = path.join(DATA_DIR, 'purchase-receipts');
  const data = createPurchaseReceiptData({ db, HttpError, today });
  const files = createPurchaseReceiptFiles({ DIR, HttpError, canWrite });
  const reader = createPurchaseReceiptReader({ db, kiConfig: aiConfig });
  const { info } = data;

  const isAdmin = (req) => !!(req.me && req.me.role === 'admin');
  // without login (should never get here) the request counts as view-only – better to show too little
  const isViewer = (req) => !req.me || purchaseHidden(req.me);
  /** Throws 403 if no admin is logged in. @type {(req: import('../core/types.js').AppRequest) => void} */
  const requireAdmin = (req) => { if (!isAdmin(req)) throw new HttpError(403, 'Kaufbelege ändern darf nur ein Admin'); };
  /** Throws 403 for view-only users. @type {(req: import('../core/types.js').AppRequest) => void} */
  const requireNotViewer = (req) => { if (isViewer(req)) throw new HttpError(403, 'Belege sind für „Nur ansehen“ nicht sichtbar'); };

  /**
   * Upload a file and record it on the receipt; an old file is replaced.
   * @param {import('../core/types.js').AppRequest} req
   * @param {() => number} bidOf receipt (created if needed when uploading via a device)
   * @param {URL} url
   * @returns {Promise<void>}
   */
  async function upload(req, bidOf, url) {
    const got = await files.receive(req);
    const bid = bidOf();
    const file = files.write(got, bid, url);
    const old = data.setFile(bid, file);
    if (old && old !== file.file) files.removeStored(old);
  }
  /** Remove the file from the receipt and delete it. @param {number|null} bid @returns {void} */
  function removeFile(bid) {
    const doc = bid === null ? undefined : data.docRow(bid);
    if (!doc || !doc.file) throw new HttpError(404, 'Kein Beleg hinterlegt');
    files.removeStored(data.setFile(bid, null));
  }

  /**
   * Routes for the file (…/datei); bid = receipt (null: device still without a receipt).
   * @param {import('../core/types.js').AppRequest} req
   * @param {import('../core/types.js').AppResponse} res
   * @param {number|null} bid
   * @param {URL} url
   * @param {() => number} ensure create the receipt if there is none yet (upload via the device)
   * @returns {Promise<boolean|'changed'>} 'changed' = changed, the caller sends the response
   */
  async function fileRoute(req, res, bid, url, ensure) {
    if (req.method === 'GET') {
      requireNotViewer(req);
      return files.download(res, bid === null ? undefined : data.docRow(bid));
    }
    requireAdmin(req);
    if (req.method === 'PUT' || req.method === 'POST') { await upload(req, () => bid ?? ensure(), url); return 'changed'; }
    if (req.method !== 'DELETE') return false;
    removeFile(bid);
    return 'changed';
  }

  /**
   * Routes purchase-receipts/parse (admin only – whoever may not change receipts needs no suggestion).
   * @param {import('../core/types.js').AppRequest} req
   * @param {import('../core/types.js').AppResponse} res
   * @param {URL} url ?new=1 searches for Tesseract again
   * @returns {Promise<boolean>}
   */
  async function readerRoute(req, res, url) {
    requireAdmin(req);
    if (req.method === 'GET') return send(res, 200, await reader.status(url.searchParams.get('new') === '1')), true;
    if (req.method === 'POST') {
      if (Number(req.headers['content-length']) > RECEIPT_MAX_BYTES) throw new HttpError(413, TOO_BIG_MESSAGE);
      const buf = await readRawLimited(req, RECEIPT_MAX_BYTES, TOO_BIG_MESSAGE, HttpError);
      return send(res, 200, await reader.suggest(buf, String(req.headers['content-type'] || ''))), true;
    }
    if (req.method !== 'PUT') return false;
    reader.setSwitches((await readBody(req)) || {});
    return send(res, 200, await reader.status()), true;
  }

  // ---------- Routes ----------
  /**
   * purchase-receipts/receipt/<bid> without a subpath: read, change, delete.
   * @param {import('../core/types.js').AppRequest} req
   * @param {import('../core/types.js').AppResponse} res
   * @param {number} bid
   * @returns {Promise<boolean>}
   */
  async function oneDocRoute(req, res, bid) {
    if (req.method === 'GET') return requireNotViewer(req), send(res, 200, data.docView(bid)), true;
    requireAdmin(req);
    if (req.method === 'PUT') {
      const body = (await readBody(req)) || {};
      return send(res, 200, transaction(() => data.saveDoc(bid, body))), true;
    }
    if (req.method !== 'DELETE') return false;
    files.removeStored(transaction(() => data.deleteDoc(bid)));
    return send(res, 200, { ok: true }), true;
  }
  /**
   * purchase-receipts/receipt without a number: list or new receipt.
   * @param {import('../core/types.js').AppRequest} req
   * @param {import('../core/types.js').AppResponse} res
   * @returns {Promise<boolean>}
   */
  async function docsRoute(req, res) {
    if (req.method === 'GET') return requireNotViewer(req), send(res, 200, { items: data.docs() }), true;
    if (req.method !== 'POST') return false;
    requireAdmin(req);
    const body = (await readBody(req)) || {};
    return send(res, 201, transaction(() => data.saveDoc(null, body))), true;
  }
  /**
   * purchase-receipts/receipt[/<bid>[/file|/parse]].
   * @param {import('../core/types.js').AppRequest} req
   * @param {import('../core/types.js').AppResponse} res
   * @param {string|undefined} idText
   * @param {string|undefined} sub
   * @param {URL} url
   * @returns {Promise<boolean>}
   */
  async function docRoute(req, res, idText, sub, url) {
    if (!idText) return docsRoute(req, res);
    const bid = Number(idText);
    if (!Number.isSafeInteger(bid) || bid <= 0 || !data.docRow(bid)) throw new HttpError(404, 'Beleg nicht gefunden');
    if (!sub) return oneDocRoute(req, res, bid);
    if (sub === 'parse' && req.method === 'POST') {
      requireAdmin(req);
      const doc = data.docRow(bid);
      return send(res, 200, await reader.suggest(await files.readStored(doc), String(doc.file_type || ''), true)), true;
    }
    if (sub !== 'file') return false;
    const done = await fileRoute(req, res, bid, url, () => bid);
    return done === 'changed' ? (send(res, 200, data.docView(bid)), true) : done;
  }
  /**
   * purchase-receipts/<printer|ams>/<id>[/file].
   * @param {import('../core/types.js').AppRequest} req
   * @param {import('../core/types.js').AppResponse} res
   * @param {string} kind
   * @param {number} id
   * @param {string|undefined} sub
   * @param {URL} url
   * @returns {Promise<boolean>}
   */
  async function deviceRoute(req, res, kind, id, sub, url) {
    if (sub === 'file') {
      const link = data.linkOf(kind, id);
      const done = await fileRoute(req, res, link ? link.receipt_id : null, url, () => transaction(() => data.ensureDocFor(kind, id)));
      return done === 'changed' ? (send(res, 200, info(kind, id)), true) : done;
    }
    if (sub) return false;
    if (req.method === 'GET') return send(res, 200, info(kind, id, isViewer(req))), true;
    if (req.method !== 'PUT') return false;
    requireAdmin(req);
    const body = (await readBody(req)) || {};
    return send(res, 200, transaction(() => data.saveDevice(kind, id, body))), true;
  }

  /**
   * /api/purchase-receipts/…
   * @param {import('../core/types.js').AppRequest} req
   * @param {import('../core/types.js').AppResponse} res
   * @param {string[]} parts
   * @param {URL} url
   * @returns {Promise<boolean>}
   */
  async function handle(req, res, parts, url) {
    const [, kind, idText, sub] = parts;
    if (!featOn('purchase_receipts')) throw new HttpError(404, 'Kaufbelege sind unter Einstellungen › Funktionen ausgeschaltet');
    if (!kind && req.method === 'GET') {
      const viewer = isViewer(req);
      return send(res, 200, { default_months: DEFAULT_WARRANTY_MONTHS, items: data.list(viewer), ...(viewer ? {} : { receipts: data.docs() }) }), true;
    }
    if (kind === 'parse' && !idText) return readerRoute(req, res, url);
    if (kind === 'receipt') return docRoute(req, res, idText, sub, url);
    const id = Number(idText);
    if (!KINDS.has(kind) || !Number.isSafeInteger(id) || id <= 0 || !data.device(kind, id)) throw new HttpError(404, 'Gerät nicht gefunden');
    return deviceRoute(req, res, kind, id, sub, url);
  }

  return { handle, info, DIR };
}
