// Stored form of the setting `backup_encryption` (K1, NAMES_VERSION 9): the fields are English (`enabled`, `key`, `since`); the German fields (`an`,
// `schluessel`, `seit`) stay next to them as an echo. Reason: a previous version reads only the German fields. If it ran on a database with English
// fields alone, it would see no setting, call the encryption "open" and write the next backups in plain text, silently. With the echo it keeps
// reading "on" and writes with the same key. The English fields are the truth for this version; the echo is written with every save.
// An old version that saves the setting changes only the German fields (its own writes drop or keep the English ones). Both sets of fields that
// disagree therefore mean "the old version wrote last": the German fields win (reconcile). Nothing else is derived from the stored text.
// Not a secret by itself: `key` is the wrapped key material of lib/auth/encryption.js (public key, key wrapped with password and code); it never
// goes to the browser (lib/core/settings.js ADMIN_PARTS) and no password is stored.

import fs from 'node:fs';
import { keyOut, KeyUnusableError } from './encryption.js';
import { legacyUseNote } from '../core/legacy-use.js';

/** Name of the setting */
export const ENCRYPTION_SETTING = 'backup_encryption';
/** NAMES_VERSION whose update introduced the English fields */
export const ENCRYPTION_SINCE = 9;

/** English field → German field of the echo (data: lib/auth/legacy/backup-encryption.json) */
const ECHO_FILE = new URL('./legacy/backup-encryption.json', import.meta.url);
const ECHO = Object.freeze(/** @type {{ enabled: string, key: string, since: string }} */ (JSON.parse(fs.readFileSync(ECHO_FILE, 'utf8')).echo));
/** the six field names, new first */
const FIELDS = new Set([...Object.keys(ECHO), ...Object.values(ECHO)]);

/**
 * @typedef {object} EncryptionState
 * @property {boolean|undefined} enabled true = on, false = switched off on purpose, undefined = not decided (open)
 * @property {any} key wrapped key material (lib/auth/encryption.js 'KeyMaterial'), undefined without
 * @property {string|undefined} since time of switching on
 * @property {Record<string, unknown>} rest any other field, kept as it is
 */

/**
 * Parsed object of a stored value (JSON text or object).
 * @param {unknown} stored value of the setting
 * @returns {Record<string, any>|null} null: nothing stored, no object or no valid JSON
 */
function objectOf(stored) {
  let value = stored;
  if (typeof value === 'string') { try { value = JSON.parse(value); } catch { return null; /* unreadable: like no setting */ } }
  return value && typeof value === 'object' && !Array.isArray(value) ? /** @type {Record<string, any>} */ (value) : null;
}

/**
 * Do the English fields and their echo say the same?
 * @param {Record<string, any>} c stored object
 * @returns {boolean}
 */
function echoMatches(c) {
  return Object.entries(ECHO).every(([now, old]) => JSON.stringify(c[now]) === JSON.stringify(c[old]));
}

/**
 * The state a stored value stands for. Only English fields: English. Only German fields (stored before K1, or by a previous version): German.
 * Both, and the echo differs: a previous version wrote after this one, the German fields win.
 * @param {unknown} stored value of the setting (object or JSON text)
 * @returns {EncryptionState|null} null: no setting (the encryption is open)
 */
export function encryptionRead(stored) {
  const state = encryptionParse(stored);
  if (state?.german) legacyUseNote('read', `Sicherungs-Verschlüsselung: Felder ${Object.values(ECHO).join(', ')}`, Object.keys(ECHO).join(', '));
  return state && { enabled: state.enabled, key: state.key, since: state.since, rest: state.rest };
}

/**
 * Like encryptionRead, without counting, and with the flag whether the German fields were taken. The conversions (start, way back) use this one:
 * the start already reports them as renamed values.
 * @param {unknown} stored value of the setting (object or JSON text)
 * @returns {(EncryptionState & { german: boolean })|null}
 */
function encryptionParse(stored) {
  const c = objectOf(stored);
  if (!c) return null;
  const hasNew = typeof c.enabled === 'boolean', hasOld = typeof c[ECHO.enabled] === 'boolean';
  const german = hasOld && (!hasNew || !echoMatches(c));
  const rest = Object.fromEntries(Object.entries(c).filter(([name]) => !FIELDS.has(name)));
  const at = /** @type {Record<string, string>} */ (german ? ECHO : { enabled: 'enabled', key: 'key', since: 'since' });
  return { enabled: german || hasNew ? Boolean(c[at.enabled]) : undefined, key: c[at.key], since: c[at.since], rest, german };
}

