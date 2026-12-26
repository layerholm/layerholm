// Rules that decide how a guest may set up an account: the invitation (accounts.js) and the reset link (reset-redeem.js) use the same ones.
// Entry: passwordText(p), accessRules(db, outside), factorDemand(db, outside), factorSetup(a, rules), weakFromOutside(a, factor, rules, defects).
import { setting } from './helpers.js';
import { RequestError } from './sync.js';
import { SECRET_FORM, newBackupCodes, checkTotp } from './totp.js';

/** Shortest password the gateway accepts (the live rules of the page ask for more) */
export const PASSWORD_MIN = 12;
/** Longest password (the hash input is bounded) */
export const PASSWORD_MAX = 200;
const ONLY_HOME_NETWORK = 'Die Anmeldung ist im Moment nur im Heimnetz möglich.';
/** The same refusal when the gateway cannot tell the home network (Docker, add-on): the guest may well be at home */
const NOT_OPEN_HERE = 'Die Anmeldung ist hier im Moment nicht freigeschaltet, auch nicht im WLAN zu Hause. Sag der Person Bescheid, die dich eingeladen hat.';

/**
 * The refusal "only in the home network" for a gateway that cannot tell the home network; every other error stays as it is.
 * @param {unknown} error
 * @returns {unknown}
 */
export function forUnknownHome(error) {
  return error instanceof RequestError && error.message === ONLY_HOME_NETWORK ? new RequestError(403, NOT_OPEN_HERE) : error;
}

/**
 * Password as text with an allowed length.
 * @param {unknown} p
 * @returns {string}
 * @throws {RequestError} 400
 */
export function passwordText(p) {
  if (typeof p !== 'string' || p.length < PASSWORD_MIN) throw new RequestError(400, `Passwort: mindestens ${PASSWORD_MIN} Zeichen.`);
  if (p.length > PASSWORD_MAX) throw new RequestError(400, `Passwort: höchstens ${PASSWORD_MAX} Zeichen.`);
  return p;
}

/**
 * Rules for the access kind: from outside only once allowed, and depending on the protection level with a second factor or a strong password.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {boolean} outside
 * @returns {{ requireTotp: boolean, strictWithoutTotp: boolean }}
 * @throws {RequestError} 403 when nothing is allowed from outside
 */
export function accessRules(db, outside) {
  if (!outside) return { requireTotp: false, strictWithoutTotp: false };
  if (setting(db, 'from_outside', '0') !== '1') throw new RequestError(403, ONLY_HOME_NETWORK);
  const level = setting(db, 'protection', 'two_factor');
  return { requireTotp: level === 'two_factor', strictWithoutTotp: level === 'strong_password' };
}

/**
 * What the pages of the invitation and the reset link say about the second factor: a must for this sender now, or for signing in from outside later.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {boolean} outside
 * @returns {{ second_factor_required: boolean, second_factor_outside: boolean }}
 */
export function factorDemand(db, outside) {
  const later = setting(db, 'from_outside', '0') === '1' && setting(db, 'protection', 'two_factor') === 'two_factor';
  return { second_factor_required: outside && later, second_factor_outside: later };
}

/**
 * Check the second factor when creating an account (secret and first code belong together);
 * without both only if the access kind does not require it.
 * @param {unknown} secret Secret of the second factor (empty if none is set)
 * @param {unknown} code first code from the app
 * @param {{ requireTotp: boolean }} rules
 * @returns {{ secret: string, step: number, codes: ReturnType<typeof newBackupCodes>, recovery: string[] }|null} recovery: the backup codes in plain text
 * @throws {RequestError} 400
 */
export function factorSetup(secret, code, rules) {
  if (!code && !secret) {
    if (rules.requireTotp) throw new RequestError(400, 'Von außen geht es nur mit Zwei-Faktor-Anmeldung. Trage den Code ein.');
    return null;
  }
  // f2d2-1: a secret in the wrong form would make the app reject the capsule on import (it requires the same form)
  if (typeof secret !== 'string' || !SECRET_FORM.test(secret)) throw new RequestError(400,
    'Das Geheimnis für den Code hat keine gültige Form. Lade die Seite neu und versuche es noch einmal.');
  const step = checkTotp(secret, String(code), 0);
  if (!step) throw new RequestError(400, 'Der Code stimmt nicht. Prüfe die Uhrzeit am Handy, warte auf einen neuen Code und versuche es noch einmal.');
  const codes = newBackupCodes();
  return { secret, step, codes, recovery: codes.plaintext };
}

/**
 * From outside without a second factor and with the level "strong password" the password must meet all rules.
 * @param {boolean} outside
 * @param {unknown} factor result of factorSetup
 * @param {{ requireTotp: boolean, strictWithoutTotp: boolean }} rules
 * @param {string[]} defects Defects of the password (passwordDefects)
 * @returns {void}
 * @throws {RequestError} 400
 */
export function weakFromOutside(outside, factor, rules, defects) {
  if (outside && !factor && !rules.requireTotp && rules.strictWithoutTotp && defects.length) {
    throw new RequestError(400, `Das Passwort ist für den Zugriff von außen zu schwach. Es fehlt: ${defects.join(', ')}`);
  }
}
