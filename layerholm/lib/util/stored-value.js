// Values that come back in a request but are written past the table fields (undo, goods receipt): each one has to fit its column.
// What does not fit becomes null, so that no foreign text gets into a date or a number (audit sec21).
import { cutText } from '../../shared/cut-text.js';

/** @typedef {import('../core/types.js').Db} Db */

const MAX_TEXT = 4000;
/** Text columns that hold a day or a point in time */
const DAY_COLUMN = /^date$|_(at|since|until|base)$/;
const DAY = /^\d{4}-\d{2}-\d{2}([T ][\d:.]{1,15}(Z|[+-]\d{2}:\d{2})?)?$/;

/**
 * The value as this column may hold it.
 * @param {string} type declared type of the column (INTEGER, REAL, TEXT)
 * @param {string} column
 * @param {unknown} value from the request
 * @returns {string|number|null} null = empty or unfit
 */
export function fitColumn(type, column, value) {
  if (value === null || value === undefined || value === '') return null;
  if (/INT|REAL|NUM/i.test(type)) return typeof value === 'boolean' ? Number(value) : typeof value === 'number' && Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (DAY_COLUMN.test(column)) return DAY.test(String(value)) ? String(value) : null;
  return cutText(String(value), MAX_TEXT);
}

/** The columns of a table by name. @param {Db} db @param {string} table fixed name from the code @returns {Map<string, { type: string, required: boolean }>} */
export function columnsOf(db, table) {
  const rows = /** @type {{ name: string, type: string, notnull: number, dflt_value: unknown }[]} */ (/** @type {unknown} */ (db.prepare(`PRAGMA table_info(${table})`).all()));
  return new Map(rows.map((c) => [c.name, { type: c.type, required: !!c.notnull && c.dflt_value === null }]));
}
