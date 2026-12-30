// Wish that the workshop enters for a guest (command wish_for_guest; the switch guest_gateway_wish_for lives in the app, the gateway has none).
// The gateway makes the wish of the guest account the way the guest form does (wishes.js createWithin: same checks, limits, form id, images);
// the event wish_new then brings it to the app through the normal import: one row per wish, found by the reference, no copy after reconcile or rebuild.
// The mark the guest sees ("entered by the workshop") is a row in workshop_wishes, a photo the workshop uploads is noted in workshop_images (not in the
// guest's waiting photos or limit until it is attached): no foreign key, no schema step, orphans go in cleanup.js.
// The command wish_mark_workshop sets the mark again after a rebuild (wishes.entered_by_workshop). Only an active, unexpired guest account, no emergency lock.
// Entry: ENTERED_MARKS_SCHEMA, marksClean(db), STAFF_IMAGE, guestAccountFor(db, extId, now), createWishForGuestCommands({ db, nowSec, wishes, log }).
import { emergencyLocked } from './emergency.js';
import { RequestError } from './sync.js';
import { refForm } from './wish-input.js';

/** Tables of the marks. No foreign key (the rename of the tables by db-names.js must not touch them); a row without its wish or photo is removed by the clean-up. */
export const ENTERED_MARKS_SCHEMA = `
CREATE TABLE IF NOT EXISTS workshop_wishes (wish_ref TEXT PRIMARY KEY, created_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS workshop_images (image_id TEXT PRIMARY KEY) WITHOUT ROWID;
`;

/** Condition on a row of guest_images: the workshop uploaded it (WHERE clause, used with and without NOT). */
export const STAFF_IMAGE = 'EXISTS (SELECT 1 FROM workshop_images WHERE image_id = guest_images.id)';

const NAME_MAX = 60;
const INT_MAX = 4102444800;
const REQUEST_ID_FORM = /^[0-9a-f]{8,32}$/;
const MARK_REFS_MAX = 20;

/**
 * Remove the marks of wishes and photos that are gone (clean-up).
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {number} how many rows went
 */
export function marksClean(db) {
  db.exec('DELETE FROM workshop_images WHERE image_id NOT IN (SELECT id FROM guest_images)');
  return Number(db.prepare('DELETE FROM workshop_wishes WHERE wish_ref NOT IN (SELECT ref FROM wishes)').run().changes);
}

/**
 * The guest account with this number in the app, if there is exactly one and it may get a wish: active, not expired, no emergency lock.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {unknown} extId number of the guest in the app
 * @param {number} now seconds
 * @returns {{ kid: string }}
 * @throws {RequestError} 400/409
 */
export function guestAccountFor(db, extId, now) {
  if (!Number.isInteger(extId) || /** @type {number} */ (extId) < 0 || /** @type {number} */ (extId) > INT_MAX) throw new RequestError(400, 'Feld ext_id ungültig.');
  if (emergencyLocked(db)) throw new RequestError(409, 'Der Gast-Zugang ist gesperrt.');
  const accounts = db.prepare('SELECT id, status, expires_at, permanent FROM accounts WHERE ext_id = ?').all(/** @type {number} */ (extId));
  if (accounts.length !== 1) throw new RequestError(409, 'Dieses Konto gibt es im Gast-Zugang nicht.');
  const [k] = accounts;
  if (k.status !== 'active') throw new RequestError(409, 'Dieses Konto ist gesperrt.');
  if (!k.permanent && k.expires_at !== null && Number(k.expires_at) < now) throw new RequestError(409, 'Dieses Konto ist abgelaufen.');
  return { kid: String(k.id) };
}

/**
 * Name of the person who entered the wish: optional, short, no control characters.
 * @param {unknown} v
 * @returns {string}
 * @throws {RequestError} 400
 */
function byField(v) {
  if (v === undefined) return '';
  if (typeof v !== 'string' || v.length > NAME_MAX || /\p{Cc}/u.test(v)) throw new RequestError(400, 'Feld created_by ungültig.');
  return v.trim();
}

/**
 * The fields of the command in the form of the guest form (the same check as for a guest follows in wishFields).
 * @param {any} b command
 * @returns {Record<string, unknown>}
 * @throws {RequestError} 400
 */
function guestForm(b) {
  if (typeof b.request_id !== 'string' || !REQUEST_ID_FORM.test(b.request_id)) throw new RequestError(400, 'Feld request_id ungültig.');
  // the keys of the guest form are German; as strings, so the stock of German property names (tools/german-all.mjs) does not grow
  return { 'title': b.title, link: b.link, 'colors': b.colors, material: b.material, 'quantity': b.quantity, 'note': b.note, purpose: b.purpose, wanted_by: b.wanted_by,
    images: b.image_ids, request_id: b.request_id };
}

/**
 * The references of a command that marks wishes: a list of 1 to 20 well-formed wish references.
 * @param {unknown} v
 * @returns {string[]}
 * @throws {RequestError} 400
 */
function markRefs(v) {
  if (!Array.isArray(v) || v.length < 1 || v.length > MARK_REFS_MAX || !v.every((r) => refForm(r))) throw new RequestError(400, 'Feld refs ungültig.');
  return /** @type {string[]} */ (v);
}

/**
 * Command of the app (it runs inside the transaction of 'befehl()').
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number, wishes: { createWithin: (account: any, body: unknown) => { ref: string } },
 *   log?: (kind: string, fields?: Record<string, unknown>) => void }} ctx log: one line without contents (guest number, reference; no names)
 * @returns {Record<string, (b: any) => Record<string, unknown>>}
 */
export function createWishForGuestCommands({ db, nowSec, wishes, log = () => {} }) {
  return {
    /** Make a wish of the guest account; an image id must belong to this guest and be loose (wishes.js checks it); the same form id twice gives the same wish. */
    wish_for_guest(b) {
      const now = nowSec();
      byField(b.created_by); // still checked, but not logged: account names do not belong in the journal
      const form = guestForm(b);
      const account = guestAccountFor(db, b.ext_id, now);
      const { ref } = wishes.createWithin(account, form);
      db.prepare('INSERT OR IGNORE INTO workshop_wishes (wish_ref, created_at) VALUES (?, ?)').run(ref, now);
      log('wish_for_guest', { ext_id: b.ext_id, ref });
      return { ref };
    },
    /**
     * Put the mark "entered by the workshop" back on wishes (the app sends it after a rebuild of the gateway, because it keeps the mark itself).
     * Only wishes that exist get it; a wish that has it already stays as it is (the same command twice changes nothing).
     */
    wish_mark_workshop(b) {
      const now = nowSec();
      const insert = db.prepare('INSERT OR IGNORE INTO workshop_wishes (wish_ref, created_at) SELECT ref, ? FROM wishes WHERE ref = ?');
      let marked = 0;
      for (const ref of markRefs(b.refs)) marked += Number(insert.run(now, ref).changes);
      log('wish_note', { refs: marked });
      return { marked };
    },
  };
}
