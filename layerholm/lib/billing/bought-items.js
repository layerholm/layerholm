// Money spent outside the table `expenses` and the filament, as in the cost overview (lib/printing/print-costs.js): purchased hotends and build
// plates, maintenance with costs and shipping that was not distributed over the items of a purchase (distributed shipping is already in the price of
// the spools or hotends). The annual list and the monthly report both take it from here.

/** @typedef {{ table: string, id: number, date: string, category: string, row: Record<string, any>, price: number }} Bought */

/** Category, table, date column and amount column of each source, in the order of the annual list */
const SOURCES = /** @type {const} */ ([
  ['Düsen & Hotends', 'hotends', 'purchase_date', 'price', ''],
  ['Druckplatten', 'plates', 'purchase_date', 'price', ''],
  ['Wartung', 'maint_log', 'done_at', 'cost', ''],
  ['Versand', 'purchases', 'date', 'shipping', 'COALESCE(shipping_distributed, 0) = 0 AND '],
]);

/**
 * The purchases of a period.
 * @param {import('../core/types.js').Db} db
 * @param {string} period "YYYY" or "YYYY-MM"
 * @returns {Bought[]} price is positive
 */
export function boughtItems(db, period) {
  return SOURCES.flatMap(([category, table, date, price, only]) => db.prepare(`SELECT * FROM ${table}
      WHERE ${only}${price} > 0 AND substr(${date}, 1, ${period.length}) = ? ORDER BY ${date}`).all(period)
    .map((row) => ({ table, id: Number(row.id), date: String(row[date]), category, row, price: Math.abs(Number(row[price])) })));
}
