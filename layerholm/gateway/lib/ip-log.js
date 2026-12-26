// Log of logins with the internet address (c2d2-03). In the service log (journald) the address appears only shortened; without a retention limit
// it could be read there indefinitely. The full address is kept here in gateway.db and deleted after "ip_days" (setting, default 7)
// (lib/core/cleanup.js). Entry point: createIpLog({ db, nowSec }) → (kind, fields) => void; shortenAddress for the line in the service log.
import { setting } from './helpers.js';
import { shortenAddress } from './ip-shorten.js';
import { DAY_SEC } from './time.js';

/** Default retention of the addresses in days (setting ip_days) */
export const IP_DAYS_STANDARD = 7;
const MINUTE_SEC = 60;
/** Maximum entries per minute: whoever floods the gateway with requests does not fill the database (and spares the flash memory). */
const PER_MINUTE_MAX = 60;
/** Maximum entries in total. */
const TOTAL_MAX = 20000;
const ADDRESS_MAX = 64;
export { shortenAddress };
/** Events stored with the full address (login and invitation; rejected raw requests stay only shortened in the service log). */
export const IP_KINDS = new Set(['login_ok', 'login_failed', 'login_blocked', 'invitation_blocked',
  'invitation_failed', 'account_created', 'throttle_hit']);

/** Successful events have their own slots per minute. */
const OK_KINDS = new Set(['login_ok', 'account_created']);

/**
 * Store for the log with the full address.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number }} ctx
 * @returns {(kind: string, fields: Record<string, unknown>) => void}
 */
export function createIpLog({ db, nowSec }) {
  let minute = -1;
  /** Slots per minute and class: a flood of failed logins must not push out the successful logins (s12d3-5). */
  const counters = { ok: 0, other: 0 };
  return (kind, fields) => {
    if (!IP_KINDS.has(kind) || !fields.address) return;
    const now = nowSec();
    const thisMinute = Math.floor(now / MINUTE_SEC);
    if (thisMinute !== minute) { minute = thisMinute; counters.ok = 0; counters.other = 0; }
    const bucket = OK_KINDS.has(kind) ? 'ok' : 'other';
    if (++counters[bucket] > PER_MINUTE_MAX) return;
    try {
      const ext = fields.ext_id === null || fields.ext_id === undefined ? Number.NaN : Number(fields.ext_id);
      db.prepare('INSERT INTO ip_log (time, kind, address, ext_id) VALUES (?, ?, ?, ?)')
        .run(now, kind, String(fields.address).slice(0, ADDRESS_MAX), Number.isSafeInteger(ext) ? ext : null);
      db.prepare('DELETE FROM ip_log WHERE id <= (SELECT MAX(id) FROM ip_log) - ?').run(TOTAL_MAX);
    } catch { /* the log must never make a login fail */ }
  };
}

/**
 * Delete entries that are older than the retention.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} nowSec
 * @returns {number} deleted entries
 */
export function roomsIpLog(db, nowSec) {
  const days = Math.min(Number(setting(db, 'ip_days', '')) || IP_DAYS_STANDARD, IP_DAYS_STANDARD); // never longer than 7 days, even with an older value
  return Number(db.prepare('DELETE FROM ip_log WHERE time < ?').run(nowSec - days * DAY_SEC).changes);
}
