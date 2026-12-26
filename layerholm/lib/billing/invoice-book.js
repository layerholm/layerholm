// Outgoing invoice book (lib/billing/invoice.js): list of all documents with status and sums, as CSV, sums per customer and the
// income for the annual list by payment receipt (cash-basis principle, with proportional VAT).
import { legacyNamesOf } from '../library/library-legacy.js';
import { round2, csvCell, germanDay } from '../util/util.js';
import { TYPES, METHODS, euroText, parseJsonOr } from './invoice-basics.js';
import { queryMatcher } from '../http/routes-helper.js';
import { TEST_MARK } from './test-data.js';
import { SAMPLE_MARK, sampleFlag } from '../db/sample-marks.js';
import { invoiceTaxes } from './payment-tax.js';
import { cutText } from '../../shared/cut-text.js';

const OPEN_STATES = ['open', 'partly_paid', 'overdue', 'refund_due'];
const MAX_SEARCH_CHARS = 80; // longest search term in the book
const CSV_BOM ='﻿'; // otherwise Excel does not recognise UTF-8
const CSV_HEADER = ['Nummer', 'Art', 'Datum', 'Kundennr.', 'Kunde', 'Projekt', 'Bezug', 'Betrag €', 'bezahlt €', 'offen €', 'fällig', 'Status'];

/**
 * One row of the CSV; a test document says so next to its kind. Money paid back on a correction document is negative like its amount,
 * so that the columns add up to what the book shows.
 * @param {Record<string, any>} r row of the book
 * @returns {string}
 */
function csvLine(r) {
  /** Amount with a decimal comma. @param {number} value @returns {string} */
  const amount = (value) => euroText(round2(value));
  const mark = r.test ? TEST_MARK : r.sample ? SAMPLE_MARK : '';
  const kind = mark ? `${r.title} (${mark})` : r.title;
  return [r.no, kind, germanDay(r.date), r.customer_no, r.customer, r.project, r.ref_no || '', amount(r.type === 'invoice' ? r.total : -r.total),
    amount(r.type === 'invoice' ? r.paid : -r.paid), amount(r.open), germanDay(r.due_date), r.label].map(csvCell).join(';');
}

/** Has dunning been used at all (the table only exists then)? @param {import('../core/types.js').Db} db @returns {boolean} */
const hasDunnings = (db) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'dunnings'").get();

/** Dunning fees of an invoice. @param {import('../core/types.js').Db} db @param {number} invoiceId @returns {any[]} */
const dunningsOf = (db, invoiceId) => (hasDunnings(db) ? db.prepare('SELECT id, date, created_at, fee FROM dunnings WHERE invoice_id = ? AND fee > 0').all(invoiceId) : []);

/**
 * VAT of the payments and refunds of an invoice and the shifts to the dunning fee (see lib/billing/payment-tax.js).
 * @param {import('../core/types.js').Db} db
 * @param {any} d frozen data of the invoice (total, tax)
 * @param {number} invoiceId
 * @returns {{ taxes: Map<number, number>, shifts: { date: string, tax: number, returned: boolean }[] }}
 */
function taxesOf(db, d, invoiceId) {
  if (!d || !d.total || !d.tax) return { taxes: new Map(), shifts: [] };
  const invoice = /** @type {any} */ (db.prepare('SELECT cancelled_by, keep_fees FROM invoices WHERE id = ?').get(invoiceId)) || {};
  const corrections = db.prepare("SELECT id, date, created_at, data FROM invoices WHERE ref_id = ? AND type IN ('credit_note', 'cancellation')").all(invoiceId)
    .map((/** @type {any} */ k) => {
      const data = parseJsonOr(k.data || 'null', null) || {};
      const voidsFees = k.id === invoice.cancelled_by && !invoice.keep_fees;
      return { id: k.id, date: k.date, created_at: k.created_at, total: data.total, tax: data.tax, voidsFees };
    });
  const payments = /** @type {any[]} */ (db.prepare(`SELECT id, invoice_id, date, amount, reversed_of, created_at FROM payments WHERE invoice_id = ?
    OR invoice_id IN (SELECT id FROM invoices WHERE ref_id = ? AND type IN ('credit_note', 'cancellation'))`).all(invoiceId, invoiceId));
  return invoiceTaxes(d, invoiceId, payments, corrections, dunningsOf(db, invoiceId));
}

