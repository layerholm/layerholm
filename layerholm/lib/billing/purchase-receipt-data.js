// Purchase receipts – data part (for lib/billing/purchase-receipt.js): a receipt (purchase_receipt_docs: shop, purchase date, receipt number, total,
// warranty, line items, file) belongs to one or more devices (purchase_receipt_devices: printer or AMS, at most
// one receipt per device), each device with its own amount – 0 € with "included in delivery", e.g. for an AMS that came with the printer.
// Costs only once: the amount of a printer is stored in printers.price (the cost calculation derives depreciation and
// "costs per printer" from it), it is written there when the receipt is saved and read from there. If a printer is detached from
// the receipt, its purchase price is 0 again – otherwise it would count twice after being moved. The amount of an AMS is stored only here and
// counts in "costs per printer" for the printer the AMS is attached to (lib/printing/print-costs.js). Tables: lib/db/schema.js.
import { refuseBookedNumber } from '../db/duplicate-lock.js';
import { round2, parseAmount, isPlausibleDate, latestDocumentDate, dateProblem } from '../util/util.js';
import { mustExist } from '../http/http-error.js';
import { cutText } from '../../shared/cut-text.js';
import { placeWithPrinter } from '../db/slot-place.js';

/** usual statutory warranty in months, as long as nothing else is entered */
export const DEFAULT_WARRANTY_MONTHS = 24;
const MAX_WARRANTY_MONTHS = 240;
const MAX_PRICE = 1_000_000;
const SHOP_MAX = 80;
const RECEIPT_NO_MAX = 40;
const POSITION_TEXT_MAX = 120;
/** a receipt keeps at most this many line items */
const MAX_POSITIONS = 60;
/** this many devices fit on one receipt */
const MAX_DEVICES = 20;
const MONTHS_PER_YEAR = 12;
export const KINDS = new Set(['printer', 'ams']);
const CONTROL_RE = /[\u0000-\u001f\u007f]/g;

/**
 * @typedef {import('../core/types.js').HttpErrorClass} HttpErrorClass
 * @typedef {{ kind: 'printer'|'ams', id: number, amount: number|null, position: number|null, included: boolean }} DeviceInput
 * @typedef {{ text: string, amount: number }} Position
 * @typedef {{ purchase_date: string|null, receipt_no: string|null, shop: string|null, warranty_months: number }} ReceiptHeader
 */
/**
 * Receipt details of a device (for the browser; view-only users get only name, purchase date and warranty).
 * @typedef {object} PurchaseReceiptInfo
 * @property {string} kind printer | ams
 * @property {number} id
 * @property {string} name
 * @property {string|null} type model or AMS type
 * @property {string|null} purchase_date
 * @property {number} warranty_months
 * @property {string|null} warranty_until
 * @property {boolean} expired
 * @property {number|null} [receipt_id]
 * @property {string|null} [shop]
 * @property {string|null} [receipt_no]
 * @property {number|null} [price] amount of this device
 * @property {boolean} [included] included in delivery (0 €)
 * @property {number|null} [total] total of the receipt
 * @property {Array<{ kind: string, id: number, name: string, amount: number|null }>} [other_devices] other devices on the receipt
 * @property {{ name: string, type: string, size: number }|null} [file]
 * @property {string|null} [position_text]
 */

/**
 * Date plus months; if the day does not exist (31st + 1 month), the last day of the month applies.
 * @param {string|null|undefined} date YYYY-MM-DD
 * @param {number|null|undefined} months
 * @returns {string|null} YYYY-MM-DD or null without a purchase date
 */
export function addMonths(date, months) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  if (!m || !Number.isFinite(Number(months))) return null;
  const total = Number(m[1]) * MONTHS_PER_YEAR + Number(m[2]) - 1 + Math.round(Number(months));
  const year = Math.floor(total / MONTHS_PER_YEAR), month = total % MONTHS_PER_YEAR;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(Number(m[3]), lastDay);
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Money amount from the input ("1.299,00 €", "1.234", "349", 0): empty = null, otherwise ≥ 0 and rounded to cents.
 * Read like amounts everywhere (lib/util/util.js parseAmount) – before, "1.234" became 1.23 € here (concept of 01.12., F3).
 * @param {unknown} value
 * @param {HttpErrorClass} HttpError
 * @param {string} label for the error message
 * @returns {number|null}
 */
