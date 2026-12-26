// Sent reminders with filters for the reminders page (lib/billing/dunning.js, function dunning):
//   GET invoices/reminders?level=1|2|3&status=open|paid|done&year=YYYY&q=… (old: 'stufe', 'jahr' and the old state words)
// The state of a reminder follows from its invoice: open (something is still to be paid), paid, settled (cancelled,
// offset by a credit note or refund still pending – in any case nothing left to claim).
import { queryMatcher } from '../http/routes-helper.js';
import { apiValueIn } from './api-values.js';
import { cutText } from '../../shared/cut-text.js';

/** Invoice states in which the reminder is still open */
const OPEN_STATES = ['open', 'partly_paid', 'overdue'];
/** Longest search term */
const MAX_SEARCH_CHARS = 80;

/**
 * State of a reminder, derived from the state of its invoice.
 * @param {string} invoiceState Invoice status (lib/billing/invoice-payments.js)
 * @returns {'open'|'paid'|'done'}
 */
export function dunningState(invoiceState) {
  if (OPEN_STATES.includes(invoiceState)) return 'open';
  return invoiceState === 'paid' ? 'paid' : 'done';
}

/**
 * Filter of the reminder list: level, state, year (of the reminder date) and search (invoice number also in parts, customer,
 * customer number). Empty values do not filter.
 * @param {{ level?: any, status?: any, year?: any, q?: any }} query
 * @returns {(row: { level: number, status: string, date: string, no: string, customer?: string, customer_no?: string }) => boolean}
 */
export function dunningFilter({ level: levelText = '', status: statusText = '', year: yearText = '', q = '' } = {}) {
  const level = Number(levelText) || 0;
  const status = apiValueIn(statusText);
  const year = /^\d{4}$/.test(String(yearText || '')) ? `${yearText}-` : '';
  const match = queryMatcher(cutText(String(q || ''), MAX_SEARCH_CHARS));
  return (row) => (!level || row.level === level) && (!status || row.status === status) && (!year || String(row.date).startsWith(year))
    && match(row.no, row.customer, row.customer_no);
}

/**
 * List of sent reminders.
 * @param {object} ctx
 * @param {import('../core/types.js').Db} ctx.db
 * @param {Record<string, any>} ctx.invoiceMod from createInvoice() (status, loadMaps, receiptInfo)
 * @param {(level: number) => string} ctx.levelTitle Name of the reminder level
 * @param {(dunning: any) => number} ctx.totalDue What the reminder claims (open amount and all fees)
 * @returns {{ list: (query: Record<string, any>) => Record<string, any>[] }}
 */
export function createDunningList({ db, invoiceMod, levelTitle, totalDue }) {
  /**
   * Invoice with state and customer, read only once per invoice.
   * @param {Map<number, Record<string, any>>} cache
   * @param {number} invoiceId
   * @param {any} maps Numbers of all documents (invoiceMod.loadMaps)
   * @returns {Record<string, any>}
   */
  function invoiceFor(cache, invoiceId, maps) {
    if (cache.has(invoiceId)) return cache.get(invoiceId);
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
    const info = invoiceMod.receiptInfo(invoiceId);
    const entry = { no: inv.no, customer: info.to.name || '', customer_no: info.to.customer_no || '', state: invoiceMod.status(inv, maps) };
    cache.set(invoiceId, entry);
    return entry;
  }
  /**
   * All reminders, newest first, filtered.
   * @param {Record<string, any>} query level, status, year, q
   * @returns {Record<string, any>[]}
   */
  function list(query) {
    const maps = invoiceMod.loadMaps(), cache = new Map(), fits = dunningFilter(query);
    // only reminders of invoices that still exist (JOIN) – invoices are never deleted, but better safe than sorry
    const rows = db.prepare('SELECT d.* FROM dunnings d JOIN invoices i ON i.id = d.invoice_id ORDER BY d.date DESC, d.id DESC').all();
    return rows.map((d) => {
      const r = invoiceFor(cache, d.invoice_id, maps);
      return { id: d.id, invoice_id: d.invoice_id, no: r.no, level: d.level, title: levelTitle(d.level), date: d.date, pay_until: d.pay_until, fee: d.fee,
        open_amount: d.open_amount, total_due: totalDue(d), customer: r.customer, customer_no: r.customer_no,
        open: r.state.open, invoice_label: r.state.label, status: dunningState(r.state.status) };
    }).filter(fits);
  }
  return { list };
}
