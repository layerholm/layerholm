// Heavy fetch (data breach): counts per account the reading fetches (GET) of signed-in guests in a fixed window of one hour. If an account exceeds the threshold,
// the gateway raises the hint "heavy_fetch" once per account and window (lib/hints.js); the app reports it to the owner, without name and without address.
// Threshold 600 per hour: an open guest page polls every 30 seconds (120 per hour); several open pages and busy use stay below it too. Whoever reads
// 600 times in an hour is not a person at a screen but a script, for example with a stolen login. The header of the background poll counts too, because a script can
// set it just the same. Limit: an account with little content is read out quickly and stays under the threshold; the number shows constant fetching, not a single access.
// In memory only, without names: the account appears only as an internal number in the counter. Entry: createMuchFetch({ nowSec, report, threshold?, windowSec? }) → { tally }.

/** Fetches per account and window from which a report is made */
export const MUCH_FETCH_THRESHOLD = 600;
/** Length of the window */
export const MUCH_FETCH_WINDOW_SEC = 3600;
/** At most this many accounts are counted at the same time (protects memory) */
const ACCOUNTS_MAX = 10000;

/**
 * Create the counter.
 * @param {{ nowSec: () => number, report: () => void, threshold?: number, windowSec?: number }} opt report: once per account and window when the threshold is exceeded
 * @returns {{ tally: (accountId: string) => void }}
 */
export function createMuchFetch({ nowSec, report, threshold = MUCH_FETCH_THRESHOLD, windowSec = MUCH_FETCH_WINDOW_SEC }) {
  /** @type {Map<string, { start: number, n: number }>} */
  const accounts = new Map();
  /** Remove expired windows when the table gets full. @param {number} now */
  const cleanup = (now) => {
    for (const [k, z] of accounts) if (now - z.start >= windowSec) accounts.delete(k);
  };
  return {
    /** Count one fetch of the account; report once when the threshold is exceeded. */
    tally(accountId) {
      const now = nowSec();
      let z = accounts.get(accountId);
      if (!z || now - z.start >= windowSec) {
        if (!z && accounts.size >= ACCOUNTS_MAX) cleanup(now);
        if (!z && accounts.size >= ACCOUNTS_MAX) return; // full of running windows: better count nothing than fill the memory
        z = { start: now, n: 0 };
        accounts.set(accountId, z);
      }
      z.n += 1;
      if (z.n === threshold + 1) report();
    },
  };
}
