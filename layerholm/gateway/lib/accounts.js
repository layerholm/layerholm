// Guest accounts of the gateway: redeem an invitation, sign in, change the password, delete the account yourself (concept 7.2).
// Entry: createAccounts({ db, nowSec, sessions, throttle }). Errors go out as RequestError with a short text;
// "Wrong name or password" and "account locked/expired/unknown" look the same to the guest (no hint about accounts).
import crypto from 'node:crypto';
import { createLog } from './log.js';
import { inTransaction, newId, writeEvent, accountChanged, walClear } from './helpers.js';
import { hashPassword, hashPasswordAsync, passwordMatchesAsync } from './password-hash.js';
import { createPasswordGate } from './password-gate.js';
import { passwordDefects } from './password.js';
import { bytesRemove, accountRemove } from './account-remove.js';
import { accountUsable, tokenHash } from './sessions.js';
import { RequestError } from './sync.js';
import { backupCodeRedeem, checkTotp } from './totp.js';
import { PASSWORD_MAX, passwordText, accessRules, factorSetup, weakFromOutside } from './access-rules.js';
import { createResetRedeem } from './reset-redeem.js';
import { createTwoFactor } from './two-factor.js';
import { resetOn } from './reset-links.js';
import { DAY_SEC } from './time.js';
import { cutText } from './cut-text.js';

const PASSWORD_CHANGE_MAX = 5;
const PASSWORD_CHANGE_WINDOW_SEC = 600;
const INVITATION_ID_PLACES = 16;
const WRONG = 'Name oder Passwort stimmt nicht.';
const LINK_INVALID = 'Der Link gilt nicht mehr. Frag bei der Werkstatt nach.';
const TOKEN_MAX = 200;
// Without a second factor nobody gets in from outside: it is set up under "Mein Konto" from the home network, or with a reset link of the workshop
const FACTOR_HOME = 'Von außen geht es nur mit Zwei-Faktor-Anmeldung. Die richtest du im Heimnetz unter „Mein Konto“ ein. ';
const FACTOR_RESET_ON = `${FACTOR_HOME}Oder bitte die Werkstatt um einen neuen Link zum Zurücksetzen.`;
const FACTOR_RESET_OFF = `${FACTOR_HOME}Oder bitte die Werkstatt um einen neuen Link. Dafür muss sie „Zugang zurücksetzen“ einschalten.`;
const ACCOUNT_LOCKED = 'Dein Konto ist gesperrt. Frag bei der Werkstatt nach.';
const ACCOUNT_EXPIRED = 'Dein Konto ist abgelaufen. Frag bei der Werkstatt nach.';

/**
 * Name for comparison: Unicode-normalized (NFC, "é" as one character or as e plus accent is the same name) and lower case (f3d3-07).
 * @param {unknown} name
 * @returns {string}
 */
export function smallName(name) {
  return String(name).normalize('NFC').toLowerCase();
}

/**
 * Why an account cannot be used (to be shown only after the right password).
 * @param {{ status: string, expires_at: number|null, permanent: number }} k
 * @param {number} now seconds
 * @returns {'locked'|'expired'|null}
 */
function accountReason(k, now) {
  if (k.status !== 'active') return 'locked';
  return accountUsable(/** @type {any} */ (k), now) ? null : 'expired';
}

/** Hash for names that do not exist: the check takes equally long and gives nothing away. */
const STUBS_HASH = hashPassword(crypto.randomBytes(8).toString('hex'));

/**
 * Check account and input: password (and the code if needed) must match.
 * @param {Record<string, any>} k account row
 * @param {{ code: unknown }} e
 * @param {{ requireTotp: boolean, strictWithoutTotp: boolean, reset?: boolean }} rules reset: the workshop can send a reset link
 * @returns {{ mfa: boolean, totpLast: number|null, hashes: string[]|null }}
 * @throws {RequestError} 401/403
 */
function secondFactor(k, e, rules) {
  if (!k.totp_secret) {
    if (rules.requireTotp) throw new RequestError(403, rules.reset ? FACTOR_RESET_ON : FACTOR_RESET_OFF);
    if (rules.strictWithoutTotp && !k.strong_password) throw new RequestError(403, 'Von außen braucht dein Konto ein starkes Passwort. Ändere es im Heimnetz.');
    return { mfa: false, totpLast: null, hashes: null };
  }
  if (!e.code) throw new RequestError(401, 'Trage den Code aus der Authenticator-App ein.', { code_needed: true });
  const step = checkTotp(k.totp_secret, String(e.code), Number(k.totp_last) || 0);
  if (step) return { mfa: true, totpLast: step, hashes: null };
  const rest = backupCodeRedeem(JSON.parse(k.recovery_hashes), String(e.code));
  if (!rest) throw new RequestError(401, 'Der Code stimmt nicht.', { code_needed: true });
  return { mfa: true, totpLast: null, hashes: rest };
}

