// Two-factor sign-in of a signed-in guest ("Mein Konto"): state, set up or move to another device, switch off, new backup codes.
// Nothing changes at the account until the code of the new key is confirmed: the new secret waits in memory only, bound to the session that gave
// the password (10 minutes). The app learns of every change like of a new password (event account_changed, it refreshes its capsule).
// Entry: createTwoFactor({ db, nowSec, sessions, throttle, log, gate, currentFactor, spendChange }).
import { inTransaction, accountChanged, setting } from './helpers.js';
import { passwordMatchesAsync } from './password-hash.js';
import { factorDemand, factorSetup } from './access-rules.js';
import { newSecret, newBackupCodes, otpAddress } from './totp.js';
import { qrMatrix } from './qr.js';
import { RequestError } from './sync.js';

const PENDING_SEC = 600;
const QUIET_ZONE = 4;
const BLOCKED = 'Zu viele Versuche. Versuche es in 15 Minuten noch einmal.';
const START_AGAIN = 'Die Einrichtung ist abgelaufen. Fang bitte noch einmal an.';
const NOT_SET_UP = 'Die Zwei-Faktor-Anmeldung ist nicht eingerichtet.';
const OFF_REQUIRED = 'Die Werkstatt verlangt die Zwei-Faktor-Anmeldung für unterwegs. Darum kannst du sie nicht ausschalten. Auf ein anderes Gerät wechseln kannst du trotzdem.';
const OFF_WEAK = 'Ohne Zwei-Faktor-Anmeldung brauchst du unterwegs ein starkes Passwort. Ändere zuerst oben dein Passwort: mindestens 12 Zeichen mit '
  + 'Groß- und Kleinbuchstaben, Ziffer und Sonderzeichen, ohne deinen Namen und ohne einfache Wörter. Danach kannst du sie ausschalten.';

/**
 * The otpauth address as a QR code (SVG), for scanning with another device; a long name is left out so that the code stays small enough.
 * @param {string} secret
 * @param {string} name
 * @returns {string}
 */
function qrImage(secret, name) {
  let matrix;
  try { matrix = qrMatrix(otpAddress(secret, name)); } catch { matrix = qrMatrix(otpAddress(secret, '')); }
  const box = matrix.length + 2 * QUIET_ZONE;
  const dark = matrix.flatMap((row, y) => row.map((on, x) => (on ? `M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z` : ''))).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" shape-rendering="crispEdges">`
    + `<rect width="100%" height="100%" fill="#fff"/><path d="${dark}" fill="#000"/></svg>`;
}

/**
 * Why the guest must not switch the second factor off ('' = may): the workshop asks for it, or the password alone would not let them in from outside.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Record<string, any>} k account row
 * @returns {string}
 */
function offRefused(db, k) {
  if (factorDemand(db, false).second_factor_outside) return OFF_REQUIRED;
  const strictOutside = setting(db, 'from_outside', '0') === '1' && setting(db, 'protection', 'two_factor') === 'strong_password';
  return strictOutside && !k.strong_password ? OFF_WEAK : '';
}

/**
 * Password and (if a second factor is set up) a current code or backup code of the signed-in account. A right code counts once. Wrong codes
 * have a counter of their own: a right password must not reset it.
 * @param {any} ctx db, nowSec, throttle, gate, currentFactor
 * @param {any} account session
 * @param {{ password: unknown, code: unknown }} e
 * @returns {Promise<Record<string, any>>} account row
 * @throws {RequestError} 401/429
 */
