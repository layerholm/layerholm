// A shop export file → orders. Pure: no database. Buyer data stays in `buyer` and never leaves the server unasked.
import { decodeText, parseCsv, parseXlsx, plainText } from './importer.js';
import { round2 } from './util.js';
import { cutText } from '../../shared/cut-text.js';
import { SHOP_FORMATS } from './shop-formats.js';
import { fixedChoices } from './shop-wishes.js';
import { readAmount, decimalEvidence, readDay, slashOrder, currenciesOf } from './shop-values.js';

/** Longest cell the reader keeps: nothing an order needs is longer. */
const CELL_MAX = 500;
/** The header row stands within the first lines; some reports start with a blank line or a summary. */
const HEADER_WITHIN = 10;
export const SHOP_MAX_ROWS = 5000;
const MAX_QTY = 100000;
/** first two bytes of a ZIP archive ("PK"): an Excel file */
const ZIP_FIRST = 0x50, ZIP_SECOND = 0x4b;
/** Longest order number and country, longest detail of a buyer */
const NAME_MAX = 100, BUYER_MAX = 200;
/** Columns that hold money. */
const MONEY = ['unit', 'total', 'shipping', 'discount', 'lineDiscount', 'shipDiscount', 'tax', 'refunded', 'adjusted'];

/** @typedef {(field: string) => string} Cell value of one row by field name, "" if the file has no such column */
/**
 * @typedef {object} ShopOrder
 * @property {string} no
 * @property {string} date YYYY-MM-DD or ""
 * @property {Array<{ title: string, variant: string, full: string, hidden: boolean, sku: string, key: string, qty: number, price: number|null }>} items
 *   variant: fixed choices only; full: the whole cell, personal data
 * @property {string} note message of the buyer, personal data
 * @property {boolean} wish the buyer typed something
 * @property {number} count pieces
 * @property {number|null} total what the buyer paid
 * @property {number|null} revenue what belongs to the seller (without tax the shop kept)
 * @property {number|null} shipping
 * @property {number|null} discount
 * @property {number|null} tax tax the shop kept
 * @property {string} country
 * @property {string} paidDate
 * @property {boolean} paid
 * @property {boolean} shipped
 * @property {string[]} flags cancelled, refunded, unpaid, broken
 * @property {string[]} warnings
 * @property {boolean} unclear an amount could not be told apart ("1.234")
 * @property {Record<string, string>} buyer
 */

/** Column name in comparable form. @param {unknown} h @returns {string} */
export const headerKey = (h) => String(h ?? '').replace(/^﻿/, '').trim().toLowerCase().replace(/\s+/g, ' ');

/** The separator with the most columns in one of the first lines. @param {string} text @returns {string} */
function separatorOf(text) {
  const lines = text.split(/\r?\n/, HEADER_WITHIN);
  /** Columns the line with the most of this sign would have. */
  const most = (/** @type {string} */ c) => Math.max(...lines.map((l) => l.split(c).length));
  return [',', ';', '\t'].sort((a, b) => most(b) - most(a))[0];
}

/**
 * The raw cells of an uploaded file (no number formats are changed).
 * @param {Buffer} buf
 * @param {string} name
 * @returns {string[][]}
 * @throws {Error} for a file that is no table or is cut off
 */