/**
 * Create the account in the database and mark the invitation as used; reports the event to the app. If the invitation has an account duration (account_days),
 * the account expires at the earliest from redemption (f11-1, D13): duration from now instead of from the day of the invitation.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} now seconds
 * @param {Record<string, any>} inviteRow row of the invitation
 * @param {{ password: string, passHash: string, factor: any }} k Password (for the strength), finished hash, second factor
 * @returns {string} ID of the new account
 * @throws {RequestError} 404 if the invitation has been used in the meantime
 */
function accountCreate(db, now, inviteRow, { password, passHash, factor }) {
  const id = newId();
  const days = Number(db.prepare('SELECT days FROM invitation_duration WHERE token_hash = ?').get(inviteRow.token_hash)?.days) || 0;
  const flow = !inviteRow.permanent && days ? now + days * DAY_SEC : inviteRow.account_expires_at;
  inTransaction(db, () => {
    // the hash ran asynchronously: another request must not have used the invitation in the meantime
    if (db.prepare('SELECT used_at FROM invitations WHERE token_hash = ?').get(inviteRow.token_hash)?.used_at !== null) throw new RequestError(404, LINK_INVALID);
    db.prepare(`INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, strong_password, totp_secret, totp_last, recovery_hashes, expires_at, permanent,
      created_at, last_login)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, inviteRow.ext_id, inviteRow.name, smallName(inviteRow.name), passHash,
      passwordDefects(password, [inviteRow.name]).length ? 0 : 1, factor ? factor.secret : null, factor ? factor.step : null,
      JSON.stringify(factor ? factor.codes.hashes : []), flow, inviteRow.permanent, now, now); // the invitation signs the guest in right away: this is their first login (l12-9)
    db.prepare('UPDATE invitations SET used_at = ? WHERE token_hash = ?').run(now, inviteRow.token_hash);
    writeEvent(db, 'account_created', { account_id: id, ext_id: inviteRow.ext_id, expires_at: inviteRow.permanent ? null : flow }, now);
  });
  return id;
}

/**
 * Account functions on a database.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number, sessions: ReturnType<typeof import('./sessions.js').createSessions>,
 *   throttle: ReturnType<typeof import('./throttle.js').createThrottle>, log?: ReturnType<typeof createLog>, filesFolder?: string|null }} ctx
 *   filesFolder: where the file bytes live (they go with the account, a11a-4)
 * @returns {{ checkInvitation: (token: string, address: string) => { name: string }, redeemInvitation: (a: any) => Promise<any>, signIn: (a: any) => Promise<any>,
 *   checkReset: ReturnType<typeof createResetRedeem>['checkReset'], redeemReset: ReturnType<typeof createResetRedeem>['redeemReset'],
 *   factorState: ReturnType<typeof createTwoFactor>['factorState'], factorStart: ReturnType<typeof createTwoFactor>['factorStart'],
 *   factorConfirm: ReturnType<typeof createTwoFactor>['factorConfirm'], factorOff: ReturnType<typeof createTwoFactor>['factorOff'],
 *   factorCodes: ReturnType<typeof createTwoFactor>['factorCodes'],
 *   changePassword: (account: any, oldPassword: unknown, newPassword: unknown, outside?: boolean) => Promise<{ others: number }>,
 *   deleteSelf: (account: any, password: unknown) => Promise<void> }}
 */
export function createAccounts({ db, nowSec, sessions, throttle, log = createLog(), filesFolder = null }) {
  /** Password checks run asynchronously and only a few at a time (a11a-1, D14). */
  const gate = createPasswordGate();
  /** When did an account last change its password or second factor (seconds, in memory only)? Throttles the flood of events to the app. */
  /** @type {Map<string, number[]>} */
  const change = new Map();
  /** Limit of changes per account: throws 429 when used up, otherwise returns the booking of this change. */
  const spendChange = (/** @type {string} */ key, what = 'die Zwei-Faktor-Anmeldung') => {
    const now = nowSec();
    const earlier = (change.get(key) || []).filter((z) => now - z < PASSWORD_CHANGE_WINDOW_SEC);
    if (earlier.length >= PASSWORD_CHANGE_MAX) throw new RequestError(429, `Du hast ${what} gerade oft geändert. Versuche es in ein paar Minuten noch einmal.`);
    return () => { change.set(key, [...earlier, now]); };
  };
  /** Short identifier of an invitation for the throttle (no token in the counters' memory, never in the log). */
  const invitationId = (/** @type {unknown} */ token) => crypto.createHash('sha256').update(String(token).slice(0, TOKEN_MAX)).digest('hex').slice(0, INVITATION_ID_PLACES);
  /** Invitation for the token if it is still valid; otherwise always the same error. */
  const invitation = (/** @type {unknown} */ token) => {
    const z = typeof token === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(token)
      ? db.prepare('SELECT * FROM invitations WHERE token_hash = ?').get(tokenHash(token)) : null;
    if (!z || !z.active || z.used_at !== null || Number(z.valid_until) <= nowSec()) throw new RequestError(404, LINK_INVALID);
    return z;
  };

  /** Read an invitation under the throttle: blocked senders are turned away, failed attempts counted and logged. */
  const invitationThrottled = (/** @type {unknown} */ token, /** @type {string} */ address, /** @type {string} */ step) => {
    const id = invitationId(token);
    if (throttle.invitationBlocked(id, address)) {
      log('invitation_blocked', { address });
      throw new RequestError(429, 'Zu viele Versuche. Versuche es später noch einmal.');
    }
    try { return invitation(token); } catch (e) {
      throttle.invitationFailure(id, address);
      log('invitation_failed', { address, step });
      throw e;
    }
  };

  return {
    ...createResetRedeem({ db, nowSec, sessions, throttle, log, gate, idOf: invitationId }),
    ...createTwoFactor({ db, nowSec, sessions, throttle, log, gate, currentFactor: secondFactor, spendChange }),
    /** Name from the invitation (for the greeting). */
    checkInvitation(token, address) {
      return { name: String(invitationThrottled(token, address, 'view').name) };
    },

    /** Create an account from an invitation and sign in; returns name, backup codes and session token. */
    async redeemInvitation(a) {
      const { address, outside } = a;
      const inviteRow = invitationThrottled(a.token, address, 'redeem');
      const rules = accessRules(db, outside);
      const password = passwordText(a.password);
      const factor = factorSetup(a.secret, a.code, rules);
      const defects = passwordDefects(password, [String(inviteRow.name)]);
      weakFromOutside(outside, factor, rules, defects);
      let id;
      const passHash = await gate(`einl:${invitationId(a.token)}`, () => hashPasswordAsync(password));
      try { id = accountCreate(db, nowSec(), inviteRow, { password, passHash, factor }); } catch (e) {
        if (/UNIQUE/.test(String(e.message))) throw new RequestError(409, 'Der Name ist schon vergeben. Frag bei der Werkstatt nach.');
        throw e;
      }
      log('account_created', { address, ext_id: inviteRow.ext_id, 'outside': outside ? 1 : 0, 'two_factor': factor ? 1 : 0 });
      return { name: inviteRow.name, recovery: factor ? factor.recovery : null, token: sessions.create(id, outside, Boolean(factor)) };
    },

    /** Sign in with name, password and (if set up) code; the reply is the same for every error. */
    async signIn(a) {
      const { address, outside } = a;
      const name = typeof a.name === 'string' ? cutText(a.name.trim(), PASSWORD_MAX) : '';
      if (throttle.isBlocked(name, address)) {
        log('login_blocked', { address });
        throw new RequestError(429, 'Zu viele Versuche. Versuche es in 15 Minuten noch einmal.');
      }
      const k = db.prepare('SELECT * FROM accounts WHERE name_lower = ?').get(smallName(name));
      const matches = await gate(`name:${smallName(name)}`, () => passwordMatchesAsync(typeof a.password === 'string' ? a.password : '', k ? String(k.pass_hash) : STUBS_HASH));
      if (!k || !matches || !accountUsable(/** @type {any} */ (k), nowSec())) {
        throttle.failure(name, address);
        // Only someone who knows the right password learns the reason (so the reply does not reveal which names exist)
        const code = k && matches ? accountReason(/** @type {any} */ (k), nowSec()) : null;
        log('login_failed', { address, account: k ? 'known' : 'unknown', ext_id: k ? k.ext_id : '-',
          reason: k && matches ? 'account_unusable' : 'password' });
        throw code ? new RequestError(401, code === 'locked' ? ACCOUNT_LOCKED : ACCOUNT_EXPIRED, { error_code: code }) : new RequestError(401, WRONG);
      }
      const f = loginFactor(k, a, () => ({ ...accessRules(db, outside), reset: resetOn(db) }), throttle, log);
      throttle.success(name, address);
      db.prepare('UPDATE accounts SET last_login = ?, totp_last = COALESCE(?, totp_last), recovery_hashes = COALESCE(?, recovery_hashes) WHERE id = ?')
        .run(nowSec(), f.totpLast, f.hashes ? JSON.stringify(f.hashes) : null, k.id);
      if (f.hashes) accountChanged(db, k, nowSec()); // the used backup code must not count again after a rebuild from the app
      log('login_ok', { address, ext_id: k.ext_id, 'outside': outside ? 1 : 0, 'two_factor': f.mfa ? 1 : 0 });
      return { name: k.name, token: sessions.create(String(k.id), outside, f.mfa) };
    },

    /** Change your own password (old password needed); other sessions end, the app learns of it for the capsule. */
    async changePassword(account, old, fresh, outside = false) {
      const k = db.prepare('SELECT * FROM accounts WHERE id = ?').get(account.kid);
      checkAccountThrottle(throttle, account.kid);
      if (!k || !await gate(`id:${account.kid}`, () => passwordMatchesAsync(typeof old === 'string' ? old : '', String(k.pass_hash)))) {
        throttle.accountFailure(String(account.kid));
        throw new RequestError(401, 'Das bisherige Passwort stimmt nicht.');
      }
      throttle.accountSuccess(String(account.kid));
      const text = passwordText(fresh), defects = passwordDefects(text, [String(k.name)]);
      weakFromOutside(outside, k.totp_secret, accessRules(db, outside), defects); // the guest would lock themselves out on the way
      const newHash = await gate(`id:${account.kid}`, () => hashPasswordAsync(text));
      const now = nowSec();
      const book = spendChange(String(k.id), 'das Passwort');
      inTransaction(db, () => {
        db.prepare('UPDATE accounts SET pass_hash = ?, strong_password = ? WHERE id = ?').run(newHash, defects.length ? 0 : 1, k.id);
        accountChanged(db, k, now);
      });
      book();
      const other = sessions.endAll(String(k.id), account.token_hash);
      log('password_changed', { ext_id: k.ext_id, other_sessions: other });
      return { others: other };
    },

    /** Delete the account on your own request (with password); the app then deletes its part. */
    async deleteSelf(account, password) {
      const k = db.prepare('SELECT * FROM accounts WHERE id = ?').get(account.kid);
      checkAccountThrottle(throttle, account.kid);
      if (!k || !await gate(`id:${account.kid}`, () => passwordMatchesAsync(typeof password === 'string' ? password : '', String(k.pass_hash)))) {
        throttle.accountFailure(String(account.kid));
        throw new RequestError(401, 'Das Passwort stimmt nicht.');
      }
      // everything of the guest gone at once (a11a-4): files with bytes, wishes, messages, addresses in the log; the counters go to the app (deletion log)
      const way = inTransaction(db, () => {
        const w = accountRemove(db, Number(k.ext_id));
        writeEvent(db, 'account_deleted', { ext_id: k.ext_id, self: true, name: k.name, counters: w.counters }, nowSec());
        return w;
      });
      bytesRemove(filesFolder, way.fileIds);
      walClear(db);
      log('account_deleted', { ext_id: k.ext_id, self: 1 });
    },
  };
}

/**
 * Throttle password checks of a signed-in account: same lock as at sign-in (a11a-1).
 * @param {ReturnType<typeof import('./throttle.js').createThrottle>} throttle
 * @param {string} kid
 * @returns {void}
 * @throws {RequestError} 429
 */
function checkAccountThrottle(throttle, kid) {
  if (throttle.accountBlocked(String(kid))) throw new RequestError(429, 'Zu viele Versuche. Versuche es in 15 Minuten noch einmal.');
}

/**
 * Count and log a refusal after the right password.
 * @param {RequestError} e
 * @param {{ a: any, ext_id: unknown, throttle: ReturnType<typeof import('./throttle.js').createThrottle>,
 *   log: (kind: string, fields?: Record<string, unknown>) => void }} own
 * @returns {void}
 */
function countRefusal(e, { a, ext_id, throttle, log }) {
  if (e.status === 401 && !a.code) throttle.halfway(String(a.name), a.address);
  else throttle.failure(String(a.name), a.address);
  log('login_failed', { address: a.address, ext_id, reason: e.status === 401 ? 'code' : 'access_kind', password: 'right' });
}

/**
 * What a sign-in needs after the right password: the access kind and the second factor. Every refusal here tells the sender that the password was
 * right, so it counts for the throttle: a 403 like a wrong password, the question for the code only for this name from this address (the
 * sign-in that follows resets it, and nobody can lock out another sender with it).
 * @param {Record<string, any>} k account row
 * @param {any} a request of the sign-in (name, code, address)
 * @param {() => { requireTotp: boolean, strictWithoutTotp: boolean, reset: boolean }} rules rules of the access kind (throws 403 if nothing is allowed)
 * @param {ReturnType<typeof import('./throttle.js').createThrottle>} throttle
 * @param {(kind: string, fields?: Record<string, unknown>) => void} log
 * @returns {ReturnType<typeof secondFactor>}
 */
function loginFactor(k, a, rules, throttle, log) {
  a = { ...a, name: typeof a.name === 'string' ? cutText(a.name.trim(), PASSWORD_MAX) : '' };
  try { return secondFactor(k, a, rules()); } catch (e) {
    if (e instanceof RequestError) countRefusal(e, { a, ext_id: k.ext_id, throttle, log });
    throw e;
  }
}
