// The poll of the scale (POST /api/scale/pending) and what "weigh with scale" tells it: without chip the scale sends a weight only for an open job
// (firmware 2.8), so it needs a number per job that it can remember.

/** job numbers count the seconds since this moment, so they stay small enough for the scale (signed 32-bit, enough until 2094) */
const JOB_NR_ZERO = Date.UTC(2026, 0, 1);
/** milliseconds per second; largest number the scale can read */
const MS_S = 1000, JOB_NR_MAX = 2147483647;

/**
 * Number of a new job. The scale remembers the last number it has sent for, so a number never repeats: it follows the clock (restart, restored backup)
 * and is also above the stored last one (two jobs within a second, clock set back).
 * @param {{ getSettings: import('../core/types.js').GetSettingsFn, setSetting: (key: string, value: unknown) => unknown }} x
 * @param {number} now milliseconds
 * @returns {number}
 */
export function nextJobNr({ getSettings, setSetting }, now) {
  const next = Math.max((Number(getSettings().scale_job_nr) || 0) + 1, Math.floor((now - JOB_NR_ZERO) / MS_S));
  const nr = next <= JOB_NR_MAX ? next : 1; // a broken stored number must not produce one the scale reads as "no job"
  setSetting('scale_job_nr', nr);
  return nr;
}

/**
 * Answer to the poll: the roll stock weighing waits for (wait), and the open "weigh with scale" job of this scale (rest).
 * @param {{ w2: Record<string, any>, rest: Record<string, any> }} x level 2 and "weigh with scale"
 * @param {any} body { scale? } name of the scale, as in a measurement
 * @param {boolean} device request with the device key
 * @returns {{ wait: object|null, rest: { nr: number }|null }}
 */
export function pendingAnswer({ w2, rest }, body, device) {
  if (device) rest.registerFirst(body.scale);
  return { wait: w2.stockOn() ? w2.waitDisplay().wait : null, rest: rest.pendingFor(body.scale) };
}
