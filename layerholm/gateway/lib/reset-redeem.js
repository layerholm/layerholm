// Redeem a reset link (feature "reset access", table reset_links in reset-links.js): the guest sets a new password and, if the protection level
// asks for it from outside, a new second factor. Only here the old password, the old TOTP secret and the old recovery codes stop working and every session
// of the guest ends (before, the old access works unchanged). The account itself (name, wishes, messages, photos, files) stays.
// Rules like with the invitation: same password rules, same limits for wrong attempts (throttle.invitation*, shared with the invitations: wrong tokens count
// per link and sender and per sender), same access rules. A link works once, only for the guest it was made for, only while the account works.
// Entry: createResetRedeem({ db, nowSec, sessions, throttle, log, gate, idOf }) → { checkReset, redeemReset }.
import { writeEvent, inTransaction, accountChanged } from './helpers.js';
import { hashPasswordAsync } from './password-hash.js';
import { passwordDefects } from './password.js';
import { accountUsable, tokenHash } from './sessions.js';
import { RequestError } from './sync.js';
import { accessRules, passwordText, factorSetup, weakFromOutside } from './access-rules.js';
import { resetOn, resetLinksEnd } from './reset-links.js';

const LINK_INVALID = 'Der Link gilt nicht mehr. Frag bei der Werkstatt nach.';
const TOKEN_FORM = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * The link row and the account of the guest, if the link works now; otherwise always the same error (no hint what is wrong).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {unknown} token
 * @param {number} now seconds
 * @returns {{ link: Record<string, any>, account: Record<string, any> }}
 * @throws {RequestError} 404
 */
function workingLink(db, token, now) {
  const link = resetOn(db) && typeof token === 'string' && TOKEN_FORM.test(token)
    ? db.prepare('SELECT * FROM reset_links WHERE token_hash = ?').get(tokenHash(token)) : null;
  if (!link || !link.active || link.used_at !== null || Number(link.valid_until) <= now) throw new RequestError(404, LINK_INVALID);
  const accounts = db.prepare('SELECT * FROM accounts WHERE ext_id = ?').all(link.ext_id);
  if (accounts.length !== 1 || !accountUsable(/** @type {any} */ (accounts[0]), now)) throw new RequestError(404, LINK_INVALID);
  return { link, account: accounts[0] };
}

/**
 * Write the new access: password, second factor (or none), end all sessions, close the link, tell the app. All or nothing.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} now seconds
 * @param {{ link: Record<string, any>, account: Record<string, any> }} w
 * @param {{ passHash: string, strong: boolean, factor: any }} n
 * @returns {void}
 * @throws {RequestError} 404 if the link has been used or ended in the meantime
 */
function applyReset(db, now, w, n) {
  const { link, account } = w;
  inTransaction(db, () => {
    // the hash ran asynchronously: another request may have used the link meanwhile; the update is the one that decides
    const closed = db.prepare('UPDATE reset_links SET used_at = ?, active = 0 WHERE token_hash = ? AND used_at IS NULL AND active = 1 AND valid_until > ?')
      .run(now, link.token_hash, now);
    if (!closed.changes) throw new RequestError(404, LINK_INVALID);
    db.prepare(`UPDATE accounts SET pass_hash = ?, strong_password = ?, totp_secret = ?, totp_last = ?, recovery_hashes = ?, last_login = ? WHERE id = ?`)
      .run(n.passHash, n.strong ? 1 : 0, n.factor ? n.factor.secret : null, n.factor ? n.factor.step : null, JSON.stringify(n.factor ? n.factor.codes.hashes : []),
        now, account.id);
    db.prepare('DELETE FROM sessions WHERE account_id = ?').run(account.id);
    resetLinksEnd(db, Number(link.ext_id));
    accountChanged(db, account, now); // the app refreshes its encrypted capsule
    writeEvent(db, 'account_reset', { ext_id: account.ext_id, redeemed_at: now }, now);
  });
}

/**
 * Reset links on a database.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number, sessions: ReturnType<typeof import('./sessions.js').createSessions>,
 *   throttle: ReturnType<typeof import('./throttle.js').createThrottle>, log: (kind: string, fields?: Record<string, unknown>) => void,
 *   gate: <T>(key: string, f: () => Promise<T>) => Promise<T>, idOf: (token: unknown) => string }} ctx
 *   gate: the gate for password work (shared with the sign-in); idOf: short id of a token for the throttle (never the token itself)
 * @returns {{ checkReset: (token: string, address: string) => { name: string },
 *   redeemReset: (a: any) => Promise<{ name: string, recovery: string[]|null, token: string }> }}
 */
export function createResetRedeem({ db, nowSec, sessions, throttle, log, gate, idOf }) {
  /** Log line with the sender address (the address log stores kinds of ip-log.js with it; never the token). */
  const logIp = (/** @type {string} */ kind, /** @type {string} */ address, /** @type {object} */ extra = {}) => log(kind, { address, ...extra });
  /** Link under the throttle: blocked senders are turned away, wrong attempts are counted and logged; the key never equals the key of an invitation. */
  const throttled = (/** @type {unknown} */ token, /** @type {string} */ address, /** @type {string} */ step) => {
    const id = `r${idOf(token)}`;
    if (throttle.invitationBlocked(id, address)) {
      logIp('reset_blocked', address);
      throw new RequestError(429, 'Zu viele Versuche. Versuche es später noch einmal.');
    }
    try { return workingLink(db, token, nowSec()); } catch (e) {
      throttle.invitationFailure(id, address);
      logIp('reset_failed', address, { step });
      throw e;
    }
  };
  return {
    /** Name from the link (for the greeting). */
    checkReset(token, address) {
      return { name: String(throttled(token, address, 'view').account.name) };
    },
    /** Set the new access, end all sessions, sign the guest in; returns name, recovery codes (if a second factor was set) and the session token. */
    async redeemReset(a) {
      const { token, outside, address } = a;
      const w = throttled(token, address, 'redeem');
      const rules = accessRules(db, outside);
      const password = passwordText(a.password);
      const factor = factorSetup(a.secret, a.code, rules);
      const defects = passwordDefects(password, [String(w.account.name)]);
      weakFromOutside(outside, factor, rules, defects);
      const passHash = await gate(`reset:${idOf(token)}`, () => hashPasswordAsync(password));
      const now = nowSec();
      applyReset(db, now, w, { passHash, strong: !defects.length, factor });
      throttle.success(String(w.account.name), address);
      logIp('access_reset', address, { ext_id: w.account.ext_id, outside: outside ? 1 : 0, second_factor: factor ? 1 : 0,
        created_at: w.link.created_at, redeemed_at: now }); // no account name in the journal
      return { name: String(w.account.name), recovery: factor ? factor.recovery : null, token: sessions.create(String(w.account.id), outside, Boolean(factor)) };
    },
  };
}