export function parseMoney(value, HttpError, label = 'Preis') {
  if (String(value ?? '').trim().replace(/[\s€]/g, '') === '') return null;
  return moneyChecked(parseAmount(value), HttpError, label);
}
/** Check an amount: a number, not negative, below the upper limit. @param {number} n @param {HttpErrorClass} HttpError @param {string} label @returns {number} */
function moneyChecked(n, HttpError, label) {
  if (!(Number.isFinite(n) && n >= 0 && n < MAX_PRICE)) throw new HttpError(400, `${label} als Zahl, z. B. 1299,00`);
  return round2(n);
}

/**
 * Check the header of a receipt: date, receipt number, shop, warranty in months.
 * @param {import('../core/types.js').JsonBody} body
 * @param {HttpErrorClass} HttpError
 * @returns {ReceiptHeader}
 */
function cleanHead(body, HttpError) {
  const date = String(body.purchase_date ?? '').trim();
  if (date && !addMonths(date, 0)) throw new HttpError(400, 'Kaufdatum als Datum (JJJJ-MM-TT)');
  if (date && !isPlausibleDate(date)) throw new HttpError(400, dateProblem(date, 'Kaufdatum'));
  if (date > latestDocumentDate()) throw new HttpError(400, 'Das Kaufdatum liegt in der Zukunft');
  const monthsText = String(body.warranty_months ?? '').trim();
  const months = monthsText === '' ? DEFAULT_WARRANTY_MONTHS : Math.round(Number(monthsText));
  if (!(Number.isFinite(months) && months >= 0 && months <= MAX_WARRANTY_MONTHS)) throw new HttpError(400, 'Garantie in Monaten (0 bis 240)');
  const receiptNo = cutText(String(body.receipt_no ?? '').replace(CONTROL_RE, '').trim(), RECEIPT_NO_MAX) || null;
  const shop = cutText(String(body.shop ?? '').replace(CONTROL_RE, '').trim(), SHOP_MAX) || null;
  return { purchase_date: date || null, receipt_no: receiptNo, shop, warranty_months: months };
}

/**
 * Line items from the receipt reader (or sent back by the browser): text shortened, amount as a number; unusable entries are dropped.
 * @param {unknown} list
 * @returns {Position[]}
 */
export function cleanPositions(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_POSITIONS).map((p) => ({
    text: cutText(String(p && p.text ? p.text : '').replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim(), POSITION_TEXT_MAX),
    amount: Number(p && p.amount),
  })).filter((p) => p.text && Number.isFinite(p.amount) && Math.abs(p.amount) < MAX_PRICE).map((p) => ({ ...p, amount: round2(p.amount) }));
}

/**
 * Check one device of the assignment: type, number, amount (empty = still open), position, "included in delivery" (= 0 €).
 * @param {any} g
 * @param {number} positionCount
 * @param {HttpErrorClass} HttpError
 * @returns {DeviceInput}
 */
function cleanDevice(g, positionCount, HttpError) {
  const id = Number(g && g.id);
  if (!g || !KINDS.has(g.kind) || !Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, 'Unbekanntes Gerät in der Zuordnung');
  const inclusive = g.included === true || g.included === 1 || g.included === '1';
  const pos = g.position === null || g.position === undefined || g.position === '' ? null : Number(g.position);
  const position = Number.isInteger(pos) && pos >= 0 && pos < positionCount ? pos : null;
  return { kind: g.kind, id, amount: inclusive ? 0 : parseMoney(g.amount, HttpError, 'Betrag'), position, included: inclusive };
}

/**
 * Check the list of devices of a receipt (at least one, none twice).
 * @param {unknown} list
 * @param {number} positionCount
 * @param {HttpErrorClass} HttpError
 * @returns {DeviceInput[]}
 */
export function cleanDevices(list, positionCount, HttpError) {
  if (!Array.isArray(list) || !list.length) throw new HttpError(400, 'Mindestens ein Gerät zuordnen oder den Beleg löschen');
  if (list.length > MAX_DEVICES) throw new HttpError(400, `Höchstens ${MAX_DEVICES} Geräte je Beleg`);
  const out = list.map((g) => cleanDevice(g, positionCount, HttpError));
  if (new Set(out.map((g) => `${g.kind}:${g.id}`)).size !== out.length) throw new HttpError(400, 'Ein Gerät steht doppelt in der Zuordnung');
  return out;
}

/**
 * Purchase receipts: read, create, change, assign (without routes and files – those are in lib/billing/purchase-receipt.js).
 * @param {{ db: import('../core/types.js').Db, HttpError: HttpErrorClass, today: () => string }} deps
 * @returns {ReturnType<typeof createPurchaseReceiptRead> & ReturnType<typeof createPurchaseReceiptWrite>}
 */