/** What happened to the money in a row without money. @param {{ tax: number, returned: boolean }} shift @param {boolean} dunned @returns {string} */
function shiftText(shift, dunned) {
  if (shift.tax < 0) return shift.returned ? 'Zurückgenommene Gebührenzahlung zählte zur Rechnung' : 'Zahlung deckt jetzt die Mahngebühr';
  return dunned ? 'Zahlung der Mahngebühr zählt jetzt zur Rechnung' : 'Überzahlung zählt jetzt zur Rechnung';
}

/**
 * Rows without money: the day on which money already received became the payment of a dunning fee (or the other way round).
 * @param {import('../core/types.js').Db} db
 * @param {string} year
 * @returns {any[][]} date, type, category, text, amount (0), VAT
 */
function shiftRows(db, year) {
  const invoices = db.prepare(`SELECT id, no, data FROM invoices WHERE type = 'invoice' AND is_test IS NOT 1
    AND id IN (SELECT invoice_id FROM payments) ORDER BY id`).all();
  return invoices.flatMap((/** @type {any} */ r) => {
    const d = parseJsonOr(r.data || 'null', null);
    const who = d && d.to && d.to.name ? `, ${d.to.name}` : '';
    const dunned = dunningsOf(db, Number(r.id)).length > 0;
    return taxesOf(db, d, Number(r.id)).shifts.filter((s) => s.date.startsWith(`${year}-`)).map((s) => [s.date, 'Einnahme (Korrektur)',
      dunned ? 'Mahngebühr' : 'Rechnung', `Korrektur: ${shiftText(s, dunned)}, Rechnung ${r.no}${who}`, 0, s.tax]);
  });
}

/**
 * Outgoing invoice book.
 * @param {object} ctx
 * @param {import('../core/types.js').Db} ctx.db
 * @param {(r: any, maps?: any) => Record<string, any>} ctx.status status of a document (lib/billing/invoice-payments.js)
 * @param {() => any} ctx.loadMaps figures of all documents at once
 * @returns {{ ledger: Function, bookCsv: Function, customerSums: Function, yearRows: Function }}
 */
