// The wall clock can jump: a Raspberry Pi without a clock chip gets the right time only after the app has started, and a clock can be
// set by hand. Time spans inside the running process are therefore measured with the monotonic clock; stored times stay wall clock.
import os from 'node:os';

const MS_PER_S = 1000;

/** Milliseconds of the monotonic clock: only for differences inside this process. @returns {number} */
export const monoMs = () => performance.now();

/**
 * Age of something stamped with both clocks. The older reading counts: a clock set back never makes old data look fresh, and one set
 * ahead (or a computer that slept) makes it look old until the next reading.
 * @param {number} wall Date.now() at the time
 * @param {number} [mono] monoMs() at the time (missing: only the wall clock is known)
 * @returns {number} ms
 */
export const ageMs = (wall, mono) => Math.max(Date.now() - wall, mono === undefined ? 0 : monoMs() - mono);

/**
 * What the wall clock showed when the computer started. The difference between two readings is how far the clock was moved in between.
 * The uptime (other than the monotonic clock of Node) also runs while the computer sleeps, so sleeping is not taken for a jump.
 * @returns {number} ms
 */
export const bootTime = () => Date.now() - os.uptime() * MS_PER_S;

/** So far ahead of the clock a stored time still counts (clocks never run exactly in step) */
const AHEAD_SLACK_MS = 5 * 60 * MS_PER_S;

/**
 * A stored time as a schedule reads it: one that lies ahead of the clock (written while the clock was wrong) counts as never, or the
 * job would not run again until the clock caught up.
 * @param {string|null|undefined} iso
 * @param {number} [now] ms
 * @returns {number} ms, NaN without a usable time
 */
export function storedTime(iso, now = Date.now()) {
  const time = Date.parse(iso || '');
  return time - now > AHEAD_SLACK_MS ? NaN : time;
}
/** A live state without a reading yet. @type {number|undefined} */
export const NO_STAMP = undefined;
