// "Back to incoming" and booking again must not lose anything. A line carries every detail of its row: the fields of the table under their
// own names (the booking reads them like input) and the rest under `keep`, which the booking writes back after the insert.
import { TABLES } from '../db/tables.js';
import { restoreStored, freePieces, takeStored, detachExpenses } from './accessory-moves.js';
import { expensePieces } from './pack-price.js';
import { partStockReturn, partPool } from './small-part-list.js';
import { columnsOf, fitColumn } from '../util/stored-value.js';
import { DEFAULT_SPOOL_G, round2 } from '../util/util.js';
import { asTyped } from './receipt-vat.js';
import { vatConfig } from './vat-price.js';

/** @typedef {import('../core/types.js').DbRow} DbRow record as SQLite returns it */
/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {{ db: Db, germanDecimal: (v: unknown) => string }} LineDeps */

/** Average month length (warranty duration in months) */
const AVERAGE_MONTH_MS = 30.44 * 86400000;

/** Columns the generic fields do not cover */
export const KEPT_COLUMNS = { spools: ['cap_no', 'rfid', 'weigh_g', 'prev_location', 'extra'], hotends: ['missing'], expenses: [] };
/** History of a spool that would go with its row */
const KEPT_LOGS = ['dry_log', 'calib'];
const MAX_LOG_LINES = 5000;
/** An identifier only one piece in stock may have */
const UNIQUE_COLUMNS = { cap_no: "status <> 'empty'", rfid: "status <> 'empty'" };
/** Set anew by the booking */
const FRESH = new Set(['status']);
/** Taken from the receipt unless the row differs from it: line field → column of the receipt */
const FROM_RECEIPT = { purchase_date: 'date', date: 'date', shop: 'shop', order_no: 'order_no' };

/**
 * The table fields of a row that the booking needs to see again.
 * @param {keyof typeof KEPT_COLUMNS} table
 * @param {DbRow} row
 * @param {DbRow} purchase goods receipt of the row
 * @returns {Record<string, any>}
 */
export function carriedFields(table, row, purchase) {
  const line = {};
  for (const field of Object.keys(TABLES[table].fields)) {
    const value = row[field], head = FROM_RECEIPT[field];
    if (FRESH.has(field) || value === null || value === undefined || value === '') continue;
    if (head && value === purchase[head]) continue;
    line[field] = value;
  }
  return line;
}

/**
 * Price of a line with what it says about VAT, as it would be typed again (lib/inventory/receipt-vat.js).
 * @param {Db} db
 * @param {(v: unknown) => string} germanDecimal
 * @param {DbRow} row booked piece
 * @param {{ paid: number|null|undefined, net: number|null|undefined }} amounts of this line
 * @returns {{ price: string, vat_mode?: string, vat_pct?: number }}
 */
function linePrice(db, germanDecimal, row, { paid, net }) {
  if (paid === null || paid === undefined) return { price: germanDecimal('') };
  const { typed, mode, pct } = asTyped(vatConfig(db), paid, { mode: row.vat_mode, pct: row.vat_pct, net });
  return { price: germanDecimal(typed), ...(mode && { vat_mode: mode, vat_pct: Number(pct) }) };
}

/** History rows of a spool, without their own id and the spool's. @param {Db} db @param {number} spoolId @returns {Record<string, DbRow[]>} */
function spoolLogs(db, spoolId) {
  const logs = /** @type {Record<string, DbRow[]>} */ ({});
  for (const table of KEPT_LOGS) {
    const rows = db.prepare(`SELECT * FROM ${table} WHERE spool_id = ? ORDER BY id`).all(spoolId).map(({ id, spool_id, ...rest }) => rest);
    if (rows.length) logs[table] = rows;
  }
  return logs;
}

/**
 * What the line keeps beside the table fields.
 * @param {Db} db
 * @param {keyof typeof KEPT_COLUMNS} table
 * @param {DbRow} row
 * @returns {{ keep?: Record<string, any> }}
 */
export function keptPart(db, table, row) {
  const keep = {};
  for (const column of KEPT_COLUMNS[table]) if (row[column] !== null && row[column] !== undefined && row[column] !== 0) keep[column] = row[column];
  const logs = table === 'spools' ? spoolLogs(db, row.id) : {};
  if (Object.keys(logs).length) keep.logs = logs;
  return Object.keys(keep).length ? { keep } : {};
}

/**
 * Write one log line of a spool, only with what fits the columns. A line without a required value was never in the log and stays out.
 * @param {Db} db
 * @param {string} table fixed name from KEPT_LOGS
 * @param {number} spoolId
 * @param {Record<string, any>|null} entry line from the request
 * @returns {void}
 */
