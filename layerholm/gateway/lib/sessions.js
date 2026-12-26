// Guest sessions (SEC-7): random token in the cookie, only a SHA-256 in the database. Hard end (valid_until, Q5), outside
// additionally an idle limit. Every check asks the account status and the expiry of the account period anew - so a lock takes effect immediately and locally.
// Entry point: createSessions({ db, nowSec }).
import crypto from 'node:crypto';
import { DAY_SEC } from './time.js';

const HOUR_SEC = 3600;
const INSIDE_SEC = 7 * DAY_SEC;
const OUTSIDE_SEC = 12 * HOUR_SEC;
const OUTSIDE_IDLE_SEC = 2 * HOUR_SEC;
const TOKEN_BYTES = 32;
const TOUCH_SEC = 300;

/** an account has at most this many sessions; the oldest one drops out (a11a-1) */
const SESSIONS_PER_ACCOUNT = 10;

/**
 * SHA-256 of a token as hex.
 * @param {string} token
 * @returns {string}
 */
export function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Is the account usable right now (active and not expired)?
 * @param {{ status: string, expires_at: number|null, permanent: number }} account
 * @param {number} now
 * @returns {boolean}
 */
export function accountUsable(account, now) {
  if (account.status !== 'active') return false;
  return Boolean(account.permanent) || account.expires_at === null || Number(account.expires_at) > now;
}

/**
 * Session management on the database.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number }} ctx
 * @returns {{ create: (accountId: string, outside: boolean, mfa: boolean) => string, verify: (token: string, outside: boolean, quiet?: boolean) => any,
 *   end: (token: string) => void, endAll: (accountId: string, keep?: string) => number }}
 */
export function createSessions({ db, nowSec }) {
  const insert = db.prepare('INSERT INTO sessions (token_hash, account_id, created_at, last_seen, valid_until, outside, mfa) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const search = db.prepare(`SELECT s.*, k.id AS kid, k.name, k.status, k.expires_at, k.permanent, k.totp_secret
    FROM sessions s JOIN accounts k ON k.id = s.account_id WHERE s.token_hash = ?`);
  const remove = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const touch = db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?');
  return {
    /** New session; returns the token for the cookie. */
    create(accountId, outside, mfa) {
      const now = nowSec();
      db.prepare('DELETE FROM sessions WHERE valid_until < ?').run(now);
      db.prepare(`DELETE FROM sessions WHERE account_id = ? AND token_hash NOT IN
        (SELECT token_hash FROM sessions WHERE account_id = ? ORDER BY created_at DESC, token_hash LIMIT ?)`).run(accountId, accountId, SESSIONS_PER_ACCOUNT - 1);
      const token = crypto.randomBytes(TOKEN_BYTES).toString('hex');
      insert.run(tokenHash(token), accountId, now, now, now + (outside ? OUTSIDE_SEC : INSIDE_SEC), outside ? 1 : 0, mfa ? 1 : 0);
      return token;
    },
    /** Session with its account if it is valid; otherwise null (expired sessions are deleted). "quiet" (background poll of the page) does not keep it awake. */
    verify(token, outside, quiet = false) {
      const h = tokenHash(token);
      const s = search.get(h);
      if (!s) return null;
      const now = nowSec();
      const idle = s.outside && now - Number(s.last_seen) > OUTSIDE_IDLE_SEC;
      if (now > Number(s.valid_until) || idle || !accountUsable(/** @type {any} */ (s), now) || (outside && !s.outside)) {
        remove.run(h);
        return null;
      }
      if (!quiet && now - Number(s.last_seen) > TOUCH_SEC) touch.run(now, h);
      return s;
    },
    /** End a session (log out). */
    end(token) {
      remove.run(tokenHash(token));
    },
    /** End all sessions of an account (except the one with the hash "keep", e.g. the own one on a password change); returns the count. */
    endAll(accountId, keep = '') {
      return Number(db.prepare('DELETE FROM sessions WHERE account_id = ? AND token_hash <> ?').run(accountId, keep).changes);
    },
  };
}
