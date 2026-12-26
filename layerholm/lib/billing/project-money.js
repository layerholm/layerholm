// The one place that says what a project has brought in and what it still owes. Annual list, monthly report, board, customer card and the
// booking of an earlier payment on a new invoice all ask here.
// Rule: only a valid (not cancelled) invoice takes a project over. Without one the agreed price counts, less the money that still sits on a
// cancelled invoice of the same customer (the invoice book already counts that money). Nothing is owed any more once money came in on a
// cancelled invoice: the deal is being or has been undone, and what is still to pay back shows in the invoice book as a refund.
import { round2 } from '../util/util.js';
import { agreedPrice } from './agreed-price.js';
import { testActive, realProject } from './test-data.js';

/** Which invoices count: all of them, only real ones or only those of the test mode. */
const SCOPES = { all: '', real: ' AND i.is_test IS NOT 1', test: ' AND i.is_test = 1' };

/**
 * Money kept on a cancelled invoice: paid minus refunded, without the dunning fee that stays because the cancellation keeps it.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} invoice row from invoices (id, keep_fees)
 * @param {boolean} dunned whether the table of the reminders exists
 * @returns {number}
 */
function keptOn(db, invoice, dunned) {
  const net = Number(db.prepare(`SELECT COALESCE(SUM(CASE WHEN invoice_id = ? THEN amount ELSE -amount END), 0) AS t FROM payments
    WHERE invoice_id = ? OR invoice_id IN (SELECT id FROM invoices WHERE ref_id = ? AND type <> 'invoice')`).get(invoice.id, invoice.id, invoice.id).t);
  const fees = dunned && invoice.keep_fees ? Number(db.prepare('SELECT COALESCE(SUM(fee), 0) AS t FROM dunnings WHERE invoice_id = ?').get(invoice.id).t) : 0;
  return Math.max(0, round2(net - fees));
}

/**
 * What the invoices say per project.
 * @param {import('../core/types.js').Db} db
 * @param {keyof typeof SCOPES} scope
 * @returns {{ valid: Map<number, Record<string, any>>, cancelled: Map<number, Record<string, any>[]> }} the valid invoice row of a project,
 *   and the cancelled invoices that had money paid on them, each with `kept` (what has not been paid back)
 */
export function projectBook(db, scope) {
  const dunned = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'dunnings'").get();
  const rows = db.prepare(`SELECT i.* FROM invoices i WHERE i.type = 'invoice' AND i.project_id IS NOT NULL${SCOPES[scope]} ORDER BY i.id`).all();
  const valid = new Map(), cancelled = new Map();
  for (const invoice of rows) {
    if (!invoice.cancelled_by) { valid.set(invoice.project_id, invoice); continue; }
    // payments on the invoice itself: a withdrawn one cancels itself out, a refund is booked on the correction and does not
    if (!(Number(db.prepare('SELECT SUM(amount) AS t FROM payments WHERE invoice_id = ?').get(invoice.id).t) > 0)) continue;
    const kept = keptOn(db, invoice, dunned);
    cancelled.set(invoice.project_id, [...(cancelled.get(invoice.project_id) || []), { ...invoice, kept }]);
  }
  return { valid, cancelled };
}

/** Cancelled invoices with money of the project's customer. @param {Record<string, any>} project @param {ReturnType<typeof projectBook>} book */
const paidAndCancelled = (project, book) => (book.cancelled.get(project.id) || []).filter((i) => i.customer_id === project.customer_id);

/**
 * What the project is still about without a valid invoice: the agreed price less the money kept on cancelled invoices of its customer.
 * With a valid invoice the invoice book has it all, so 0.
 * @param {Record<string, any>} project row with id, customer_id and price_agreed
 * @param {ReturnType<typeof projectBook>} book
 * @returns {number}
 */
export function looseAmount(project, book) {
  if (book.valid.has(project.id)) return 0;
  const kept = paidAndCancelled(project, book).reduce((sum, i) => sum + i.kept, 0);
  return Math.max(0, round2((agreedPrice(project) ?? 0) - kept));
}

/**
 * What the customer still owes for a project without a valid invoice and not ticked as paid: the agreed price, but nothing once money came
 * in on a cancelled invoice of this order.
 * @param {Record<string, any>} project row with id, customer_id and price_agreed
 * @param {ReturnType<typeof projectBook>} book
 * @returns {number}
 */
export function openAmount(project, book) {
  return paidAndCancelled(project, book).length ? 0 : looseAmount(project, book);
}

/**
 * Paid orders without a valid invoice whose payment falls into the period, with their income date and amount; in the test mode as they
 * were without the test (no test payment counts as income). Older orders without "paid on": invoice or creation date in local time.
 * @param {import('../core/types.js').Db} db
 * @param {string} period "YYYY" or "YYYY-MM"
 * @returns {Record<string, any>[]} project rows with income_date and amount
 */
export function paidWithoutInvoice(db, period) {
  const book = projectBook(db, 'real');
  const all = db.prepare('SELECT *, date(created_at, local_offset(created_at)) AS created_day FROM projects WHERE price_agreed > 0').all();
  const real = testActive(db) ? all.map((p) => realProject(db, p)) : all;
  return real.filter((p) => Number(p.paid) === 1)
    .map((p) => ({ ...p, income_date: p.paid_at ?? p.invoice_date ?? p.created_day, amount: looseAmount(p, book) }))
    .filter((p) => p.amount > 0 && String(p.income_date).startsWith(period));
}