export function createPurchaseReceiptData(deps) {
  const read = createPurchaseReceiptRead(deps);
  return { ...read, ...createPurchaseReceiptWrite({ ...deps, read }) };
}

/**
 * Reading part: devices with receipt details, receipts with devices.
 * @param {{ db: import('../core/types.js').Db, today: () => string }} deps
 * @returns {Record<string, any>} see the return value at the end
 */
function createPurchaseReceiptRead({ db, today }) {
  /**
   * Device (printer with purchase date/price from printers, AMS with name only).
   * @param {string} kind
   * @param {number} id
   * @returns {import('../core/types.js').DbRow|undefined}
   */
  function device(kind, id) {
    if (kind === 'printer') return db.prepare('SELECT id, name, model, purchase_date, price FROM printers WHERE id = ?').get(id);
    if (kind === 'ams') return db.prepare('SELECT id, name, type, printer_id FROM ams_units WHERE id = ?').get(id);
    return undefined;
  }
  /** Receipt row. @type {(bid: number) => import('../core/types.js').DbRow|undefined} */
  const docRow = (bid) => db.prepare('SELECT * FROM purchase_receipt_docs WHERE id = ?').get(bid);
  /** Assignment of a device. @type {(kind: string, id: number) => import('../core/types.js').DbRow|undefined} */
  const linkOf = (kind, id) => db.prepare('SELECT * FROM purchase_receipt_devices WHERE kind = ? AND ref_id = ?').get(kind, id);
  /** Assignments of a receipt (printers first). @type {(bid: number) => import('../core/types.js').DbRow[]} */
  const linksOf = (bid) => db.prepare("SELECT * FROM purchase_receipt_devices WHERE receipt_id = ? ORDER BY kind = 'printer' DESC, ref_id").all(bid);
  /** Stored line items. @type {(doc: import('../core/types.js').DbRow) => Position[]} */
  const positionsOf = (doc) => { try { return cleanPositions(JSON.parse(String(doc.positions || '[]'))); } catch { return []; } };

  /**
   * Amount of a device on the receipt: printer from printers.price (0 = not entered, except "included in delivery"), AMS from the assignment.
   * @param {import('../core/types.js').DbRow} link
   * @param {import('../core/types.js').DbRow} dev
   * @returns {number|null}
   */
  function amountOf(link, dev) {
    if (link.kind === 'printer') return Number(dev.price) > 0 ? Number(dev.price) : link.amount === 0 ? 0 : null;
    return link.amount === null || link.amount === undefined ? null : Number(link.amount);
  }
  /**
   * Warranty from purchase date and months.
   * @param {string|null} date
   * @param {number|null|undefined} storedMonths
   * @returns {{ warranty_months: number, warranty_until: string|null, expired: boolean }}
   */
  function warrantyOf(date, storedMonths) {
    const months = storedMonths ?? DEFAULT_WARRANTY_MONTHS;
    const until = addMonths(date, months);
    return { warranty_months: months, warranty_until: until, expired: !!until && until < today() };
  }
  /** File details for the browser. @type {(doc: import('../core/types.js').DbRow|undefined) => ({ name: string, type: string, size: number }|null)} */
  const fileView = (doc) => (doc && doc.file ? { name: doc.file_name || 'Kaufbeleg', type: doc.file_type || '', size: Number(doc.file_size) || 0 } : null);

  /** Name of a device as shown: a unit reads "P1S · AMS A" as everywhere. @type {(kind: string, id: number, dev: any) => string} */
  const shownName = (kind, id, dev) => (kind === 'ams' ? placeWithPrinter(db, id, dev.name) : dev.name);

  /**
   * Devices of a receipt with name and amount (deleted devices are dropped).
   * @param {number} bid
   * @param {Position[]} positions
   * @returns {Array<{ kind: string, id: number, name: string, type: string|null, amount: number|null, included: boolean, position: number|null, position_text: string|null }>}
   */
  function devicesOf(bid, positions) {
    return linksOf(bid).map((l) => ({ l, dev: device(l.kind, l.ref_id) })).filter((x) => x.dev).map(({ l, dev }) => ({
      kind: l.kind, id: l.ref_id, name: shownName(l.kind, l.ref_id, dev), type: dev.type || dev.model || null, amount: amountOf(l, dev), included: !!l.included,
      position: l.position ?? null, position_text: l.position !== null && positions[l.position] ? positions[l.position].text : null,
    }));
  }

  /** A receipt with header, line items, file, devices and the unassigned remainder. @param {number} bid @returns {Record<string, any>|null} */
  function docView(bid) {
    const doc = docRow(bid);
    if (!doc) return null;
    const positions = positionsOf(doc), devices = devicesOf(bid, positions);
    const assigned = round2(devices.reduce((s, g) => s + (g.amount || 0), 0));
    const total = doc.total === null || doc.total === undefined ? null : Number(doc.total);
    return { id: doc.id, shop: doc.shop || null, receipt_no: doc.receipt_no || null, purchase_date: doc.purchase_date || null,
      ...warrantyOf(doc.purchase_date || null, doc.warranty_months), total, positions, file: fileView(doc), devices: devices,
      assigned, rest: total === null ? null : round2(total - assigned), updated_at: doc.updated_at || null };
  }

  /**
   * Receipt details of a device, for view-only users without shop, price and file.
   * @param {string} kind 'printer' | 'ams'
   * @param {number} id
   * @param {boolean} [viewer=false]
   * @returns {PurchaseReceiptInfo|null} null if the device does not exist
   */
  function info(kind, id, viewer = false) {
    const dev = KINDS.has(kind) ? device(kind, id) : undefined;
    if (!dev) return null;
    const link = linkOf(kind, id), doc = link ? docRow(link.receipt_id) : undefined;
    const date = (doc && doc.purchase_date) || (kind === 'printer' ? dev.purchase_date : null) || null;
    const base = { kind, id, name: shownName(kind, id, dev), type: dev.type || dev.model || null, purchase_date: date, ...warrantyOf(date, doc ? doc.warranty_months : null) };
    if (viewer) return base;
    const price = link && doc ? amountOf(link, dev) : kind === 'printer' && Number(dev.price) > 0 ? Number(dev.price) : null;
    const withValue = doc ? devicesOf(doc.id, []).filter((g) => !(g.kind === kind && g.id === id)).map((g) => ({ kind: g.kind, id: g.id, name: g.name, amount: g.amount })) : [];
    const positions = doc ? positionsOf(doc) : [];
    return { ...base, receipt_id: doc ? doc.id : null, shop: (doc && doc.shop) || null, receipt_no: (doc && doc.receipt_no) || null, price,
      included: !!(link && link.included), total: doc && doc.total !== null ? Number(doc.total) : null, other_devices: withValue, file: fileView(doc),
      position_text: link && link.position !== null && positions[link.position] ? positions[link.position].text : null };
  }

  /** All devices (printers, then AMS) with their receipt details. @param {boolean} viewer @returns {PurchaseReceiptInfo[]} */
  function list(viewer) {
    const ids = [...db.prepare('SELECT id FROM printers ORDER BY id').all().map((p) => ['printer', p.id]),
      ...db.prepare('SELECT id FROM ams_units ORDER BY sort, sortkey(name)').all().map((u) => ['ams', u.id])];
    return ids.map(([kind, id]) => info(String(kind), Number(id), viewer)).filter(Boolean);
  }
  /** All receipts (newest first) – for assigning a further device. @returns {Record<string, any>[]} */
  const docs = () => db.prepare('SELECT id FROM purchase_receipt_docs ORDER BY COALESCE(purchase_date, \'\') DESC, id DESC').all().map((d) => docView(Number(d.id)));

  return { device, docRow, linkOf, linksOf, positionsOf, info, list, docView, docs };
}

