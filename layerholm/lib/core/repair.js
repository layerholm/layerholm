// Repairs (feature `repairs`): report a printer, AMS or another device as defective → case with state
// (defective → in check → waiting for spare part → in repair → OK again), notes and history per device.
// Spare parts can be entered in the case and end up in the inbound list (booked as costs with printer assignment).
// Warranty yes/no: without warranty, further costs (workshop, shipping …) are booked on completion as an expense on the printer,
// so they appear in `Kosten je Drucker` and in the hourly rate.
//   GET  repairs                     cases (open first) + devices
//   POST repairs                     new case { device_kind: printer|ams|other, device_id, other_name, title, description, warranty,
//                                    ticket_no, ticket_url }  (ticket at the manufacturer, e.g. Bambu support; link http/https only)
//   PUT  repairs/<id>                { status, title, description, warranty, cost, note, ticket_no, ticket_url }
//   POST repairs/<id>/part           spare part { description, qty, price, shop } → inbound list
//   DELETE repairs/<id>              delete a case (admin only, only without booked costs)
import { formatEuro, round2, jsonOr } from '../util/util.js';
import { withoutEmpty } from '../printers/empty-record.js';
import { strictNumber } from './input-values.js';
import { mustExist } from '../http/http-error.js';
import { multicolorNameNow } from './terms.js';
import fs from 'node:fs';
import { cutText } from '../../shared/cut-text.js';
/** Old words of yes/no answers (lib/core/legacy/answers.json) */
const OLD_ANSWERS = /** @type {{ yes: string, no: string }} */ (JSON.parse(fs.readFileSync(new URL('./legacy/answers.json', import.meta.url), 'utf8')));

/** Error text if the unit is missing (name after the printers). @returns {string} */
const unitMissing = () => `${multicolorNameNow()} nicht gefunden`;

const REPAIR_STATES = [
  ['defective', 'Defekt gemeldet'], ['checking', 'In Prüfung'], ['waiting_part', 'Wartet auf Ersatzteil'], ['in_repair', 'In Reparatur'], ['ok', 'Wieder OK'],
];
const STATE_OK = new Set(REPAIR_STATES.map(([k]) => k));

/** Maximum length of the title (case, spare part) */
const TITLE_MAX = 120;
/** Maximum length of the description of a case */
const DESCRIPTION_MAX = 2000;
/** Maximum length of a note on the history */
const NOTE_MAX = 1000;
/** Maximum length for names (other device, shop) */
const NAME_MAX = 80;
/** Maximum length of the description of a booked expense */
const EXPENSE_DESCRIPTION_MAX = 200;
/** The list shows at most this many cases */
const LIST_LIMIT = 300;
/** Costs from this amount count as a typo (old value stays) */
const MAX_COST = 100000;
/** Maximum number of pieces per spare part entry */
const MAX_PART_QTY = 99;
/** Maximum length of the ticket number at the manufacturer */
const TICKET_NO_MAX = 60;
/** Maximum length of the link to the ticket */
const TICKET_URL_MAX = 500;

/**
 * Ticket at the manufacturer from the input: only the fields sent along; empty = null. The link must be http:// or https://
 * (no javascript:, data: …, as it is shown as a link in the app).
 * @param {import('./types.js').JsonBody} body
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {{ ticket_no?: string|null, ticket_url?: string|null }}
 */
