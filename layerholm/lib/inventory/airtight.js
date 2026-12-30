import { MS_PER_DAY } from '../util/time-units.js';
// Airtight packing (feature "airtight"): an opened or unpacked spool sits in a vacuum bag
// or in a sealed box with desiccant. While that lasts, the drying clock is paused.
//   airtight_since  – since when it is currently packed (null = not packed)
//   airtight_days   – days already spent packed since the reference date airtight_base
//   airtight_base   – reference date (dried/opened/unpacked) that airtight_days refers to;
//                     if the spool is dried again, the reference date no longer matches and the days stop counting.


/**
 * Date as noon UTC: every day has 24 h – with local time one hour was missing across daylight saving and floor counted one day too few (F9d-05).
 * @param {string} d date (YYYY-MM-DD, optionally followed by a time)
 * @returns {number} Millisekunden
 */
const toMs = (d) => Date.parse(`${String(d).slice(0, 10)}T12:00:00Z`);

/**
 * @typedef {object} AirtightSpool
 * @property {string} [status]
 * @property {string | null} [dried_at]
 * @property {string | null} [opened_at]
 * @property {string | null} [unpacked_at]
 * @property {number | boolean} [sealed]
 * @property {string | null} [airtight_since]
 * @property {number | null} [airtight_days]
 * @property {string | null} [airtight_base]
 */

/**
 * From when does the drying clock count?
 * @param {AirtightSpool} s spool
 * @returns {string | null} reference date or null (still shrink-wrapped)
 */
export function dryBase(s) {
  return s.dried_at || s.opened_at || (s.status === 'new' && !s.sealed && s.unpacked_at ? String(s.unpacked_at).slice(0, 10) : null);
}

/**
 * Days spent packed since the reference date (including the current packing up to "today").
 * @param {AirtightSpool} s spool
 * @param {string} today YYYY-MM-DD
 * @returns {number} number of whole days the spool lay airtight packed
 */
export function airtightDays(s, today) {
  const base = dryBase(s);
  if (!base) return 0;
  let n = s.airtight_base === base ? Number(s.airtight_days || 0) : 0;
  if (s.airtight_since) n += Math.max(0, Math.floor((toMs(today) - Math.max(toMs(s.airtight_since), toMs(base))) / MS_PER_DAY));
  return n;
}

/**
 * Fields for a spool that was booked out by mistake: packed again since the same day, without the days its booking out had added up.
 * @param {AirtightSpool} s spool as booked out
 * @param {string|undefined} since packed since, empty if it was not packed
 * @param {string} closed day of the booking out, YYYY-MM-DD
 * @returns {{ airtight_since: string|null, airtight_days: number }}
 */
export function airtightReopen(s, since, closed) {
  const days = Number(s.airtight_days || 0);
  if (!since) return { airtight_since: s.airtight_since ?? null, airtight_days: days };
  return { airtight_since: since, airtight_days: Math.max(0, days - airtightDays({ ...s, airtight_since: since, airtight_days: 0 }, closed)) };
}

/**
 * Fields for taking it out: close the current packing and add up the days.
 * @param {AirtightSpool} s spool
 * @param {string} today YYYY-MM-DD
 * @returns {{ airtight_since?: null, airtight_days?: number, airtight_base?: string | null }} empty if not packed
 */
export function airtightClose(s, today) {
  if (!s.airtight_since) return {};
  const base = dryBase(s);
  return { airtight_since: null, airtight_days: base ? airtightDays(s, today) : 0, airtight_base: base };
}