function restoreLogLine(db, table, spoolId, entry) {
  const columns = [...columnsOf(db, table)].filter(([c]) => c !== 'id' && c !== 'spool_id')
    .map(([name, { type, required }]) => ({ name, required, value: fitColumn(type, name, entry?.[name]) }));
  if (columns.some((c) => c.required && c.value === null)) return;
  const filled = columns.filter((c) => c.value !== null);
  db.prepare(`INSERT INTO ${table} (spool_id, ${filled.map((c) => c.name).join(', ')}) VALUES (?${', ?'.repeat(filled.length)})`).run(spoolId, ...filled.map((c) => c.value));
}

/** Write the history of a spool back (only columns the table has). @param {Db} db @param {number} id @param {Record<string, any>} logs @returns {void} */
function restoreLogs(db, id, logs) {
  for (const table of KEPT_LOGS) {
    if (Array.isArray(logs[table])) logs[table].slice(0, MAX_LOG_LINES).forEach((/** @type {any} */ entry) => restoreLogLine(db, table, id, entry));
  }
}

/** Is this identifier still free? @param {Db} db @param {string} column @param {string|number} value @returns {boolean} */
const unused = (db, column, value) => !UNIQUE_COLUMNS[column] || !db.prepare(`SELECT 1 FROM spools WHERE ${column} = ? AND ${UNIQUE_COLUMNS[column]}`).get(value);

/**
 * Write what a line kept into the freshly booked row (first piece of the line only).
 * @param {Db} db
 * @param {keyof typeof KEPT_COLUMNS} table
 * @param {number} id new row
 * @param {Record<string, any>} rec booked record
 * @param {Record<string, any>|undefined} keep
 * @returns {void}
 */
