// Imprint and privacy statement of the workshop (only if the app reports "guests are customers too"). The app sends both texts with the command settings_set;
// the gateway checks them strictly (text only, limited length, no control characters except line break and tab) and shows them as plain text (never as HTML).
// Entry: legalTextsSet(db, command), legalTextsRead(db).
import { setting, setSetting } from './helpers.js';
import { RequestError } from './sync.js';

/** Maximum number of characters per text (same value as LEGAL_MAX in the app) */
export const LEGAL_MAX = 8000;
/** Control characters that do not belong in a text: C0 (except tab and line break), C1, line/paragraph separators and direction controls (they distort the display) */
const CONTROL_CHARS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const FIELDS = /** @type {const} */ ({ imprint: 'legal_imprint', privacy_policy: 'legal_privacy' });

/**
 * Check a text: text only, not longer than LEGAL_MAX, no control characters (no direction controls either) except line break and tab; line ends become \n.
 * @param {unknown} v Value from the command
 * @param {string} name Field name for the message
 * @returns {string} text
 * @throws {RequestError} 400
 */
function legalTextCheck(v, name) {
  if (typeof v !== 'string') throw new RequestError(400, `Feld ${name} ungültig (Text erwartet).`);
  if (v.length > LEGAL_MAX) throw new RequestError(400, `Feld ${name} ist zu lang (höchstens ${LEGAL_MAX} Zeichen).`);
  const t = v.replace(/\r\n?/g, '\n');
  if (CONTROL_CHARS.test(t)) throw new RequestError(400, `Feld ${name} ungültig (Steuerzeichen).`);
  return t.trim();
}

/**
 * Take over the switch and texts from settings_set.
 * Without the field guests_are_customers (an older app sends it under its old name, see wire9.tsv) nothing changes. "false" deletes both texts.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {any} b command
 * @returns {void}
 * @throws {RequestError} 400
 */
export function legalTextsSet(db, b) {
  if (b.guests_are_customers === undefined) {
    if (b.imprint !== undefined || b.privacy_policy !== undefined) throw new RequestError(400, 'Texte gehören nur zusammen mit guests_are_customers.');
    return;
  }
  if (typeof b.guests_are_customers !== 'boolean') throw new RequestError(400, 'Feld guests_are_customers ungültig (true oder false).');
  /** @type {Array<[string, string]>} */
  const fresh = [];
  for (const [field, key] of Object.entries(FIELDS)) {
    if (!b.guests_are_customers) fresh.push([key, '']);
    else if (b[field] !== undefined) fresh.push([key, legalTextCheck(b[field], field === 'imprint' ? 'imprint' : 'privacy_policy')]);
  }
  setSetting(db, 'guests_are_customers', b.guests_are_customers ? '1' : '0');
  for (const [k, v] of fresh) setSetting(db, k, v);
}

/**
 * What the gateway shows publicly: empty unless the switch is on.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {{ customers: boolean, imprint: string, privacy_statement: string }}
 */
export function legalTextsRead(db) {
  const customers = setting(db, 'guests_are_customers', '0') === '1';
  return { customers, imprint: customers ? setting(db, FIELDS.imprint, '') : '', privacy_statement: customers ? setting(db, FIELDS.privacy_policy, '') :
    '' };
}