/**
 * Ask before a second receipt with the same number from the same shop; an unchanged receipt is not asked about again.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>|null} old stored receipt, null = new one
 * @param {Record<string, any>} head
 * @param {unknown} allow
 * @returns {void}
 */
function askBeforeTwice(db, old, head, allow) {
  if (old && old.receipt_no === head.receipt_no && old.shop === head.shop) return;
  const rows = db.prepare('SELECT purchase_date AS date, shop FROM purchase_receipt_docs WHERE namekey(trim(receipt_no)) = namekey(trim(?)) AND id IS NOT ?')
    .all(String(head.receipt_no ?? ''), old ? old.id : null);
  refuseBookedNumber({ number: head.receipt_no, shop: head.shop, rows, allow });
}

/**
 * Stop if a device does not exist or if another receipt would be left without any device (it could no longer be found).
 * @param {Record<string, any>} read reading part
 * @param {DeviceInput[]} devices devices of the target receipt
 * @param {number|null} bid target receipt, null = new
 * @param {HttpErrorClass} HttpError
 * @returns {void}
 */
function devicesMustBeFree({ device, linkOf, linksOf, docRow }, devices, bid, HttpError) {
  if (devices.some((g) => !device(g.kind, g.id))) throw new HttpError(404, 'Gerät nicht gefunden');
  const taken = new Set(devices.map((g) => `${g.kind}:${g.id}`));
  for (const g of devices) {
    const old = linkOf(g.kind, g.id);
    if (!old || old.receipt_id === bid) continue;
    const links = linksOf(old.receipt_id);
    if (links.some((/** @type {any} */ l) => !taken.has(`${l.kind}:${l.ref_id}`))) continue; // another device stays there
    const other = docRow(old.receipt_id) || {};
    const label = [other.shop, other.receipt_no].filter(Boolean).join(' ') || `#${old.receipt_id}`;
    const what = links.length > 1 ? 'Du nimmst alle Geräte vom Beleg' : `„${device(g.kind, g.id).name}“ ist das einzige Gerät auf dem Beleg`;
    throw new HttpError(409, `${what} ${label}. Trage dort erst ein anderes Gerät ein oder lösche den Beleg`);
  }
}

