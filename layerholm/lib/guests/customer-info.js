// Disclosure under Art. 15 GDPR – the parts not in the customer table: payments, reminders, the recipient frozen on every document
// and the mails sent to the customer (from the log). Audit run 8, K8-04: these were missing before.
// Also the work for their projects (prints, queue, quote photos) and every other place that still names them (trash, log, waiting messages).

/** at most this many "E-Mail" log lines go into the disclosure */
const MAILS_MAX = 500;

import { docTypeGerman } from '../billing/invoice-basics.js';
import { customerPattern, trashEntriesOf } from '../billing/customer-traces.js';
import { parsePieces } from '../printing/piece-texts.js';

/** Read document data (JSON); broken or old documents without data yield {}. @param {string|null} text @returns {Record<string, any>} */
function receiptData(text) {
  try { return JSON.parse(String(text || '{}')) || {}; } catch { return {}; }
}

/**
 * Recipient as shown on the document (frozen at creation) – filled-in fields only.
 * @param {Record<string, any>} data document data
 * @returns {Record<string, any>|null}
 */
function receiptRecipient(data) {
  const to = data && typeof data.to === 'object' && data.to ? data.to : null;
  if (!to) return null;
  const filled = Object.entries(to).filter(([k, v]) => k !== 'customer_id' && v != null && v !== '' && typeof v !== 'object');
  return filled.length ? Object.fromEntries(filled) : null;
}

/**
 * Documents of the customer with header data and frozen recipient.
 * @param {import('../core/types.js').Db} db
 * @param {number} id customer
 * @returns {Array<Record<string, any>>}
 */
export function infoReceipts(db, id) {
  const rows = db.prepare('SELECT no, type, date, total, due_date, data FROM invoices WHERE customer_id = ? AND is_test IS NOT 1 ORDER BY date, id').all(id);
  return rows.map((r) => ({ number: r.no, kind: docTypeGerman(r.type), date: r.date, amount: r.total, due: r.due_date || null,
    recipient: receiptRecipient(receiptData(r.data)) }));
}

/**
 * Payments for the customer's documents.
 * @param {import('../core/types.js').Db} db
 * @param {number} id customer
 * @returns {Array<Record<string, any>>}
 */
export function infoPayments(db, id) {
  return db.prepare(`SELECT i.no AS receipt, p.date AS date, p.amount AS amount, p.method AS kind, p.note AS note FROM payments p
    JOIN invoices i ON i.id = p.invoice_id WHERE i.customer_id = ? AND i.is_test IS NOT 1 ORDER BY p.date, p.id`).all(id)
    .map((z) => ({ receipt: z.receipt, date: z.date, amount: z.amount, kind: z.kind || null, note: z.note || null }));
}

/**
 * Reminders for the customer's documents (without the table, if reminders were never enabled).
 * @param {import('../core/types.js').Db} db
 * @param {number} id customer
 * @returns {Array<Record<string, any>>}
 */
export function infoDunnings(db, id) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'dunnings'").get()) return [];
  return db.prepare(`SELECT i.no AS receipt, d.level, d.date, d.pay_until, d.fee,
    d.open_amount, d.text FROM dunnings d JOIN invoices i ON i.id = d.invoice_id WHERE i.customer_id = ? AND i.is_test IS NOT 1 ORDER BY d.date, d.id`).all(id)
    .map((m) => ({ ...m, text: m.text || null }));
}

/**
 * Mails sent to the customer's addresses (customer card and document recipient), from the log (area "E-Mail").
 * The log is trimmed after a while – older mails are then no longer in it.
 * @param {import('../core/types.js').Db} db
 * @param {string[]} addresses mail addresses
 * @returns {Array<{ time: string, text: string, sender: string|null }>}
 */
export function infoMails(db, addresses) {
  const small = [...new Set(addresses.map((a) => String(a || '').trim().toLowerCase()).filter((a) => a.includes('@')))];
  if (!small.length) return [];
  const condition = small.map(() => 'instr(lower(text), ?) > 0').join(' OR ');
  return db.prepare(`SELECT ts AS time, text, user AS sender FROM app_log WHERE area = 'E-Mail' AND (${condition}) ORDER BY ts LIMIT ${MAILS_MAX}`)
    .all(...small).map((m) => ({ time: m.time, text: m.text, sender: m.sender || null }));
}

/**
 * All mail addresses of the customer: customer card and frozen on documents.
 * @param {Record<string, any>} customer
 * @param {Array<Record<string, any>>} receipts from infoReceipts
 * @returns {string[]}
 */
export function customersAddresses(customer, receipts) {
  return [customer.email, ...receipts.map((b) => b.recipient && b.recipient.email)].filter(Boolean).map(String);
}

/**
 * Rows of a table for the projects; without the table none.
 * @param {import('../core/types.js').Db} db
 * @param {string} table fixed name
 * @param {number[]} ids projects
 * @returns {Array<Record<string, any>>}
 */