/**
 * Stored object for a state: English fields first, then the echo. A field without a value is left out.
 * @param {{ enabled?: boolean, key?: any, since?: string, rest?: Record<string, unknown> }} state
 * @returns {Record<string, unknown>}
 */
export function encryptionStored({ enabled, key, since, rest = {} }) {
  const own = { enabled, key, since };
  const out = /** @type {Record<string, unknown>} */ ({ ...rest });
  for (const [now, value] of Object.entries(own)) if (value !== undefined) out[now] = value;
  for (const [now, old] of Object.entries(ECHO)) if (own[/** @type {'enabled'|'key'|'since'} */ (now)] !== undefined) out[old] = own[/** @type {'enabled'|'key'|'since'} */ (now)];
  return out;
}

/**
 * Stored object in the form of a previous version: German fields only (the way back, `--values-back`).
 * @param {unknown} stored value of the setting (object or JSON text)
 * @returns {Record<string, unknown>|null} null: nothing to convert
 */
export function encryptionOldForm(stored) {
  const state = encryptionParse(stored);
  if (!state) return null;
  const out = /** @type {Record<string, unknown>} */ ({ ...state.rest });
  for (const [now, old] of Object.entries(ECHO)) {
    const value = /** @type {any} */ (state)[now];
    if (value !== undefined) out[old] = value;
  }
  return out;
}

/**
 * Stored object in the form of this version: English fields with the echo. The text is the same on every call for the same state, so the check
 * "does the stored text differ" does not loop.
 * @param {unknown} stored value of the setting (object or JSON text)
 * @returns {Record<string, unknown>|null} null: nothing to convert
 */
export function encryptionNewForm(stored) {
  const state = encryptionParse(stored);
  return state ? encryptionStored(state) : null;
}

/**
 * Key material to write the backups with, or null (the encryption is off or open, or the key is unusable).
 * @param {unknown} stored value of the setting (object or JSON text)
 * @returns {import('./encryption.js').KeyMaterial|null}
 */
export function encryptionKey(stored) {
  const state = encryptionRead(stored);
  return state && state.enabled === true ? keyOut(state.key) : null;
}

/**
 * Is the stored text of the setting damaged (not empty, but no JSON object)? A damaged setting may hide a switched-on encryption, so it must not
 * count as "open".
 * @param {unknown} stored value of the setting (object or JSON text)
 * @returns {boolean}
 */
function storedDamaged(stored) {
  let value = stored;
  if (typeof value === 'string') {
    if (value.trim() === '') return false;
    try { value = JSON.parse(value); } catch { return true; /* unreadable text: may hide an enabled encryption */ }
  }
  return value !== null && value !== undefined && (typeof value !== 'object' || Array.isArray(value));
}

/**
 * Mode of the encryption as the stored value says it. `broken`: the encryption is switched on (or key material is there without a decision, or the
 * text is damaged), but there is no usable key. Writing a backup then must stop; it must never fall back to plain text.
 * @param {unknown} stored value of the setting (object or JSON text)
 * @returns {{ mode: 'on'|'off'|'open'|'broken', key: import('./encryption.js').KeyMaterial|null }}
 */
export function encryptionMode(stored) {
  if (storedDamaged(stored)) return { mode: 'broken', key: null };
  const state = encryptionRead(stored);
  if (!state) return { mode: 'open', key: null };
  if (state.enabled === false) return { mode: 'off', key: null };
  const key = keyOut(state.key);
  if (state.enabled === true) return key ? { mode: 'on', key } : { mode: 'broken', key: null };
  return state.key === undefined || state.key === null ? { mode: 'open', key: null } : { mode: 'broken', key: null };
}

/**
 * Key to write backups with. null = no encryption (off or open). Throws when the encryption is on but the key is unusable.
 * @param {unknown} stored value of the setting (object or JSON text)
 * @returns {import('./encryption.js').KeyMaterial|null}
 * @throws {KeyUnusableError}
 */
export function encryptionKeyForWriting(stored) {
  const { mode, key } = encryptionMode(stored);
  if (mode === 'broken') throw new KeyUnusableError();
  return key;
}
