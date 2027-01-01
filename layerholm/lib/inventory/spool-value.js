// The key figures above the stock list (GET stock-summary). The value of one spool is restValue (rest-value.js).
import { usedRow } from './vat-price.js';
import { lowLimit, round2 } from '../util/util.js';
import { restValue } from './rest-value.js';
import { consumedSql } from './spool-facts.js';

/** @typedef {import('../core/types.js').DbRow} DbRow */

/**
 * Figures over the spools in stock (not used up, no samples).
 * @param {DbRow[]} spools
 * @param {(s: DbRow) => number|null} restOf grams left
 * @param {number} lowG limit for "almost empty" (the one of the notifications)
 * @returns {{ grams: number, unknown: number, low_ids: number[], value: number, unpriced: number }}
 */
export function stockKeyFigures(spools, restOf, lowG) {
  const out = { grams: 0, unknown: 0, low_ids: /** @type {number[]} */ ([]), value: 0, unpriced: 0 };
  for (const s of spools.filter((x) => x.status !== 'empty' && !x.is_sample)) {
    const rest = restOf(s);
    if (!(Number(s.price) > 0)) out.unpriced++;
    if (rest === null) { out.unknown++; continue; }
    out.grams += rest;
    out.value += restValue(s, rest) ?? 0;
    if (rest <= lowLimit(s.weight_g, lowG)) out.low_ids.push(Number(s.id));
  }
  return { ...out, grams: Math.round(out.grams), value: round2(out.value) };
}

/**
 * Day each spool was last used.
 * @param {import('../core/types.js').Db} db
 * @returns {Record<number, string>}
 */
export function spoolLastUse(db) {
  const rows = db.prepare(`SELECT spool_id AS id, MAX(date) AS day FROM usage_log u WHERE ${consumedSql(db, 'u.')} GROUP BY spool_id`).all();
  return Object.fromEntries(rows.filter((r) => r.id && r.day).map((r) => [r.id, String(r.day)]));
}

/**
 * Answer of GET stock-summary. The value is visible wherever the price of a spool is: not for accounts without the area "prices".
 * @param {import('../core/core.js').Core} core
 * @param {boolean} withoutMoney leave out the sum and the count of unpriced spools
 * @returns {object}
 */
export function stockSummary({ db, effRemaining, notifyConfig }, withoutMoney) {
  const spools = db.prepare('SELECT * FROM spools').all().map((s) => usedRow(db, s));
  const { value, unpriced, ...figures } = stockKeyFigures(spools, effRemaining, notifyConfig().low_g);
  return { ...figures, ...(withoutMoney ? {} : { value, unpriced }), last_use: spoolLastUse(db) };
}