export function shopTable(buf, name) {
  if (/\.xlsx$/i.test(name) || (buf[0] === ZIP_FIRST && buf[1] === ZIP_SECOND)) return parseXlsx(buf);
  if (/\.xls$/i.test(name)) throw new Error('Alte Excel-Datei (.xls). Lade die CSV-Datei aus dem Shop unverändert hoch.');
  const text = decodeText(buf).replace(/^﻿/, '');
  if (text.includes('\u0000') || /^\s*(%PDF|<!doctype|<html|[[{])/i.test(text)) throw new Error('Das ist keine CSV-Datei mit Bestellungen.');
  if ((text.split('"').length - 1) % 2) throw new Error('Die Datei ist abgeschnitten oder beschädigt (ein Anführungszeichen fehlt). Lade sie neu herunter.');
  return parseCsv(text, separatorOf(text));
}

/** The known format whose columns a row has. @param {string[]} row @returns {typeof SHOP_FORMATS[number]|undefined} */
const formatOfRow = (row) => {
  const keys = new Set(row.map(headerKey));
  return SHOP_FORMATS.find((f) => f.need.every((n) => keys.has(n)));
};

/**
 * Find the header row and the format.
 * @param {string[][]} rows
 * @returns {{ at: number, format: typeof SHOP_FORMATS[number]|null }}
 */
export function findHeader(rows) {
  const first = rows.slice(0, HEADER_WITHIN);
  const at = first.findIndex((r) => formatOfRow(r));
  if (at >= 0) return { at, format: formatOfRow(rows[at]) || null };
  const widest = Math.max(0, ...first.map((r) => r.filter(Boolean).length));
  return { at: Math.max(0, first.findIndex((r) => r.filter(Boolean).length === widest)), format: null };
}

/** Column indexes of a known format. @param {string[]} header @param {Record<string, string[]>} cols @returns {Record<string, number[]>} */
function columnsOf(header, cols) {
  const keys = header.map(headerKey);
  return Object.fromEntries(Object.entries(cols).map(([field, names]) => [field, names.map((n) => keys.indexOf(n)).filter((i) => i >= 0)]));
}

/**
 * Rows after the header as cell getters.
 * @param {string[][]} rows
 * @param {number} at header row
 * @param {Record<string, number[]>} columns
 * @returns {Cell[]}
 */
function cellsOf(rows, at, columns) {
  const width = rows[at].length;
  return rows.slice(at + 1).map((row, i, all) => {
    const cut = i === all.length - 1 && row.length < width;
    return (field) => {
      if (field === 'broken') return cut ? '1' : '';
      /** First column of the field that says something. */
      const value = (columns[field] || []).map((c) => plainText(row[c]).replace(/[\u0000-\u001f]+/g, ' ')).find(Boolean) || '';
      return cutText(value, CELL_MAX);
    };
  });
}

/** Rows of the same order number, in file order. @param {Cell[]} cells @returns {Map<string, Cell[]>} */
function byOrder(cells) {
  const out = new Map();
  for (const cell of cells) {
    const no = cell('no');
    if (!no) continue;
    if (!out.has(no)) out.set(no, []);
    out.get(no).push(cell);
  }
  return out;
}

/** Reading the amounts of one order; remembers whether one was unclear or unreadable. */
function money(/** @type {string} */ decimal) {
  const state = { unclear: false, unreadable: false };
  /** Amount of a cell, null if empty or not usable. @param {Cell} cell @param {string} field @returns {number|null} */
  const read = (cell, field) => {
    const n = readAmount(cell(field), decimal);
    if (n === undefined) state.unclear = true;
    if (Number.isNaN(n)) state.unreadable = true;
    return n === undefined || Number.isNaN(n) ? null : n;
  };
  return { state, read };
}

/** Sum of the numbers, null if there is none. @param {Array<number|null>} list @returns {number|null} */
const sum = (list) => {
  const n = list.filter((x) => x !== null);
  return n.length ? round2(n.reduce((a, b) => a + /** @type {number} */ (b), 0)) : null;
};

/** The article lines of an order. @param {Cell[]} rows @param {ReturnType<typeof money>} m @param {string[]} warnings @returns {ShopOrder['items']} */
function itemsOf(rows, m, warnings) {
  return rows.filter((r) => r('item')).map((r) => {
    const raw = r('qty'), qty = raw ? Number(raw) : 1;
    const good = Number.isInteger(qty) && qty >= 0 && qty <= MAX_QTY;
    // the cell is not quoted: in a wrongly assigned file it could hold text of the buyer
    if (!good) warnings.push('Eine Menge ist unlesbar, ich rechne mit 1.');
    const full = r('variant'), { fixed, hidden } = fixedChoices(full);
    const key = cutText(r('sku') || [r('itemKey') || r('item'), fixed].filter(Boolean).join(' | '), CELL_MAX);
    return { title: r('item'), variant: fixed, full, hidden, sku: r('sku'), key, qty: good ? qty : 1, price: m.read(r, 'unit') };
  });
}

/**
 * One amount for the whole order: eBay writes it into a summary row (without article), Shopify into the first row, Etsy repeats it.
 * @param {Cell[]} rows
 * @param {ReturnType<typeof money>} m
 * @param {string} field
 * @param {string} format format id
 * @returns {number|null}
 */
function orderAmount(rows, m, field, format) {
  const summary = rows.find((r) => !r('item') && r(field));
  if (summary) return m.read(summary, field);
  const all = rows.map((r) => m.read(r, field));
  if (format.startsWith('ebay')) return sum(all);
  return all.find((x) => x !== null) ?? null;
}

/** Cancelled, refunded, unpaid. @param {Cell[]} rows @param {(f: string) => string} first @param {string} format @param {number|null} total @returns {string[]} */
function flagsOf(rows, first, format, total) {
  const status = `${first('status')}`.toLowerCase(), flags = [];
  const adjusted = readAmount(first('adjusted'), '.');
  if (first('cancelled') || /cancel|storn|voided|abgebrochen/.test(status) || (format.startsWith('ebay') && total === 0)) flags.push('cancelled');
  if (/refund|erstattet|erstattung/.test(status) || Number(readAmount(first('refunded'), '.')) > 0
    || (adjusted && total !== null && adjusted < total)) flags.push('refunded');
  const needsDate = format.startsWith('ebay') || format === 'etsy-items';
  if (/pending|authorized|partially_paid|expired|unpaid|unbezahlt|^offen/.test(status) || (needsDate && !first('paidDate'))) flags.push('unpaid');
  if (rows.some((r) => r('broken'))) flags.push('broken');
  return flags;
}

/** What belongs to the seller: the total without the tax the shop kept. Etsy items alone: goods minus discounts plus shipping. */
function revenueOf(/** @type {ShopOrder} */ o, /** @type {string} */ format, /** @type {boolean} */ taxInTotal) {
  if (format === 'etsy-orders') return o.total === null ? null : round2(o.total - (o.tax || 0));
  if (format.startsWith('ebay')) return o.total === null ? null : round2(o.total - (taxInTotal ? o.tax || 0 : 0));
  return o.total;
}

/** Total of an order without a total column (Etsy items, other files). @param {Cell[]} rows @param {ShopOrder} o @param {ReturnType<typeof money>} m */
function computedTotal(rows, o, m) {
  const goods = sum(o.items.map((i) => (i.price === null ? null : round2(i.price * i.qty))));
  if (goods === null) return null;
  const off = sum(rows.map((r) => m.read(r, 'shipDiscount')).slice(0, 1));
  return round2(goods - (o.discount || 0) + (o.shipping || 0) - (off || 0));
}

/**
 * Build one order from its rows.
 * @param {string} no
 * @param {Cell[]} rows
 * @param {{ format: string, decimal: string, slashes: 'mdy'|'dmy' }} opts
 * @returns {ShopOrder}
 */
function orderOf(no, rows, { format, decimal, slashes }) {
  const m = money(decimal), warnings = /** @type {string[]} */ ([]);
  /** The first row of the order that has the field. */
  const first = (/** @type {string} */ f) => rows.map((r) => r(f)).find(Boolean) || '';
  const items = itemsOf(rows, m, warnings);
  const discount = format === 'etsy-items' ? sum(rows.map((r) => m.read(r, 'lineDiscount'))) : orderAmount(rows, m, 'discount', format);
  const date = readDay(first('date'), slashes), status = first('fulfilled').toLowerCase();
  const o = /** @type {ShopOrder} */ ({ no: cutText(no, NAME_MAX), date, items, count: items.reduce((n, i) => n + i.qty, 0) || Number(first('count')) || 0,
    total: orderAmount(rows, m, 'total', format), shipping: orderAmount(rows, m, 'shipping', format), discount,
    tax: orderAmount(rows, m, 'tax', format), country: cutText(first('country'), NAME_MAX), paidDate: readDay(first('paidDate'), slashes),
    shipped: !!first('shippedDate') || status === 'fulfilled', warnings,
    note: [first('note'), first('noteExtra')].filter(Boolean).join(' / '),
    buyer: Object.fromEntries(['name', 'street', 'zip', 'city', 'country', 'email', 'phone'].map((f) => [f, cutText(first(f), BUYER_MAX)])) });
  if (o.total === null) o.total = computedTotal(rows, o, m);
  o.revenue = revenueOf(o, format, /^(ja|yes)$/i.test(first('taxIncluded')));
  o.wish = !!o.note || items.some((i) => i.hidden);
  o.flags = flagsOf(rows, first, format, o.total);
  // a file of the person's own says nothing about payment unless its status does
  o.paid = !o.flags.includes('unpaid') && !o.flags.includes('cancelled') && (format !== 'other' || /^(paid|bezahlt)/i.test(first('status')));
  o.unclear = m.state.unclear;
  if (m.state.unreadable) warnings.push('Ein Betrag ist unlesbar.');
  if (!date) warnings.push(first('date') ? 'Datum unlesbar.' : 'Die Datei nennt kein Datum.');
  return o;
}

/** The decimal separator the money cells of a file agree on, "" if they do not. @param {Cell[]} cells @returns {string} */
function fileDecimal(cells) {
  const seen = new Set(cells.flatMap((c) => MONEY.map((f) => decimalEvidence(c(f)))).filter(Boolean));
  return seen.size === 1 ? String([...seen][0]) : '';
}

/** Column indexes chosen by a person ("Andere Datei"). @param {Record<string, unknown>} mapping @returns {Record<string, number[]>} */
const chosenColumns = (mapping) => Object.fromEntries(Object.entries(mapping)
  .filter(([, i]) => Number.isInteger(i)).map(([field, i]) => [field, [Number(i)]]));

/**
 * Read the orders of one table.
 * @param {string[][]} rows
 * @param {{ decimal?: string, mapping?: Record<string, unknown>|null }} [opts] decimal chosen by the person; mapping for "Andere Datei"
 * @returns {{ format: string, channel: string, orders: ShopOrder[], currencies: string[], unclear: boolean, skipped: number }|null} null = assign columns first
 * @throws {Error} empty or too long
 */
export function readOrders(rows, { decimal = '', mapping = null } = {}) {
  const { at, format } = findHeader(rows);
  if (rows.length - at - 1 < 1) throw new Error('Die Datei enthält keine Bestellungen.');
  if (rows.length - at - 1 > SHOP_MAX_ROWS) throw new Error(`Höchstens ${SHOP_MAX_ROWS} Zeilen je Datei. Wähle im Shop einen kürzeren Zeitraum.`);
  if (!format && !mapping) return null;
  const columns = format ? columnsOf(rows[at], format.cols) : chosenColumns(mapping || {});
  const cells = cellsOf(rows, at, columns), groups = byOrder(cells);
  if (!groups.size) throw new Error('Keine Bestellnummer gefunden. Prüfe, ob es die richtige Datei ist.');
  const id = format?.id || 'other', opts = { format: id, decimal: decimal || fileDecimal(cells), slashes: slashOrder(cells.map((c) => c('date'))) };
  // a summary line under the table has neither article nor amount nor date: it is no order
  const orders = [...groups].map(([no, list]) => orderOf(no, list, opts)).filter((o) => o.items.length || o.total !== null || o.date
    || (o.flags.includes('broken') && /\d/.test(o.no)));
  if (!orders.length) throw new Error('Keine Bestellung gefunden. Prüfe, ob es die richtige Datei ist.');
  return { format: id, channel: format?.channel || '', orders, unclear: orders.some((o) => o.unclear),
    currencies: currenciesOf(cells.map((c) => c('currency')), cells.flatMap((c) => MONEY.map((f) => c(f)))),
    skipped: cells.filter((c) => !c('no')).length };
}

/**
 * The two Etsy files together: articles from "Order Items", money and state from "Orders".
 * @param {ShopOrder[]} items
 * @param {ShopOrder[]} orders
 * @returns {ShopOrder[]}
 */
export function mergeEtsy(items, orders) {
  const money = new Map(orders.map((o) => [o.no, o]));
  const merged = items.map((i) => {
    const o = money.get(i.no);
    money.delete(i.no);
    return o ? { ...i, total: o.total, revenue: o.revenue, shipping: o.shipping, discount: o.discount, tax: o.tax, shipped: i.shipped || o.shipped,
      flags: [...new Set([...i.flags, ...o.flags])], paid: i.paid && o.paid, unclear: i.unclear || o.unclear, warnings: [...i.warnings, ...o.warnings] } : i;
  });
  return [...merged, ...money.values()];
}
