// The key figures of a period and of the same length of time before it (pages "Ausgaben & Verbrauch" and "Druckstatistik").
// A running period is compared with the same part of the one before: 1.–12. of this month with 1.–12. of the month before.
import { failedSql, ratedSql } from '../db/open-print.js';
import { lostSql } from '../inventory/spool-facts.js';
import { periodCondition, earliestDate } from '../util/period.js';
import { MS_PER_DAY } from '../util/time-units.js';

/** @typedef {import('../util/period.js').Period} Period */
/** @typedef {{ prints: number, hours: number, grams: number, cost: number, rated: number, ok: number, emptied: number }} Figures */

const DAY_CHARS = 10, DAYS_PER_WEEK = 7, SECONDS_PER_HOUR = 3600;

/** Date as YYYY-MM-DD from UTC parts (months and days may overflow). @param {number} y @param {number} m 0-based @param {number} d @returns {string} */
const iso = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, DAY_CHARS);
/** Year, 0-based month and day of a date. @param {string} date @returns {number[]} */
const parts = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return [y, m - 1, d];
};
/** Day after a date. @param {string} date @returns {string} */
const dayAfter = (date) => {
  const [y, m, d] = parts(date);
  return iso(y, m, d + 1);
};
/**
 * The same day some months earlier; a day that month does not have becomes its last (31 March → 28 or 29 February).
 * @param {string} date
 * @param {number} months
 * @returns {string}
 */
export function monthsBefore(date, months) {
  const [y, m, d] = parts(date);
  const lastDay = new Date(Date.UTC(y, m - months + 1, 0)).getUTCDate();
  return iso(y, m - months, Math.min(d, lastDay));
}

/**
 * The stretch of the same length before a period; null for "all". A month, half year or year is shifted by its own number of months.
 * @param {Period} period
 * @param {string} todayIso YYYY-MM-DD
 * @returns {Period|null} from (first day) and until (exclusive)
 */
export function periodBefore(period, todayIso) {
  if (period.all) return null;
  const months = period.unit === 'day' ? 1 : period.buckets.length;
  const running = period.until > todayIso;
  const until = running ? dayAfter(monthsBefore(todayIso, months)) : period.from;
  return { ...period, from: monthsBefore(period.from, months), until };
}

/**
 * The stretch before, if it can be compared with: not for "all" and only while the data cover the whole of it. A few days against a full
 * month would read as "700 % mehr". Every comparison with an earlier period asks here.
 * @param {import('../core/types.js').Db} db
 * @param {Period} period
 * @param {string} todayIso YYYY-MM-DD
 * @returns {Period|null}
 */
export function comparablePeriod(db, period, todayIso) {
  const first = earliestDate(db), earlier = periodBefore(period, todayIso);
  return earlier && first && first <= earlier.from ? earlier : null;
}

/**
 * Key figures of the prints (and the used-up rolls) of a period.
 * @param {import('../core/types.js').Db} db
 * @param {Period|null} period null or "all" = everything
 * @param {number|null} [printerId] only this printer; used-up rolls count for no printer
 * @returns {Figures}
 */
export function figures(db, period, printerId = null) {
  const range = periodCondition(period, 'date');
  const row = /** @type {any} */ (db.prepare(`SELECT COUNT(*) AS prints, COALESCE(SUM(duration_s), 0) AS s, COALESCE(SUM(grams), 0) AS grams,
      COALESCE(SUM(cost_total), 0) AS cost, COALESCE(SUM(${ratedSql('prints')}), 0) AS rated, COALESCE(SUM(${failedSql('prints')}), 0) AS failed
    FROM prints WHERE ${range.sql}${printerId ? ' AND printer_id = ?' : ''}`).get(...range.args, ...(printerId ? [printerId] : [])));
  const used = periodCondition(period, 'emptied_at');
  const emptied = printerId ? 0 : /** @type {any} */ (db.prepare(`SELECT COUNT(*) AS n FROM spools WHERE status = 'empty' AND COALESCE(is_sample, 0) = 0
    AND NOT ${lostSql()} AND ${used.sql}`).get(...used.args)).n;
  return { prints: row.prints, hours: row.s / SECONDS_PER_HOUR, grams: row.grams, cost: row.cost, rated: row.rated, ok: row.rated - row.failed, emptied };
}

/**
 * Weeks the average is taken over: from the first data inside the period to today; null below one week.
 * @param {Period} period
 * @param {string} todayIso
 * @param {string|null} first first date with data
 * @returns {number|null}
 */
function weeksOf(period, todayIso, first) {
  if (!first) return null;
  const from = period.all || first > period.from ? first : period.from;
  const tomorrow = dayAfter(todayIso), until = !period.all && period.until < tomorrow ? period.until : tomorrow;
  const days = (Date.parse(until) - Date.parse(from)) / MS_PER_DAY;
  return days >= DAYS_PER_WEEK ? days / DAYS_PER_WEEK : null;
}

/**
 * Figures of a period and of the stretch before it (comparablePeriod).
 * @param {import('../core/types.js').Db} db
 * @param {Period} period
 * @param {string} todayIso YYYY-MM-DD
 * @param {number|null} [printerId]
 * @returns {{ now: Figures, before: Figures|null, previous: { from: string, last: string }|null, weeks: number|null }}
 */
export function compareFigures(db, period, todayIso, printerId = null) {
  const earlier = comparablePeriod(db, period, todayIso);
  const [y, m, d] = earlier ? parts(earlier.until) : [0, 0, 0];
  return {
    now: figures(db, period, printerId), before: earlier ? figures(db, earlier, printerId) : null,
    previous: earlier ? { from: earlier.from, last: iso(y, m, d - 1) } : null, weeks: weeksOf(period, todayIso, earliestDate(db)),
  };
}
