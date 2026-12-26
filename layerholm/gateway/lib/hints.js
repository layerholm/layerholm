// Hints for the owner (a11a-3, a11a-6): how often did the login throttle apply, how often did the virus scan fail? The gateway counts per day in the
// table quota (kind "hint", survives a restart) and reports today's and yesterday's counters in /sync/events; the app tells the owner.
// "throttle_account" (formerly throttle for accounts, s3-3): the cases where an account name was locked (even foreign failed attempts lock it for 15 minutes).
// "virus": files in which the instant scan found malware (separate from the scan error); "heavy_fetch": an account exceeded the threshold of fetches within an hour
// (lib/heavy-fetch.js). Counters never with names or addresses. Entry point: createHints({ db, nowSec }) → { tally, current }.
import { tagFrom } from './wish-states.js';
import { DAY_SEC } from './time.js';

const KIND = 'hint';
/** Counters kept by the gateway (keys in quota and in the answer) */
export const HINT_KINDS = ['throttle', 'scan_error', 'throttle_account', 'virus', 'heavy_fetch'];
/**
 * Hint counters on a database.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number }} ctx
 * @returns {{ tally: (kind: string) => void, current: () => Record<string, number> }}
 */
export function createHints({ db, nowSec }) {
  return {
    /** Count an incident; an error while doing so (disk full) must never disturb the request. */
    tally(kind) {
      if (!HINT_KINDS.includes(kind)) return;
      try {
        db.prepare('INSERT INTO quota (kind, key, day, value) VALUES (?, ?, ?, 1) ON CONFLICT (kind, key, day) DO UPDATE SET value = value + 1')
          .run(KIND, kind, tagFrom(nowSec()));
      } catch { /* counters are dispensable: on a full disk or a locked database the request stays untouched */ }
    },
    /** Counters of today and yesterday, per kind. */
    current() {
      const now = nowSec();
      const days = [tagFrom(now), tagFrom(now - DAY_SEC)];
      /** @type {Record<string, number>} */
      const out = {};
      for (const kind of HINT_KINDS) {
        const z = db.prepare('SELECT COALESCE(SUM(value), 0) AS n FROM quota WHERE kind = ? AND key = ? AND day IN (?, ?)').get(KIND, kind, days[0], days[1]);
        out[kind] = Number(z?.n) || 0;
      }
      return out;
    },
  };
}