async function proveOwner({ db, nowSec, throttle, gate, currentFactor }, account, { password, code }) {
  const kid = String(account.kid), codes = `code:${kid}`;
  /** The account as it is now. */
  const read = () => db.prepare('SELECT * FROM accounts WHERE id = ?').get(kid);
  /** 429 once passwords or codes were wrong too often. */
  const blocked = () => { if (throttle.accountBlocked(kid) || throttle.accountBlocked(codes)) throw new RequestError(429, BLOCKED); };
  blocked();
  const before = read();
  if (!before || !await gate(`id:${kid}`, () => passwordMatchesAsync(typeof password === 'string' ? password : '', String(before.pass_hash)))) {
    throttle.accountFailure(kid);
    throw new RequestError(401, 'Das Passwort stimmt nicht.');
  }
  blocked(); // from here on nothing waits: parallel requests cannot try more codes or use one code twice
  const k = read();
  if (!k) throw new RequestError(401, 'Bitte anmelden.');
  if (k.totp_secret && useCode(db, throttle, codes, k, () => currentFactor(k, { code }, {}), Boolean(code))) accountChanged(db, k, nowSec());
  throttle.accountSuccess(kid);
  return k;
}

/**
 * Check the current code and mark it as used.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {any} throttle
 * @param {string} counter key of the wrong codes
 * @param {Record<string, any>} k account row
 * @param {() => { totpLast: number|null, hashes: string[]|null }} check throws if the code is wrong or missing
 * @param {boolean} given a code came with the request (only then a failure counts)
 * @returns {boolean} a backup code was used up: the app must learn of it, or it counts again after a rebuild
 */
function useCode(db, throttle, counter, k, check, given) {
  let used;
  try { used = check(); } catch (e) {
    if (given) throttle.accountFailure(counter);
    throw e;
  }
  db.prepare('UPDATE accounts SET totp_last = COALESCE(?, totp_last), recovery_hashes = COALESCE(?, recovery_hashes) WHERE id = ?')
    .run(used.totpLast, used.hashes ? JSON.stringify(used.hashes) : null, k.id);
  throttle.accountSuccess(counter);
  return Boolean(used.hashes);
}

/**
 * Write the new second factor (or none), and tell the app; all other sessions end, the own one gets the new mark.
 * @param {any} ctx db, nowSec, sessions, log
 * @param {any} account session
 * @param {Record<string, any>} k account row
 * @param {{ secret: string|null, step: number|null, hashes: string[] }} f
 * @returns {number} ended sessions
 */
function writeFactor({ db, nowSec, sessions }, account, k, f) {
  return inTransaction(db, () => {
    db.prepare('UPDATE accounts SET totp_secret = ?, totp_last = ?, recovery_hashes = ? WHERE id = ?').run(f.secret, f.step, JSON.stringify(f.hashes), k.id);
    db.prepare('UPDATE sessions SET mfa = ? WHERE token_hash = ?').run(f.secret ? 1 : 0, account.token_hash);
    const others = sessions.endAll(String(k.id), account.token_hash);
    accountChanged(db, k, nowSec());
    return others;
  });
}

/**
 * Second factor of signed-in guests.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number, sessions: ReturnType<typeof import('./sessions.js').createSessions>,
 *   throttle: ReturnType<typeof import('./throttle.js').createThrottle>, log: (kind: string, fields?: Record<string, unknown>) => void,
 *   gate: <T>(key: string, f: () => Promise<T>) => Promise<T>,
 *   currentFactor: (k: any, e: { code: unknown }, rules: any) => { totpLast: number|null, hashes: string[]|null },
 *   spendChange: (key: string) => () => void }} ctx currentFactor: the code check of the sign-in; spendChange: limit of changes per account
 *   (throws 429, returns the booking of this change)
 * @returns {{ factorState: (account: any) => { set_up: boolean, recovery_left: number, off_refused: string },
 *   factorStart: (account: any, password: unknown, code: unknown) => Promise<{ secret: string, uri: string, qr: string }>,
 *   factorConfirm: (account: any, code: unknown) => { recovery: string[], others_signed_out: number },
 *   factorOff: (account: any, password: unknown, code: unknown) => Promise<{ others_signed_out: number }>,
 *   factorCodes: (account: any, password: unknown, code: unknown) => Promise<{ recovery: string[] }> }}
 */