function projectRows(db, table, ids) {
  if (!ids.length || !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)) return [];
  return db.prepare(`SELECT * FROM ${table} WHERE project_id IN (${ids.map(() => '?').join(', ')}) ORDER BY id`).all(...ids);
}
/** Only the filled columns of a row (optional columns may not exist). @param {Record<string, any>} row @param {string[]} keys @returns {Record<string, any>} */
const filled = (row, keys) => Object.fromEntries(keys.filter((k) => row[k] != null && row[k] !== '').map((k) => [k, row[k]]));

/** Filled columns of a row under visible names (column → name). @param {Record<string, any>} row @param {Record<string, string>} names @returns {Record<string, any>} */
export const visibleFields = (row, names) => Object.fromEntries(Object.entries(names)
  .filter(([k]) => row[k] != null && row[k] !== '').map(([k, shown]) => [shown, row[k]]));
/** Visible names of the two lists about project texts */
const PROJECT_LISTS = { paid: 'Unkostenbeiträge', booked: 'Buchungsnotizen' };

/**
 * Cost contributions to the projects and the notes on bookings of finished parts for them.
 * @param {import('../core/types.js').Db} db
 * @param {number[]} ids projects
 * @returns {Record<string, object[]>}
 */
export function infoProjectTexts(db, ids) {
  const paid = projectRows(db, 'overhead_contributions', ids).map((r) => visibleFields(r, { date: 'Datum', amount: 'Betrag', person: 'Name', note: 'Notiz' }));
  const booked = projectRows(db, 'product_moves', ids).filter((r) => r.note).map((r) => visibleFields(r, { date: 'Datum', qty: 'Menge', note: 'Notiz' }));
  return { [PROJECT_LISTS.paid]: paid, [PROJECT_LISTS.booked]: booked };
}

/**
 * Orders read in from a shop file that became one of the projects. The id alone is not enough: a restored backup may use it again.
 * @param {import('../core/types.js').Db} db
 * @param {number[]} ids projects
 * @returns {object[]}
 */
function infoShopOrders(db, ids) {
  /** Is it still the project that was made from this order? A deleted one counts. @param {Record<string, any>} r */
  const same = (r) => [undefined, r.project_at].includes(db.prepare('SELECT created_at FROM projects WHERE id = ?').get(r.project_id)?.created_at);
  return projectRows(db, 'shop_orders', ids).filter(same)
    .map((r) => filled(r, ['project_id', 'channel', 'order_no', 'order_date', 'order_total']));
}
/**
 * Prints, queue entries, quote photos, cost contributions, booking notes, work steps and shop orders of the customer's projects, without internal calculation.
 * @param {import('../core/types.js').Db} db
 * @param {number[]} ids projects, deleted ones too
 * @returns {Record<string, any>} shipping: of the job slips
 */
export function infoWork(db, ids) {
  const prints = projectRows(db, 'prints', ids)
    .map((r) => filled(r, ['name', 'date', 'grams', 'duration_s', 'person', 'notes', 'file_name', 'photo', 'timelapse']));
  const queue = projectRows(db, 'planned_prints', ids).map((r) => filled({ ...r, piece_texts: parsePieces(r.piece_texts).map((p) => p.t).join(', ') },
    ['name', 'created_at', 'qty', 'done', 'file', 'hints', 'piece_texts']));
  const photos = projectRows(db, 'quote_photos', ids).map((r) => filled(r, ['caption', 'created_at', 'bytes']));
  const shipping = projectRows(db, 'project_slips', ids).map((r) => filled(r, ['project_id', 'carrier', 'tracking_no', 'shipped_on'])).filter((r) => Object.keys(r).length > 1);
  const offers = projectRows(db, 'project_offers', ids)
    .map((r) => filled(r, ['project_id', 'version', 'released_at', 'total', 'state', 'answered_at', 'answer_name', 'answer_message']));
  /** Names of the steps only: minutes and rates are internal. @param {string} table */
  const steps = (table) => projectRows(db, table, ids).map((r) => filled(r, ['project_id', 'name']));
  return { prints, queue, quote_photos: { count: photos.length, photos }, shipping, offers, ...infoProjectTexts(db, ids),
    work_steps: [...steps('project_work_steps'), ...steps('slip_steps')], shop_orders: infoShopOrders(db, ids) };
}

/**
 * Entries in the trash, the log and the waiting messages that belong to the customer.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} customer
 * @param {number[]} ids projects, deleted ones too
 * @returns {{ trash: object[], log: object[] }}
 */
export function infoTraces(db, customer, ids) {
  const trash = trashEntriesOf(db, new Set(ids)).map((z) => ({ deleted_at: z.created_at, kind: z.kind, label: z.label || null }));
  const pattern = customerPattern(db, customer);
  const log = [];
  for (const [table, column] of [['app_log', 'text'], ['notify_queue', 'msg']]) {
    if (!pattern || !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)) continue;
    const rows = db.prepare(`SELECT ts AS time, ${column} AS text FROM ${table} ORDER BY ts`).all();
    log.push(...rows.filter((r) => String(r.text ?? '').search(pattern) >= 0).map((r) => ({ time: r.time, text: r.text })));
  }
  return { trash, log };
}
