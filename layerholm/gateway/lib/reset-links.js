// Reset links of the gateway (feature "reset access"): a guest who lost his password or his authenticator gets a one-time link from the owner and
// sets a new password (and a new second factor) with it. Table reset_links, commands of the app, switch, clean-up. The redeeming is in reset-redeem.js.
// Rules: only the hash of the token is stored (the app makes the token, like with an invitation); a link is valid for at most 24 hours and works once; a new link
// of a guest ends his older unused links; blocking or deleting the account, the emergency lock and switching the feature off end the open links. A reset link is
// a row of its own table, never an invitation: the two can not be mixed up by a token.
// Entry: RESET_SCHEMA (created at every start, IF NOT EXISTS; no schema step, so the previous gateway still opens the file and just ignores the table),
// createResetCommands(db, nowSec, log) → { access_reset_create, access_reset_revoke, access_reset_set }, resetOn(db), resetLinksEnd(db, extId), resetLinksEndAll(db).
import { setting, setSetting } from './helpers.js';
import { RequestError } from './sync.js';
import { DAY_SEC } from './time.js';

/** Table of the reset links. No foreign key: the rename of the tables by db-names.js must not touch it. */
export const RESET_SCHEMA = `
CREATE TABLE IF NOT EXISTS reset_links (
  token_hash TEXT PRIMARY KEY, ext_id INTEGER NOT NULL, valid_until INTEGER NOT NULL, created_at INTEGER NOT NULL, created_by TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, used_at INTEGER
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS reset_links_ext ON reset_links (ext_id);
`;

const FEATURE_KEY = 'feature_reset';
/** A link lives at most 24 hours; the gateway allows a little more for a clock that differs by a few minutes. */
const LINK_MAX_SEC = DAY_SEC + 3600;
const HASH_FORM = /^[0-9a-f]{64}$/;
const NAME_MAX = 60;
const INT_MAX = 4102444800;

/**
 * Is the feature switched on in the gateway? The app tells it with the command access_reset_set; without a message it is off.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {boolean}
 */
export function resetOn(db) {
  return setting(db, FEATURE_KEY, '0') === '1';
}

/**
 * End the open reset links of one guest.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} extId number of the guest in the app
 * @returns {number} how many links ended
 */
export function resetLinksEnd(db, extId) {
  return Number(db.prepare('UPDATE reset_links SET active = 0 WHERE ext_id = ? AND used_at IS NULL AND active = 1').run(extId).changes);
}

/**
 * End every open reset link (emergency lock, feature off).
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {number} how many links ended
 */
export function resetLinksEndAll(db) {
  return Number(db.prepare('UPDATE reset_links SET active = 0 WHERE used_at IS NULL AND active = 1').run().changes);
}

/**
 * Whole number in a range from a command field.
 * @param {unknown} v
 * @param {string} name
 * @returns {number}
 * @throws {RequestError} 400
 */
function wholeNumber(v, name) {
  if (!Number.isInteger(v) || /** @type {number} */ (v) < 0 || /** @type {number} */ (v) > INT_MAX) throw new RequestError(400, `Feld ${name} ungültig.`);
  return /** @type {number} */ (v);
}

/**
 * Check the fields of the create command.
 * @param {any} b command
 * @param {number} now seconds
 * @returns {{ hash: string, extId: number, until: number, by: string }}
 * @throws {RequestError} 400
 */
function createFields(b, now) {
  if (typeof b.token_hash !== 'string' || !HASH_FORM.test(b.token_hash)) throw new RequestError(400, 'Feld token_hash ungültig.');
  const until = wholeNumber(b.until, 'until');
  if (until <= now || until > now + LINK_MAX_SEC) throw new RequestError(400, 'Feld until ungültig (höchstens 24 Stunden).');
  const by = b.created_by === undefined ? '' : b.created_by;
  if (typeof by !== 'string' || by.length > NAME_MAX || /\p{Cc}/u.test(by)) throw new RequestError(400, 'Feld created_by ungültig.');
  return { hash: b.token_hash, extId: wholeNumber(b.ext_id, 'ext_id'), until, by: by.trim() };
}

/**
 * Commands of the app for the reset links (they run inside the transaction of 'befehl()').
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {() => number} nowSec
 * @param {(kind: string, fields?: Record<string, unknown>) => void} [log] line of the gateway log (no token, no secret)
 * @returns {Record<string, (b: any) => Record<string, unknown>>}
 */
export function createResetCommands(db, nowSec, log = () => {}) {
  return {
    /** Switch the feature on or off; off ends every open link. */
    access_reset_set(b) {
      if (typeof b.enabled !== 'boolean') throw new RequestError(400, 'Feld enabled ungültig (true oder false).');
      setSetting(db, FEATURE_KEY, b.enabled ? '1' : '0');
      if (!b.enabled) resetLinksEndAll(db);
      return { enabled: b.enabled };
    },
    /** New reset link for a guest with an account that works; the older unused links of this guest end in the same step. */
    access_reset_create(b) {
      const now = nowSec();
      const f = createFields(b, now);
      if (!resetOn(db)) throw new RequestError(409, 'Das Zurücksetzen ist in der Pforte nicht eingeschaltet.');
      if (setting(db, 'emergency_lock', '0') === '1') throw new RequestError(409, 'Die Pforte ist gesperrt.');
      const account = db.prepare('SELECT status FROM accounts WHERE ext_id = ?').all(f.extId);
      if (account.length !== 1 || account[0].status !== 'active') throw new RequestError(409, 'Dieses Konto gibt es in der Pforte nicht oder es ist gesperrt.');
      resetLinksEnd(db, f.extId);
      const r = db.prepare('INSERT OR IGNORE INTO reset_links (token_hash, ext_id, valid_until, created_at, created_by) VALUES (?, ?, ?, ?, ?)')
        .run(f.hash, f.extId, f.until, now, f.by);
      if (!r.changes) throw new RequestError(409, 'Diesen Link gibt es schon.');
      log('access_link_created', { ext_id: f.extId, created_by: f.by, until: f.until });
      return { created: 1 };
    },
    /** Take back the open reset link of a guest. */
    access_reset_revoke(b) {
      const extId = wholeNumber(b.ext_id, 'ext_id');
      const n = resetLinksEnd(db, extId);
      if (n) log('access_link_withdrawn', { ext_id: extId });
      return { revoked: n };
    },
  };
}
