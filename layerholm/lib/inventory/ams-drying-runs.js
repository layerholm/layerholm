// A running AMS drying survives a restart of the app: start, last sighting and the spools of the start are kept per printer and AMS in one
// settings row (no schema change). A run that ended while nobody watched is judged by what was seen, never by guessing.
import { settingMap } from '../core/setting-save.js';
import { monoMs } from '../util/clock.js';
import { MS_PER_MINUTE, MS_PER_DAY } from '../util/time-units.js';

/** The remaining time may be this much above the expected one and it is still the same run (minutes) */
const SAME_RUN_SLACK_MIN = 5;
/** A run not seen for longer is forgotten: nobody can say anything about it */
const FORGET_MS = 7 * MS_PER_DAY;
/** A sighting is stored at most this often, in shares of the duration from which a drying counts */
const SIGHTINGS_PER_MINIMUM = 10;

/**
 * @typedef {{ start: number, seen: number, left: number|null, temp: number|null, spoolIds: number[] }} DryRun wall clock (ms);
 *   left = minutes the printer reported as remaining at the last sighting
 * @typedef {{ certain: number, total: number, over: boolean, end: number, temp: number|null, spoolIds: number[] }} UnseenEnd
 *   certain = duration the app saw, total = the planned one when its end has passed (ms)
 */

/** Is what the printer reports still the stored run? @param {DryRun} run @param {Record<string, any>} a unit of the report @param {number} now @returns {boolean} */
const sameRun = (run, a, now) => a.drying && (run.left == null || a.dry_min <= run.left - (now - run.seen) / MS_PER_MINUTE + SAME_RUN_SLACK_MIN);

/** What is known about a run whose end nobody saw. @param {DryRun} run @param {number} now @returns {UnseenEnd} */
function unseenEnd(run, now) {
  const planned = run.seen + (run.left ?? 0) * MS_PER_MINUTE;
  const over = run.left != null && now >= planned - MS_PER_MINUTE;
  const certain = run.seen - run.start;
  return { certain, total: over ? planned - run.start : certain, over, end: over ? Math.min(planned, now) : run.seen, temp: run.temp, spoolIds: run.spoolIds };
}

/**
 * Stored drying runs.
 * @param {import('../core/types.js').Db} db
 * @param {() => number} minMs duration from which a drying counts
 */
export function createDryRuns(db, minMs) {
  const runs = settingMap(db, 'ams_drying_runs');
  /** @param {Record<string, any>} rt @param {Record<string, any>} a @returns {string} */
  const key = (rt, a) => `${rt.pid}:${a.id}`;

  /** A drying begins. @param {Record<string, any>} rt @param {Record<string, any>} a @param {number[]} spoolIds spools in the unit */
  function begin(rt, a, spoolIds) {
    const now = Date.now();
    runs.set(key(rt, a), { start: now, seen: now, left: a.dry_min ?? null, temp: a.temp ?? null, spoolIds });
  }

  /** The drying goes on: keep the sighting, at most once a minute. @param {Record<string, any>} rt @param {Record<string, any>} a */
  function note(rt, a) {
    const run = runs.get(key(rt, a)), now = Date.now();
    const temp = rt.dryingHeat?.get(a.id) ?? null;
    if (!run || (now - run.seen < Math.min(MS_PER_MINUTE, minMs() / SIGHTINGS_PER_MINIMUM) && temp === run.temp)) return;
    runs.set(key(rt, a), { ...run, seen: now, left: a.dry_min ?? null, temp });
  }

  /** The drying has ended or was judged. @param {Record<string, any>} rt @param {Record<string, any>} a */
  const drop = (rt, a) => runs.delete(key(rt, a));

  /**
   * First report about this unit since the start of the app: take the stored run up again.
   * @param {Record<string, any>} rt runtime of the printer
   * @param {Record<string, any>} a unit of the report
   * @returns {UnseenEnd|null} a run that ended unseen (null: none stored, it goes on, or the report says nothing about drying)
   */
  function takeUp(rt, a) {
    if (rt.dryingSince.has(a.id) || a.dry_min === null) return null;
    const run = runs.get(key(rt, a)), now = Date.now();
    if (!run) return null;
    if (now - run.seen <= FORGET_MS && sameRun(run, a, now)) {
      rt.dryingSince.set(a.id, monoMs() - Math.max(0, now - run.start));
      (rt.dryingRolls ??= new Map()).set(a.id, new Set(run.spoolIds));
      if (run.temp != null) (rt.dryingHeat ??= new Map()).set(a.id, run.temp);
      return null;
    }
    drop(rt, a);
    return now - run.seen <= FORGET_MS ? unseenEnd(run, now) : null;
  }

  return { begin, note, drop, takeUp };
}