export function createTwoFactor(ctx) {
  const { db, nowSec, throttle, log, spendChange } = ctx;
  /** New keys that wait for their first code, by session. @type {Map<string, { secret: string, base: string, until: number }>} */
  const pending = new Map();
  /** Account of the session. */
  const row = (/** @type {any} */ account) => /** @type {Record<string, any>} */ (db.prepare('SELECT * FROM accounts WHERE id = ?').get(account.kid));
  /** What the pending key was made for: a change of password or second factor in between ends it. */
  const baseOf = (/** @type {Record<string, any>} */ k) => `${k.pass_hash}|${k.totp_secret}`;
  return {
    /** Set up or not, backup codes left, and why it cannot be switched off. */
    factorState(account) {
      const k = row(account);
      return { set_up: Boolean(k.totp_secret), recovery_left: k.totp_secret ? JSON.parse(k.recovery_hashes).length : 0,
        off_refused: k.totp_secret ? offRefused(db, k) : '' };
    },
    /** Password (and current code): a new key that waits for its first code. */
    async factorStart(account, password, code) {
      const k = await proveOwner(ctx, account, { password, code });
      for (const [key, p] of pending) if (p.until <= nowSec()) pending.delete(key);
      const secret = newSecret();
      pending.set(account.token_hash, { secret, base: baseOf(row(account)), until: nowSec() + PENDING_SEC });
      return { secret, uri: otpAddress(secret, String(k.name)), qr: qrImage(secret, String(k.name)) };
    },
    /** First code of the new key: only now the account changes. */
    factorConfirm(account, code) {
      const counter = `code:${account.kid}`, k = row(account), p = pending.get(account.token_hash);
      if (throttle.accountBlocked(counter)) throw new RequestError(429, BLOCKED);
      if (!p || p.until <= nowSec() || p.base !== baseOf(k)) throw new RequestError(409, START_AGAIN);
      let factor;
      try { factor = factorSetup(p.secret, String(code ?? ''), { requireTotp: true }); } catch (e) {
        throttle.accountFailure(counter);
        throw e;
      }
      const book = spendChange(`factor:${k.id}`);
      const { step, codes } = /** @type {NonNullable<typeof factor>} */ (factor);
      const others = writeFactor(ctx, account, k, { secret: p.secret, step, hashes: codes.hashes });
      book();
      pending.delete(account.token_hash);
      log(k.totp_secret ? 'two_factor_moved' : 'two_factor_set_up', { ext_id: k.ext_id, other_sessions: others });
      return { recovery: codes.plaintext, others_signed_out: others };
    },
    /** Switch the second factor off (not when the workshop or the protection level needs it). */
    async factorOff(account, password, code) {
      const first = row(account);
      if (!first.totp_secret) throw new RequestError(409, NOT_SET_UP);
      if (offRefused(db, first)) throw new RequestError(403, offRefused(db, first));
      const book = spendChange(`factor:${account.kid}`);
      const k = await proveOwner(ctx, account, { password, code });
      if (offRefused(db, k)) throw new RequestError(403, offRefused(db, k)); // the settings may have changed while the password was checked
      const others = writeFactor(ctx, account, k, { secret: null, step: null, hashes: [] });
      book();
      log('two_factor_off', { ext_id: k.ext_id, other_sessions: others });
      return { others_signed_out: others };
    },
    /** New backup codes; the old ones end. */
    async factorCodes(account, password, code) {
      if (!row(account).totp_secret) throw new RequestError(409, NOT_SET_UP);
      const book = spendChange(`factor:${account.kid}`);
      const k = await proveOwner(ctx, account, { password, code });
      if (!k.totp_secret) throw new RequestError(409, NOT_SET_UP);
      const fresh = newBackupCodes();
      inTransaction(db, () => {
        db.prepare('UPDATE accounts SET recovery_hashes = ? WHERE id = ?').run(JSON.stringify(fresh.hashes), k.id);
        accountChanged(db, k, nowSec());
      });
      book();
      log('recovery_codes_renewed', { ext_id: k.ext_id });
      return { recovery: fresh.plaintext };
    },
  };
}
