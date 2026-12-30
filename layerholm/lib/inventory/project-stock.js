// What the finished pieces taken for a project cost (feature `product_stock`). The costs of the prints stay where they are: these sums appear only
// with the project (list, window, calculation, evaluations per project), never in the totals of expenses, months or years.
//   booked    taken out (handed over): the cost frozen with the booking
//   planned   reserved: what the pieces would cost now
import { isOn } from '../core/features.js';
import { reservedCosts } from './product-costs.js';
import { periodCondition } from '../util/period.js';
import { OUT_KINDS } from './product-stock.js';

/** @typedef {import('../core/types.js').Db} Db */
/**
 * `cost` booked, `planned` reserved, `pieces` and `planned_pieces` their numbers, `unknown` pieces without a
 * known cost, `elsewhere` cost that other projects already have with their prints.
 * @typedef {{ cost: number, planned: number, pieces: number, planned_pieces: number, unknown: number, elsewhere: number }} ProjectStock
 */

/** Nothing taken and nothing reserved. @returns {ProjectStock} */
export const noStock = () => ({ cost: 0, planned: 0, pieces: 0, planned_pieces: 0, unknown: 0, elsewhere: 0 });

const CENTS = 100;
/** @param {number} n @returns {number} */
const cents = (n) => Math.round(n * CENTS) / CENTS;

/** Add a booking that took pieces out. @param {ProjectStock} at @param {Record<string, any>} m @returns {void} */
function addBooked(at, m) {
  const unknown = m.cost_unknown ?? (m.unit_cost === null ? m.qty : 0), value = (Number(m.unit_cost) || 0) * (m.qty - unknown);
  at.cost += value;
  at.pieces += m.qty;
  at.unknown += unknown;
  at.elsewhere += Number(m.cost_elsewhere) || 0;
}

/**
 * Add a reservation at its present price.
 * @param {ProjectStock} at
 * @param {Record<string, any>} m
 * @param {ReturnType<typeof reservedCosts>} prices
 * @returns {void}
 */
function addPlanned(at, m, prices) {
  const price = prices.get(m.id);
  const unknown = price ? price.unknown : m.qty;
  at.planned += (price?.per || 0) * (m.qty - unknown);
  at.planned_pieces += m.qty;
  at.unknown += unknown;
  at.elsewhere += price?.elsewhere || 0;
}

/**
 * A project row with its stock costs: `cost` grows by the booked ones, `stock_*` name them. Pieces count as sold (with margin in the price
 * suggestion) when the project has a customer or a print meant to be sold.
 * @param {Record<string, any>} row project with `cost`, `sale_cost`, `sale_count` and `customer_id`
 * @param {ProjectStock|undefined} at
 * @returns {Record<string, any>}
 */
export function withStock(row, at) {
  if (!at) return row;
  const margined = !!(row.customer_id || row.sale_count);
  return { ...row, cost: row.cost + at.cost, sale_cost: row.sale_cost + (margined ? at.cost + at.planned : 0), stock_cost: at.cost, stock_planned: at.planned,
    stock_pieces: at.pieces, stock_planned_pieces: at.planned_pieces, stock_unknown: at.unknown, stock_elsewhere: at.elsewhere, stock_margin: margined };
}

/**
 * The stock costs of every project that took or reserved finished pieces. Empty while the feature is off.
 * @param {Db} db
 * @param {Record<string, any>} settings
 * @param {import('../util/period.js').Period|null} [period] only bookings of this period; reservations are then left out
 * @returns {Map<number, ProjectStock>} by project number
 */
export function projectStock(db, settings, period = null) {
  const out = new Map();
  if (!isOn(settings, 'product_stock')) return out;
  const range = periodCondition(period, 'date');
  const kinds = [...OUT_KINDS, ...(period ? [] : ['reserved'])];
  const rows = db.prepare(`SELECT * FROM product_moves WHERE project_id IS NOT NULL AND kind IN (${kinds.map(() => '?').join(',')}) AND ${range.sql}`)
    .all(...kinds, ...range.args);
  const prices = rows.some((m) => m.kind === 'reserved') ? reservedCosts(db) : new Map();
  for (const m of rows) {
    const at = out.get(Number(m.project_id)) || out.set(Number(m.project_id), noStock()).get(Number(m.project_id));
    if (m.kind === 'reserved') addPlanned(at, m, prices);
    else addBooked(at, m);
  }
  for (const at of out.values()) Object.assign(at, { cost: cents(at.cost), planned: cents(at.planned), elsewhere: cents(at.elsewhere) });
  return out;
}
