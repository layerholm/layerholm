// Throttle for device and API keys (audit run 5, A1-H3, owner decision 30.11.: fix instead of accept):
// The scale (header X-Scale-Key, lib/labels/nfc.js) and API keys (Authorization: Bearer lh_..., lib/core/interface.js) had
// no throttle for failed attempts. Now: after FAILED_ATTEMPTS_UNTIL_LOCK wrong keys from one address, 429 for a
// growing time. A correct key from that address resets the counter.
import { monoMs } from '../util/clock.js';

const MS_PER_MINUTE = 60 * 1000;
const FAILED_ATTEMPTS_UNTIL_LOCK = 10;
const FIRST_LOCK_MS = MS_PER_MINUTE;
const LONGEST_LOCK_MS = 60 * MS_PER_MINUTE;
/** after this long without activity the count starts again */
const COUNTER_FORGOTTEN_MS = 24 * 60 * MS_PER_MINUTE;
const MAX_ENTRIES = 5000;

/**
 * Lock time after n failed attempts (doubles with each further failed attempt).
 * @param {number} n
 * @returns {number} ms, 0 = no lock
 */
const lockMs = (n) => (n >= FAILED_ATTEMPTS_UNTIL_LOCK ? Math.min(LONGEST_LOCK_MS, FIRST_LOCK_MS * 2 ** (n - FAILED_ATTEMPTS_UNTIL_LOCK)) : 0);

/**
 * Throttle for one key path.
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @param {string} what for the message, e.g. the name of the scale key
 * @returns {{ check: (address: string) => void, failedAttempt: (address: string) => void, success: (address: string) => void }}
 */
export function createKeyThrottle(HttpError, what) {
  /** @type {Map<string, { n: number, t: number }>} */
  const counter = new Map();
  /** Locked? Then 429 with the wait time. @param {string} address @returns {void} */
  function check(address) {
    const z = counter.get(address), wait = z ? lockMs(z.n) - (monoMs() - z.t) : 0;
    if (wait > 0) throw new HttpError(429, `Zu viele falsche ${what}. Warte ${Math.ceil(wait / MS_PER_MINUTE)} Minute(n)`);
  }
  /** Count a wrong key. @param {string} address @returns {void} */
  function failedAttempt(address) {
    if (counter.size > MAX_ENTRIES) counter.delete(counter.keys().next().value); // oldest entry (insertion order)
    const z = counter.get(address);
    counter.delete(address);
    counter.set(address, { n: z && monoMs() - z.t < COUNTER_FORGOTTEN_MS ? z.n + 1 : 1, t: monoMs() });
  }
  /** Correct key: delete the counter of the address. @type {(address: string) => void} */
  const success = (address) => { counter.delete(address); };
  return { check, failedAttempt, success };
}