/**
 * Writing part: create, change, delete receipts, assign devices, record a file.
 * @param {{ db: import('../core/types.js').Db, HttpError: HttpErrorClass, read: Record<string, any> }} deps
 * @returns {Record<string, any>} see the return value at the end
 */
function createPurchaseReceiptWrite({ db, HttpError, read }) {
  const { device, docRow, linkOf, linksOf, docView, info } = read;
  const nowIso = () => new Date().toISOString();

  /**
   * Write the header (and, if applicable, total/line items) of a receipt.
   * @param {number} bid
   * @param {ReceiptHeader} head
   * @param {{ total?: number|null, positions?: Position[] }} [extra]
   * @returns {void}
   */
  function writeHead(bid, head, extra = {}) {
    db.prepare('UPDATE purchase_receipt_docs SET shop = ?, receipt_no = ?, purchase_date = ?, warranty_months = ?, updated_at = ? WHERE id = ?')
      .run(head.shop, head.receipt_no, head.purchase_date, head.warranty_months, nowIso(), bid);
    if ('total' in extra) db.prepare('UPDATE purchase_receipt_docs SET total = ? WHERE id = ?').run(extra.total ?? null, bid);
    if (extra.positions) db.prepare('UPDATE purchase_receipt_docs SET positions = ? WHERE id = ?').run(JSON.stringify(extra.positions), bid);
  }
  /** Printers of a receipt: write purchase date and amount to printers (the cost calculation uses them there). @param {number} bid @returns {void} */
  function syncPrinters(bid) {
    const doc = docRow(bid);
    for (const l of linksOf(bid).filter((x) => x.kind === 'printer')) {
      db.prepare('UPDATE printers SET purchase_date = ?, price = ? WHERE id = ?').run(doc.purchase_date || null, l.amount ?? 0, l.ref_id);
    }
  }
  /**
   * Remove an assignment; a printer loses its purchase price in the process (it would otherwise count twice after being moved).
   * @param {string} kind
   * @param {number} id
   * @returns {void}
   */
  function unlink(kind, id) {
    db.prepare('DELETE FROM purchase_receipt_devices WHERE kind = ? AND ref_id = ?').run(kind, id);
    if (kind === 'printer') db.prepare('UPDATE printers SET price = 0 WHERE id = ?').run(id);
  }
  /**
   * Replace the devices of a receipt (add, change, remove) and update the printers accordingly.
   * @param {number} bid
   * @param {DeviceInput[]} devices
   * @returns {void}
   */
  function replaceLinks(bid, devices) {
    const keep = new Set(devices.map((g) => `${g.kind}:${g.id}`));
    for (const l of linksOf(bid)) if (!keep.has(`${l.kind}:${l.ref_id}`)) unlink(l.kind, l.ref_id);
    for (const g of devices) {
      db.prepare(`INSERT INTO purchase_receipt_devices (receipt_id, kind, ref_id, amount, position, included) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(kind, ref_id) DO UPDATE SET receipt_id = excluded.receipt_id, amount = excluded.amount, position = excluded.position, included = excluded.included`)
        .run(bid, g.kind, g.id, g.amount, g.position, g.included ? 1 : 0);
    }
    syncPrinters(bid);
  }
  /** Create an empty receipt. @returns {number} receipt ID */
  const insertDoc = () => Number(db.prepare('INSERT INTO purchase_receipt_docs (created_at, updated_at) VALUES (?, ?)').run(nowIso(), nowIso()).lastInsertRowid);

  /**
   * Create or change a receipt: header, total, line items, devices (the list replaces the previous one if sent).
   * @param {number|null} bid null = new
   * @param {import('../core/types.js').JsonBody} body
   * @returns {Record<string, any>|null}
   */
  function saveDoc(bid, body) {
    if (bid !== null && !docRow(bid)) throw new HttpError(404, 'Beleg nicht gefunden');
    const head = cleanHead(bid === null ? body : { ...docRow(bid), ...body }, HttpError); // when changing, what is not sent stays
    const positions = 'positions' in body ? cleanPositions(body.positions) : bid === null ? [] : read.positionsOf(docRow(bid));
    const devices = 'devices' in body || bid === null ? cleanDevices(body.devices, positions.length, HttpError) : null;
    devicesMustBeFree(read, devices ?? [], bid, HttpError);
    askBeforeTwice(db, bid === null ? null : docRow(bid), head, body.allow_duplicate); // last: a yes must lead to a stored receipt
    const total = 'total' in body ? parseMoney(body.total, HttpError, 'Gesamtbetrag') : undefined;
    const id = bid ?? insertDoc();
    writeHead(id, head, { ...(total === undefined ? {} : { total }), positions });
    if (devices) replaceLinks(id, devices);
    else syncPrinters(id);
    return docView(id);
  }

  /** Delete a receipt: assignments removed (printers without purchase price), return value = stored file name to remove. @param {number} bid @returns {string|null} */
  function deleteDoc(bid) {
    const doc = mustExist(docRow(bid), 'Beleg nicht gefunden');
    for (const l of linksOf(bid)) unlink(l.kind, l.ref_id);
    db.prepare('DELETE FROM purchase_receipt_docs WHERE id = ?').run(bid);
    return doc.file || null;
  }

  /**
   * Receipt of a device – if it is missing, one is created with exactly this device.
   * @param {string} kind
   * @param {number} id
   * @returns {number} receipt ID
   */
  function ensureDocFor(kind, id) {
    const link = linkOf(kind, id);
    if (link && docRow(link.receipt_id)) return link.receipt_id;
    const bid = insertDoc();
    const dev = device(kind, id);
    const amount = kind === 'printer' && Number(dev.price) > 0 ? Number(dev.price) : null;
    if (kind === 'printer' && dev.purchase_date) db.prepare('UPDATE purchase_receipt_docs SET purchase_date = ? WHERE id = ?').run(dev.purchase_date, bid);
    db.prepare('INSERT OR REPLACE INTO purchase_receipt_devices (receipt_id, kind, ref_id, amount) VALUES (?, ?, ?, ?)').run(bid, kind, id, amount);
    return bid;
  }

  /**
   * Save details about a device { purchase_date, receipt_no, shop, price, warranty_months }: header of the receipt and amount of this device.
   * @param {string} kind
   * @param {number} id
   * @param {import('../core/types.js').JsonBody} body
   * @returns {Record<string, any>|null}
   */
  function saveDevice(kind, id, body) {
    const bid = ensureDocFor(kind, id);
    const head = cleanHead({ ...docRow(bid), ...body }, HttpError); // what was not sent stays
    const priced = 'price' in body, price = priced ? parseMoney(body.price, HttpError) : null;
    writeHead(bid, head, priced && linksOf(bid).length === 1 ? { total: price } : {}); // alone on the receipt: total = price of the device
    if (priced) db.prepare('UPDATE purchase_receipt_devices SET amount = ?, included = 0 WHERE kind = ? AND ref_id = ?').run(price, kind, id);
    syncPrinters(bid);
    return info(kind, id);
  }

  /**
   * Record or remove the file on the receipt; return value = previously stored file name.
   * @param {number} bid
   * @param {{ file: string, name: string, type: string, size: number }|null} file null = remove
   * @returns {string|null}
   */
  function setFile(bid, file) {
    const old = (docRow(bid) || {}).file || null;
    db.prepare('UPDATE purchase_receipt_docs SET file = ?, file_name = ?, file_type = ?, file_size = ?, updated_at = ? WHERE id = ?')
      .run(file ? file.file : null, file ? file.name : null, file ? file.type : null, file ? file.size : null, nowIso(), bid);
    return old;
  }

  return { saveDoc, deleteDoc, ensureDocFor, saveDevice, setFile };
}