export function restoreKept(db, table, id, rec, keep) {
  if (!keep || typeof keep !== 'object') return;
  const columns = columnsOf(db, table);
  for (const column of KEPT_COLUMNS[table]) {
    const value = fitColumn(columns.get(column)?.type ?? 'TEXT', column, keep[column]);
    if (value !== null && unused(db, column, value)) db.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`).run(value, id);
  }
  if (table === 'spools' && keep.logs) restoreLogs(db, id, keep.logs);
  if (table === 'expenses') restoreStored(db, id, rec.pack_qty || 1, keep);
}

/**
 * Expenses of a receipt with name and pieces (from pack_qty; the count in the name is only the booking's addition).
 * @param {Db} db
 * @param {number} id goods receipt
 * @returns {DbRow[]} each with name, qty, free and used pieces
 */
export function receiptExpenses(db, id) {
  const rows = /** @type {DbRow[]} */ (db.prepare('SELECT * FROM expenses WHERE purchase_id = ? ORDER BY id').all(id)).map((e) => {
    const { name, pieces } = expensePieces(e);
    return /** @type {DbRow} */ ({ ...e, qty: pieces, name });
  });
  const free = freePieces(db, rows, (e) => partPool(db, e));
  return rows.map((e) => ({ ...e, free: free.get(e.id), used: e.qty - Number(free.get(e.id)) }));
}

/**
 * Warranty: same duration from arrival (is set anew when booking from incoming).
 * @param {DbRow} expense expense row
 * @returns {number|null} warranty in months (at least 1) or null
 */
function warrantyMonthsOf(expense) {
  if (!expense.warranty_until || !expense.date) return null;
  const durationMs = new Date(expense.warranty_until).getTime() - new Date(expense.date).getTime();
  return Math.max(1, Math.round(durationMs / AVERAGE_MONTH_MS));
}

/** Mark of a piece whose price holds its shipping: booked again it takes no second share. @param {DbRow} purchase @returns {{ shipping_in?: true }} */
const shippingIn = (purchase) => (purchase.shipping_distributed && purchase.shipping ? { shipping_in: true } : {});

/**
 * The line of the pieces that leave an expense: its details, its share of the price and where they lay.
 * @param {LineDeps} deps
 * @param {DbRow} expense expense row with name and qty
 * @param {{ moveQty: number, price: number, net: number|null }} share pieces that leave and their share of the price, paid and without VAT
 * @param {DbRow} purchase goods receipt
 * @returns {Record<string, any>}
 */
function expenseLine({ db, germanDecimal }, expense, { moveQty, price, net }, purchase) {
  const partId = partStockReturn(db, expense, moveQty); // a booked small part leaves the stock, the line keeps it for the next booking
  const keep = { ...(expense.stock_into && { stock_into: expense.stock_into }), stock: takeStored(db, expense, moveQty) };
  return {
    ...carriedFields('expenses', expense, purchase), warranty_until: undefined, kind: 'expense', ...shippingIn(purchase),
    description: expense.name, category: expense.category, qty: moveQty,
    ...linePrice(db, germanDecimal, expense, { paid: price, net }),
    price_mode: 'total', notes: expense.notes || '', warranty_months: warrantyMonthsOf(expense), ...(partId && { part_id: partId }), keep,
  };
}

/** Delete an expense that moved away completely, with what is left of its stock rows. @param {Db} db @param {DbRow} expense @returns {void} */
function dropExpense(db, expense) {
  detachExpenses(db, [expense]);
  db.prepare('DELETE FROM accessory_stock WHERE expense_id = ?').run(expense.id);
  db.prepare('DELETE FROM expenses WHERE id = ?').run(expense.id);
}

/**
 * Accessories: also only a part of the quantity (price proportional); the rest stays booked.
 * @param {LineDeps} deps
 * @param {DbRow[]} expenses expense rows of the receipt (with name and qty)
 * @param {Object<number, number>} expenseQty quantity per expense row that should go into incoming
 * @param {DbRow} purchase goods receipt
 * @returns {Record<string, any>[]} incoming lines
 */
export function moveExpensesOut(deps, expenses, expenseQty, purchase) {
  const lines = [], { db } = deps;
  for (const expense of expenses) {
    const moveQty = Math.min(expense.qty, Math.max(0, expenseQty[expense.id] || 0));
    if (!moveQty) continue;
    const restQty = expense.qty - moveQty, restPrice = round2((expense.price || 0) * restQty / expense.qty);
    const restNet = expense.price_net === null || expense.price_net === undefined ? null : round2(expense.price_net * restQty / expense.qty);
    const net = restNet === null ? null : round2(expense.price_net - restNet);
    lines.push(expenseLine(deps, expense, { moveQty, price: round2((expense.price || 0) - restPrice), net }, purchase));
    const restName = restQty > 1 ? `${expense.name} (${restQty} Stück)` : expense.name;
    if (restQty > 0) {
      db.prepare('UPDATE expenses SET description = ?, price = ?, price_net = ?, pack_qty = ? WHERE id = ?').run(restName, restPrice, restNet, restQty, expense.id);
    } else dropExpense(db, expense);
  }
  return lines;
}

/**
 * Returns incoming line (amounts with comma, as in the form)
 * @param {LineDeps} deps
 * @param {DbRow} s spool
 * @param {DbRow} purchase goods receipt
 * @returns {Record<string, any>}
 */
export const spoolLine = ({ db, germanDecimal }, s, purchase) => ({
  ...carriedFields('spools', s, purchase), ...shippingIn(purchase), kind: 'spool',
  manufacturer: s.manufacturer, material: s.material, color: s.color || '', color_hex: s.color_hex || '', more_colors: s.more_colors || '',
  weight_g: s.weight_g || DEFAULT_SPOOL_G, ...linePrice(db, germanDecimal, s, { paid: s.price, net: s.price_net }),
  price_mode: 'unit', location: s.location || '', list_price: s.list_price ?? '',
  is_sample: s.is_sample ? 1 : 0, sealed: !!s.sealed, notes: s.notes || '', photo_ref: s.photo_ref, ...keptPart(db, 'spools', s),
});

/**
 * Returns incoming line (amounts with comma, as in the form)
 * @param {LineDeps} deps
 * @param {DbRow} h Hotend
 * @param {DbRow} purchase goods receipt
 * @returns {Record<string, any>}
 */
export const hotendLine = ({ db, germanDecimal }, h, purchase) => ({
  ...carriedFields('hotends', h, purchase), ...shippingIn(purchase), kind: 'hotend',
  manufacturer: h.manufacturer || '', name: h.name, size: h.size ?? '', nozzle_type: h.nozzle_type || '',
  flow: h.flow || '', ...linePrice(db, germanDecimal, h, { paid: h.price, net: h.price_net }), price_mode: 'unit', location: h.location || '', ...keptPart(db, 'hotends', h),
});

/**
 * Merge equal pieces again into one line with a quantity: equal means that their lines are equal.
 * @param {DbRow[]} rows pieces
 * @param {(row: DbRow) => Record<string, any>} toLine turns a piece into a line
 * @returns {Record<string, any>[]} lines with qty
 */
export function groupIntoLines(rows, toLine) {
  const linesByKey = new Map();
  for (const row of rows) {
    const fresh = toLine(row), key = JSON.stringify(fresh);
    const line = linesByKey.get(key);
    if (line) line.qty++;
    else linesByKey.set(key, { ...fresh, qty: 1 });
  }
  return [...linesByKey.values()];
}