export function ticketFields(body, HttpError) {
  const out = {};
  if (body.ticket_no !== undefined) out.ticket_no = cutText(String(body.ticket_no ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim(), TICKET_NO_MAX) || null;
  if (body.ticket_url === undefined) return out;
  const raw = String(body.ticket_url ?? '').trim();
  if (!raw) return { ...out, ticket_url: null };
  let u = null;
  try { u = new URL(raw); } catch { u = null; }
  if (!u || !['http:', 'https:'].includes(u.protocol) || raw.length > TICKET_URL_MAX) throw new HttpError(400, 'Link zum Ticket als Adresse mit http:// oder https:// angeben');
  return { ...out, ticket_url: u.href };
}

/**
 * Costs from the input: empty → null, rounded to the cent, anything unreadable is refused.
 * @param {unknown} value input
 * @param {number | null} previous previous costs
 * @returns {number | null}
 */
function costFromInput(value, previous) {
  if (value === '' || value === null) return null;
  // `1.234,56` and `1.234` count with a thousands dot (F9b-04); unreadable is refused, never replaced by the previous value
  const c = strictNumber(value, 'Kosten', { min: 0, max: MAX_COST });
  return c === null ? previous : round2(c);
}

/**
 * The histories of all cases read once, each purchase receipt looked up once.
 * @param {import('./types.js').Db} db
 * @param {(kind: string, id: number | null) => any} receiptShort
 * @returns {{ receipt: (kind: string, id: number | null) => any, log: (id: number) => any[] }}
 */
function listReads(db, receiptShort) {
  const logs = new Map(), receipts = new Map();
  for (const { repair_id: id, ...row } of db.prepare('SELECT repair_id, ts, status, note, user FROM repair_log ORDER BY id').all()) {
    const list = logs.get(id);
    if (list) list.push(row); else logs.set(id, [row]);
  }
  /** Purchase receipt of a device, looked up once. @param {string} kind @param {number | null} id */
  const receipt = (kind, id) => {
    const key = `${kind} ${id}`;
    if (!receipts.has(key)) receipts.set(key, receiptShort(kind, id));
    return receipts.get(key);
  };
  return { log: (id) => logs.get(id) ?? [], receipt };
}

/** History of one case. @param {import('./types.js').Db} db @param {number} id @returns {any[]} */
const logOf = (db, id) => db.prepare('SELECT ts, status, note, user FROM repair_log WHERE repair_id = ? ORDER BY id').all(id);

/**
 * The window "Ersatzteil bestellen" sends what it showed: after an order or the end of the case on another device, nothing is ordered unseen.
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @param {Record<string, any>} body
 * @param {Record<string, any>} repair row of the case
 * @param {any[]} parts its ordered parts
 * @returns {void}
 * @throws {HttpError} 409 if the case has changed
 */
function assertSeen(HttpError, body, repair, parts) {
  if (body.seen !== undefined && body.seen !== `${parts.length}|${repair.closed_at || ''}`) {
    throw new HttpError(409, 'Zu dieser Reparatur hat sich inzwischen etwas geändert, zum Beispiel ein bestelltes Ersatzteil. Prüf den Vorgang, bevor du bestellst.');
  }
}

/**
 * Track repairs on printers (states see REPAIR_STATES).
 * @param {{ db: import('./types.js').Db, HttpError: import('./types.js').HttpErrorClass, send: import('./types.js').SendFn,
 *   readBody: import('./types.js').ReadBodyFn, today: () => string, transaction: <T>(fn: () => T) => T, featOn: (key: string) => boolean,
 *   receiptOf?: (kind: string, id: number) => ({ warranty_until: string|null, expired: boolean, file?: object|null }|null) }} deps
 *   receiptOf = purchase receipt of the device (lib/billing/purchase-receipt.js), null = none/feature off
 * @returns {Record<string, any>} routes and helpers (see the return at the end)
 */
export function createRepair({ db, HttpError, send, readBody, today, transaction, featOn, receiptOf = () => null }) {
  db.exec(`CREATE TABLE IF NOT EXISTS repairs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, device_kind TEXT NOT NULL, device_id INTEGER, device_name TEXT NOT NULL,
      title TEXT NOT NULL, description TEXT, status TEXT NOT NULL DEFAULT 'defective', warranty INTEGER,
      cost REAL, expense_id INTEGER, parts TEXT NOT NULL DEFAULT '[]',
      opened_at TEXT NOT NULL, closed_at TEXT, created_by TEXT, ticket_no TEXT, ticket_url TEXT);
    CREATE TABLE IF NOT EXISTS repair_log (id INTEGER PRIMARY KEY AUTOINCREMENT, repair_id INTEGER NOT NULL, ts TEXT NOT NULL,
      status TEXT, note TEXT, user TEXT);
    CREATE INDEX IF NOT EXISTS repairs_device ON repairs (device_kind, device_id);
    CREATE INDEX IF NOT EXISTS repair_log_repair ON repair_log (repair_id, id);`);
  /** Now as an ISO timestamp. @returns {string} */
  const nowIso = () => new Date().toISOString();
  /**
   * Input as truncated text.
   * @param {unknown} value input
   * @param {number} maxLength maximum length
   * @returns {string}
   */
  const text = (value, maxLength) => cutText(String(value ?? '').trim(), maxLength);
  /**
   * Spare parts list of a case (JSON column).
   * @param {import('./types.js').DbRow} repair case
   * @returns {any[]}
   */
  const parseParts = (repair) => jsonOr(repair.parts || '[]', []);
  /**
   * Remember the name of the device at the time of the report (printers/AMS can be renamed later).
   * @param {string} kind printer | ams | other
   * @param {number | null} id device ID
   * @param {unknown} otherName name for another device
   * @returns {string}
   */
  function deviceName(kind, id, otherName) {
    if (kind === 'printer') {
      const printer = db.prepare('SELECT name FROM printers WHERE id = ?').get(id); if (!printer) throw new HttpError(400, 'Drucker nicht gefunden'); return printer.name;
    }
    if (kind === 'ams') { const unit = db.prepare('SELECT name FROM ams_units WHERE id = ?').get(id); if (!unit) throw new HttpError(400, unitMissing()); return unit.name; }
    const name = text(otherName, NAME_MAX);
    if (!name) throw new HttpError(400, 'Welches Gerät?');
    return name;
  }
  /**
   * Printer of a case (for costs): the printer itself or the printer the AMS is attached to.
   * @param {import('./types.js').DbRow} repair case
   * @returns {number | null}
   */
  function printerOf(repair) {
    if (repair.device_kind === 'printer') return repair.device_id;
    if (repair.device_kind === 'ams') {
      const unit = db.prepare('SELECT printer_id FROM ams_units WHERE id = ?').get(repair.device_id); return unit ? unit.printer_id || null : null;
    }
    return null;
  }
  /**
   * Purchase receipt of the device (warranty until …, is there a file?), date and yes/no only, no prices.
   * @param {string} kind printer | ams | other
   * @param {number | null} id device ID
   * @returns {{ warranty_until: string|null, expired: boolean, has_file: boolean } | null}
   */
  const receiptShort = (kind, id) => {
    const receipt = kind === 'other' || !id ? null : receiptOf(kind, id);
    if (!receipt || (!receipt.warranty_until && !receipt.file)) return null;
    return { warranty_until: receipt.warranty_until, expired: receipt.expired, has_file: !!receipt.file };
  };
  /** Case for the browser: warranty as yes/no, parts, purchase receipt, history. @param {import('./types.js').DbRow} repair @param {any} [read] shared by a list */
  const out = (repair, read = { receipt: receiptShort, log: (/** @type {number} */ id) => logOf(db, id) }) => ({
    ...repair, warranty: repair.warranty == null ? null : !!repair.warranty, parts: parseParts(repair),
    receipt: read.receipt(repair.device_kind, repair.device_id), log: read.log(repair.id),
  });
  /**
   * Entry in the history of a case.
   * @param {number} id case ID
   * @param {string | null} status new state (or null)
   * @param {string | null} note note
   * @param {string | null} user user
   */
  const log = (id, status, note, user) => db.prepare('INSERT INTO repair_log (repair_id, ts, status, note, user) VALUES (?, ?, ?, ?, ?)')
    .run(id, nowIso(), status || null, note || null, user || null);

  /** All cases (open first), states and devices. @returns {object} */
  function list() {
    const rows = db.prepare('SELECT * FROM repairs ORDER BY CASE WHEN status = \'ok\' THEN 1 ELSE 0 END, COALESCE(closed_at, opened_at) DESC, id DESC '
      + `LIMIT ${LIST_LIMIT}`).all();
    const read = listReads(db, receiptShort);
    return { states: REPAIR_STATES, items: rows.map((r) => out(r, read)), devices: devices() };
  }
  /** Selectable devices: printers and AMS with short purchase receipt info. @returns {object[]} */
  function devices() {
    return [
      ...withoutEmpty(db, db.prepare("SELECT 'printer' AS kind, id, name FROM printers ORDER BY id").all()).map((p) => ({ ...p, receipt: receiptShort('printer', p.id) })),
      ...db.prepare('SELECT id, name FROM ams_units ORDER BY sort, sortkey(name)').all().map((u) => ({ kind: 'ams', id: u.id, name: u.name, receipt: receiptShort('ams', u.id) })),
    ];
  }
  /**
   * Open case of a device, for `defekt` hints in other places (printer list, tablet, queue).
   * @param {string} kind printer | ams
   * @param {number} id device ID
   * @returns {import('./types.js').DbRow | null}
   */
  function openFor(kind, id) {
    return db.prepare("SELECT id, title, status FROM repairs WHERE device_kind = ? AND device_id = ? AND status <> 'ok' ORDER BY id DESC LIMIT 1").get(kind, id) || null;
  }
  /** IDs of the printers with an open case. @returns {Set<number>} */
  function defectPrinters() { return new Set(db.prepare("SELECT DISTINCT device_id FROM repairs WHERE device_kind = 'printer' AND status <> 'ok'").all().map((r) => r.device_id)); }

  /** Warranty entry from the input: yes = 1, no = 0, otherwise null (still unclear). @param {unknown} v @returns {0 | 1 | null} */
  const warrantyOf = (v) => (v === true || v === 'yes' || v === OLD_ANSWERS.yes ? 1 : v === false || v === 'no' || v === OLD_ANSWERS.no ? 0 : null);
  /**
   * Without an entry: suggest warranty according to the purchase receipt (still running = yes, expired = no, no purchase date = unclear).
   * @param {string} kind printer | ams | other
   * @param {number | null} id device ID
   * @returns {0 | 1 | null}
   */
  function suggestedWarranty(kind, id) {
    const receipt = receiptShort(kind, id);
    return receipt && receipt.warranty_until ? (receipt.expired ? 0 : 1) : null;
  }
  /**
   * Create a new case (state `defekt`).
   * @param {import('./types.js').JsonBody} body { device_kind, device_id, other_name, title, description, warranty }
   * @param {string | null} user user
   * @returns {object} operation
   */
  function create(body, user) {
    const kind = ['printer', 'ams', 'other'].includes(body.device_kind) ? body.device_kind : null;
    if (!kind) throw new HttpError(400, 'Welches Gerät?');
    const id = kind === 'other' ? null : Number(body.device_id);
    const name = deviceName(kind, id, body.other_name);
    const title = text(body.title, TITLE_MAX);
    if (!title) throw new HttpError(400, 'Beschreibe, was kaputt ist');
    const warranty = body.warranty === undefined ? suggestedWarranty(kind, id) : warrantyOf(body.warranty);
    const ticket = ticketFields(body, HttpError);
    return transaction(() => {
      const repairId = Number(db.prepare(`INSERT INTO repairs (device_kind, device_id, device_name, title, description, status, warranty, opened_at, created_by,
        ticket_no, ticket_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(kind, id, name, title, text(body.description, DESCRIPTION_MAX) || null, 'defective', warranty,
        today(), user || null, ticket.ticket_no ?? null, ticket.ticket_url ?? null).lastInsertRowid);
      log(repairId, 'defective', title, user);
      return out(db.prepare('SELECT * FROM repairs WHERE id = ?').get(repairId));
    });
  }

  /** Description of the expense for a case. @param {import('./types.js').DbRow} repair @returns {string} */
  const expenseDescription = (repair) => cutText(`Reparatur: ${repair.device_name}, ${repair.title}`, EXPENSE_DESCRIPTION_MAX);
  /**
   * Book costs without warranty on completion as an expense on the printer (or carry over costs adjusted later).
   * @param {import('./types.js').DbRow} repair case with new state
   */
  function syncExpense(repair) {
    const want = repair.status === 'ok' && !repair.warranty && Number(repair.cost) > 0;
    const cost = round2(Number(repair.cost));
    if (repair.expense_id) {
      const expense = db.prepare('SELECT id FROM expenses WHERE id = ?').get(repair.expense_id);
      if (expense && want) {
        db.prepare('UPDATE expenses SET price = ?, description = ?, printer_id = ? WHERE id = ?').run(cost, expenseDescription(repair), printerOf(repair), expense.id);
        return;
      }
      if (expense && !want) db.prepare('DELETE FROM expenses WHERE id = ?').run(expense.id);
      db.prepare('UPDATE repairs SET expense_id = NULL WHERE id = ?').run(repair.id);
      if (!want) return;
    }
    if (!want) return;
    const expenseId = Number(db.prepare('INSERT INTO expenses (date, category, description, price, notes, printer_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(repair.closed_at || today(), 'Reparatur', expenseDescription(repair), cost, `Vorgang #${repair.id}`, printerOf(repair)).lastInsertRowid);
    db.prepare('UPDATE repairs SET expense_id = ? WHERE id = ?').run(expenseId, repair.id);
  }

  /**
   * Change a case (state, texts, warranty, costs) and carry over the cost expense.
   * @param {number} id case ID
   * @param {import('./types.js').JsonBody} body { status, title, description, warranty, cost, note }
   * @param {string | null} user user
   * @returns {object} operation
   */
  function update(id, body, user) {
    return transaction(() => {
      const repair = mustExist(db.prepare('SELECT * FROM repairs WHERE id = ?').get(id), 'Vorgang nicht gefunden');
      const next = { ...repair };
      if (body.status != null) { if (!STATE_OK.has(body.status)) throw new HttpError(400, 'Unbekannter Stand'); next.status = body.status; }
      if (body.title != null) next.title = text(body.title, TITLE_MAX) || repair.title;
      if (body.description != null) next.description = text(body.description, DESCRIPTION_MAX) || null;
      if (body.warranty !== undefined) next.warranty = warrantyOf(body.warranty);
      if (body.cost !== undefined) next.cost = costFromInput(body.cost, repair.cost);
      next.closed_at = next.status === 'ok' ? (repair.closed_at || today()) : null;
      Object.assign(next, ticketFields(body, HttpError));
      db.prepare('UPDATE repairs SET status = ?, title = ?, description = ?, warranty = ?, cost = ?, closed_at = ?, ticket_no = ?, ticket_url = ? WHERE id = ?')
        .run(next.status, next.title, next.description, next.warranty, next.cost, next.closed_at, next.ticket_no ?? null, next.ticket_url ?? null, id);
      const note = text(body.note, NOTE_MAX);
      if (next.status !== repair.status || note) log(id, next.status !== repair.status ? next.status : null, note || null, user);
      syncExpense({ ...next, id });
      return out(db.prepare('SELECT * FROM repairs WHERE id = ?').get(id));
    });
  }

  /**
   * Spare part: note it in the case and add it as an item to the inbound list (category spare parts, with printer, 0 € under warranty).
   * @param {number} id case ID
   * @param {import('./types.js').JsonBody} body { description, qty, price, shop }
   * @param {string | null} user user
   * @returns {object} operation
   */
  function addPart(id, body, user) {
    return transaction(() => {
      const repair = mustExist(db.prepare('SELECT * FROM repairs WHERE id = ?').get(id), 'Vorgang nicht gefunden'); assertSeen(HttpError, body, repair, parseParts(repair));
      const description = text(body.description, TITLE_MAX);
      if (!description) throw new HttpError(400, 'Welches Ersatzteil?');
      const qty = strictNumber(body.qty, 'Anzahl', { min: 1, max: MAX_PART_QTY, whole: true }) ?? 1;
      const price = repair.warranty ? 0 : round2(strictNumber(body.price, 'Preis', { min: 0 }) || 0);
      const shop = text(body.shop, NAME_MAX);
      const item = { kind: 'expense', description, category: 'Ersatzteile', qty, price: String(price).replace('.', ','), price_mode: 'unit',
        notes: `Reparatur #${id}: ${repair.device_name}${repair.warranty ? ' (Garantie)' : ''}`, printer_id: printerOf(repair) };
      const draft = { date: today(), shop, shipping: '', distribute_shipping: false, notes: '', order_no: '', items: [item] };
      const incomingId = Number(db.prepare('INSERT INTO incoming (date, shop, order_no, total, draft, note, expected) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(today(), shop || null, null, round2(price * qty), JSON.stringify(draft), `Ersatzteil für Reparatur #${id}`, null).lastInsertRowid);
      const parts = parseParts(repair); parts.push({ description, qty, price, shop, incoming_id: incomingId, at: today() });
      db.prepare('UPDATE repairs SET parts = ?, status = ? WHERE id = ?').run(JSON.stringify(parts), repair.status === 'ok' ? 'ok' : 'waiting_part', id);
      const priceText = price ? ` (${formatEuro(price)})` : '';
      log(id, repair.status === 'ok' ? null : 'waiting_part', `Ersatzteil: ${qty > 1 ? `${qty} × ` : ''}${description}${priceText}, unterwegs`, user);
      return out(db.prepare('SELECT * FROM repairs WHERE id = ?').get(id));
    });
  }

  /**
   * Delete a case with its history, only as long as no costs are booked.
   * @param {number} id case ID
   * @returns {{ ok: true }}
   */
  function remove(id) {
    const repair = mustExist(db.prepare('SELECT * FROM repairs WHERE id = ?').get(id), 'Vorgang nicht gefunden');
    if (repair.expense_id) throw new HttpError(409, 'Zu diesem Vorgang sind Kosten gebucht. Erst die Kosten auf 0 setzen');
    transaction(() => { db.prepare('DELETE FROM repair_log WHERE repair_id = ?').run(id); db.prepare('DELETE FROM repairs WHERE id = ?').run(id); });
    return { ok: true };
  }

  /**
   * API /api/repairs/… (see the list at the top of the file).
   * @param {import('./types.js').AppRequest} req request
   * @param {import('./types.js').AppResponse} res response
   * @param {string[]} parts path parts after /api/
   * @returns {Promise<boolean>} true = answered
   */
  async function handle(req, res, parts) {
    const [resource, idPart, action] = parts;
    if (resource !== 'repairs') return false;
    if (!featOn('repairs')) throw new HttpError(404, 'Reparaturen sind unter Einstellungen › Funktionen ausgeschaltet');
    const m = req.method, user = req.me ? req.me.name : null, id = Number(idPart);
    if (m === 'GET' && !idPart) return send(res, 200, list()), true;
    if (m === 'POST' && !idPart) return send(res, 201, create(await readBody(req), user)), true;
    if (id && m === 'PUT' && !action) return send(res, 200, update(id, await readBody(req), user)), true;
    if (id && m === 'POST' && action === 'part') return send(res, 201, addPart(id, await readBody(req), user)), true;
    if (id && m === 'DELETE' && !action) {
      if (!req.me || req.me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
      return send(res, 200, remove(id)), true;
    }
    return false;
  }
  return { handle, openFor, defectPrinters };
}