export function createInvoiceBook({ db, status, loadMaps }) {
  /**
   * Row of the book: customer as on the document (frozen); only for old documents without this value the current name from the
   * customer card.
   * @param {any} r row from invoices including customer and reference
   * @param {any} maps
   * @returns {Record<string, any>}
   */
  function bookRow(r, maps) {
    const d = parseJsonOr(r.data || 'null', null);
    const to = (d && d.to) || {};
    return { id: r.id, no: r.no, type: r.type, title: TYPES[r.type].title, date: r.date, total: r.total, project_id: r.project_id, project: d ? d.project : '',
      customer: to.name || r.customer || '', customer_no: to.customer_no || r.customer_no || '', ref_no: r.ref_no || null,
      ...(r.is_test ? { test: true } : {}), ...(d?.sample ? { sample: true } : {}), ...status(r, maps) };
  }
  /** Sums over all rows (unfiltered). @param {Record<string, any>[]} rows @returns {Record<string, number>} */
  function bookSums(rows) {
    const invoices = rows.filter((r) => r.type === 'invoice');
    /** Sum of a column. @param {Record<string, any>[]} list @param {string} field @returns {number} */
    const sumOf = (list, field) => round2(list.reduce((sum, r) => sum + r[field], 0));
    return { invoiced: sumOf(invoices, 'total'), credits: sumOf(rows.filter((r) => r.type !== 'invoice'), 'total'),
      // per row first add, then subtract – another order would give different cent roundings with floating point
      paid: round2(invoices.reduce((sum, r) => sum + r.paid - r.refunded, 0)), open: sumOf(invoices, 'open'),
      // dunning fees inside 'paid': 'invoiced' has none, the page names them so both can be compared
      fees_paid: round2(invoices.reduce((sum, r) => sum + r.fees - r.fees_open, 0)),
      overdue: sumOf(invoices.filter((r) => r.status === 'overdue'), 'open') };
  }
  /**
   * Number of documents per state (for the filter buttons): all, per state – the open count includes all open states, like the filter.
   * @param {Record<string, any>[]} rows
   * @returns {Record<string, number>}
   */
  function statusCounts(rows) {
    /** @type {Record<string, number>} */
    // a tab left open over the update still reads the old key
    const counts = { all: rows.length, ...Object.fromEntries(legacyNamesOf('count-field', 'all').map((old) => [old, rows.length])) };
    for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1;
    counts.open = rows.filter((r) => OPEN_STATES.includes(r.status)).length;
    return counts;
  }
  /**
   * Invoices of other years with money still open: a book that shows one year points at them.
   * @param {unknown} year the year shown; without a year the book has everything
   * @param {{ real: boolean, customer: number }} only as in the book
   * @param {any} maps
   * @returns {{ count: number, open: number, overdue: number }} invoices, their open amount, how many of them are overdue
   */
  function openElsewhere(year, { real, customer }, maps) {
    if (!/^\d{4}$/.test(String(year))) return { count: 0, open: 0, overdue: 0 };
    const rows = db.prepare(`SELECT * FROM invoices WHERE type = 'invoice' AND (date < ? OR date >= ?)${real ? ' AND is_test IS NOT 1' : ''}${
      customer ? ' AND customer_id = ?' : ''}`).all(`${year}-01-01`, `${Number(year) + 1}-01-01`, ...(customer ? [customer] : []));
    const owing = rows.map((r) => status(r, maps)).filter((r) => r.open > 0);
    return { count: owing.length, open: round2(owing.reduce((sum, r) => sum + r.open, 0)), overdue: owing.filter((r) => r.status === 'overdue').length };
  }
  /**
   * Book, filtered by year, customer, search term (document number also in parts, customer, customer number, project, reference) and
   * state. Sums over the year (unfiltered), counts per state over the search hits.
   * @param {{ year?: any, state?: any, customer?: any, q?: any }} [query]
   * @returns {{ list: Record<string, any>[], sums: Record<string, number>, counts: Record<string, number>, methods: string[],
   *   elsewhere: { count: number, open: number, overdue: number } }}
   */
  function ledger(/** @type {{ year?: any, state?: any, customer?: any, q?: any, real?: boolean }} */ { year = '', state = '', customer = 0, q = '', real = false } = {}) {
    const where = real ? ['i.is_test IS NOT 1'] : [], args = [];
    // period instead of substr: uses the index
    if (/^\d{4}$/.test(String(year))) { where.push('i.date >= ? AND i.date < ?'); args.push(`${year}-01-01`, `${Number(year) + 1}-01-01`); }
    if (Number(customer)) { where.push('i.customer_id = ?'); args.push(Number(customer)); }
    const maps = loadMaps();
    const rows = db.prepare(`SELECT i.*, c.name AS customer, c.customer_no, rf.no AS ref_no FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id
      LEFT JOIN invoices rf ON rf.id = i.ref_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY i.date DESC, i.id DESC`).all(...args).map((r) => bookRow(r, maps));
    const match = queryMatcher(cutText(String(q || ''), MAX_SEARCH_CHARS));
    const found = rows.filter((r) => match(r.no, r.customer, r.customer_no, r.project, r.ref_no));
    const filtered = state ? found.filter((r) => (state === 'open' ? OPEN_STATES.includes(r.status) : r.status === state)) : found;
    const elsewhere = openElsewhere(year, { real, customer: Number(customer) }, maps);
    return { list: filtered, sums: bookSums(rows), counts: statusCounts(found), methods: METHODS, elsewhere };
  }
  /**
   * Book as CSV (semicolon, CRLF, BOM) with formula protection; real = no test documents.
   * @param {{ year?: any, state?: any, q?: any, real?: boolean }} query
   * @returns {string}
   */
  function bookCsv(query) {
    const book = ledger(query);
    return CSV_BOM + [CSV_HEADER.join(';'), ...book.list.map(csvLine)].join('\r\n');
  }
  /**
   * Per customer: invoiced, paid, open (for the customer list).
   * @param {number} customerId
   * @param {any} [maps]
   * @param {any} [reads] the database, or the read scope of a list
   * @returns {Record<string, any>}
   */
  function customerSums(customerId, maps = loadMaps(), reads = db) {
    const found = /** @type {any[]} */ (reads.prepare("SELECT * FROM invoices WHERE customer_id = ? AND type = 'invoice'").all(customerId));
    const rows = found.map((r) => status(r, maps));
    return { invoiced: round2(rows.reduce((sum, r) => sum + r.due, 0)),
      // as in the book: per row first add, then subtract (same cent rounding)
      paid: round2(rows.reduce((sum, r) => sum + r.paid - r.refunded, 0)), open: round2(rows.reduce((sum, r) => sum + r.open, 0)),
      overdue: rows.some((r) => r.status === 'overdue'), count: rows.length };
  }

  /** VAT contained in a payment or refund of an invoice. @param {any} d @param {number} invoiceId @param {number} paymentId @returns {number} */
  const paymentTax = (d, invoiceId, paymentId) => taxesOf(db, d, invoiceId).taxes.get(paymentId) || 0;
  /**
   * Row of the annual list for a payment.
   * @param {any} r payment including document
   * @returns {any[]} date, type, category, text, amount, VAT
   */
  function yearRow(r) {
    const d = parseJsonOr(r.data || 'null', null);
    const who = d && d.to && d.to.name ? `, ${d.to.name}` : '';
    /** The row, marked if it comes from sample data. */
    const marked = (cells) => Object.assign(cells, sampleFlag(db, { sample: d?.sample, project_id: r.project_id }));
    if (r.type === 'invoice') {
      const label = `Rechnung ${r.no}${d && d.project ? `, ${d.project}` : ''}${who} (${r.method || ''})`;
      return marked([r.date, 'Einnahme', 'Zahlung', label, r.amount, paymentTax(d, r.invoice_id, r.id)]);
    }
    // the tax of a refund follows from the invoice and all its payments, not from the correction document alone
    const tax = paymentTax(parseJsonOr(r.ref_data || 'null', null), r.ref_id, r.id);
    return marked([r.date, 'Einnahme (Erstattung)', TYPES[r.type].title, `${TYPES[r.type].title} ${r.no} zu ${r.ref_no || '?'}${who}`, -r.amount, -tax]);
  }
  /**
   * Income for the annual list by payment receipt (cash-basis principle): payments for invoices +, refunds −, plus the VAT
   * corrections without money (see shiftRows). Ordered by day.
   * @param {string|number} year
   * @returns {any[][]}
   */
  function yearRows(year) {
    const paid = db.prepare(`SELECT p.id, p.invoice_id, p.date, p.amount, p.method, i.no, i.type, i.data, i.ref_id, i.project_id, r.no AS ref_no, r.data AS ref_data
      FROM payments p JOIN invoices i ON i.id = p.invoice_id LEFT JOIN invoices r ON r.id = i.ref_id WHERE p.date >= ? AND p.date < ? AND i.is_test IS NOT 1 ORDER BY p.date, p.id`)
      .all(`${year}-01-01`, `${Number(year) + 1}-01-01`).map(yearRow);
    return [...paid, ...shiftRows(db, String(year))].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  }

  return { ledger, bookCsv, customerSums, yearRows };
}
