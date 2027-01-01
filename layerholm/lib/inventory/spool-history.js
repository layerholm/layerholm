// History of one spool for its card: one point per booking or weighing of the usage log, with the remainder afterwards,
// and the sum of what was used. Lines without a known remainder stay without one: the chart shows a gap there.
import { consumedSql } from './spool-facts.js';
import { round2 } from '../util/util.js';

/** The scale books and the log writes its line right after: that close counts as the scale (ms) */
export const SCALE_LEAD_MS = 60000;

/** Time of a SQLite timestamp (UTC, "YYYY-MM-DD HH:MM:SS") in ms. @param {string} v @returns {number} */
const sqlMs = (v) => Date.parse(`${String(v).replace(' ', 'T')}Z`);

/**
 * Was this hand line written by the scale?
 * @param {Record<string, any>} line line of the usage log
 * @param {number[]} weighed times of the booked scale measurements in ms
 * @returns {boolean}
 */
const byScale = (line, weighed) => line.source === 'manual' && weighed.some((t) => Math.abs(sqlMs(line.created_at) - t) <= SCALE_LEAD_MS);

/**
 * Every booking of the spool, oldest first. The mark "opened" is no booking.
 * @param {import('../core/types.js').Db} db
 * @param {number} spoolId
 * @returns {Record<string, any>[]} date, created_at, remaining_after, delta_g, source (scale = booked by the scale), print_id, name of the print
 */
export function spoolHistory(db, spoolId) {
  const weighed = db.prepare('SELECT ts FROM scale_log WHERE spool_id = ? AND booked = 1').all(spoolId).map((x) => Date.parse(String(x.ts)));
  const lines = db.prepare(`SELECT u.id, u.date, u.created_at, u.remaining_after, u.delta_g, u.source, p.id AS print_id, p.name, p.mark
    FROM usage_log u LEFT JOIN prints p ON p.id = u.print_id WHERE u.spool_id = ? AND u.source IS NOT 'opened'
    ORDER BY u.date, u.id`).all(spoolId);
  return lines.map((line) => ({ ...line, source: byScale(line, weighed) ? 'scale' : line.source }));
}

/**
 * Grams used from this spool: the sum of the bookings that count as consumption, as in the statistics.
 * A spool entered when already opened therefore starts at 0, not at "full minus remainder".
 * @param {import('../core/types.js').Db} db
 * @param {number} spoolId
 * @returns {number}
 */
export function spoolUsedGrams(db, spoolId) {
  const sql = `SELECT COALESCE(SUM(delta_g), 0) AS g FROM usage_log WHERE spool_id = ? AND ${consumedSql(db)}`;
  return round2(-Number(db.prepare(sql).get(spoolId)?.g || 0)) + 0;
}
