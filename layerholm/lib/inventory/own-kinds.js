// Own kinds of spools ("Reserve", "For customers"): an extra tick under „Nur für“ of a storage location (locations.custom_kinds, a comma list
// of ids) and one choice per spool (spools.custom_kind). Linked by id, never by name, so a comma in a name does no harm and renaming changes
// nothing else. An id of a deleted kind may remain in a restored row: the app ignores it and a later restore of the kind brings it back to life.
// Table own_kinds: lib/db/schema.js; rules of the suggestion: public/locations.js.
import { HttpError } from '../http/http-error.js';
import { cutText } from '../../shared/cut-text.js';
import { plainText } from '../util/importer.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {{ table: string, col: string, id: number, value: number, list?: boolean }} Relink */

export const OWN_KIND_NAME_MAX = 30;
/** The fixed ticks under „Nur für“ (public/locations.js): an own kind must not look like one of them */
const FIXED_TICKS = ['neue Rollen', 'neue Rollen, auch Refills', 'angebrochene Rollen', 'neue Refills', 'Proben'];

/** The ids of a stored or sent comma list. @param {unknown} value @returns {number[]} */
export const kindIds = (value) => [...new Set(String(value ?? '').split(',').map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))].sort((a, b) => a - b);

/** Does the kind exist? @param {Db} db @param {unknown} id @returns {boolean} */
const kindExists = (db, id) => !!db.prepare('SELECT 1 FROM own_kinds WHERE id = ?').get(Number(id) || 0);

/** Id of the kind with this name, ignoring case; 0 if there is none. @param {Db} db @param {string} name @param {number} [except] @returns {number} */
const kindNamed = (db, name, except = 0) => Number(db.prepare('SELECT id FROM own_kinds WHERE namekey(name) = namekey(?) AND id <> ?').get(name, except)?.id || 0);

/** Is the name the one of a fixed tick? @param {Db} db @param {string} name @returns {boolean} */
const isFixedTick = (db, name) => FIXED_TICKS.some((word) => db.prepare('SELECT namekey(?) = namekey(?) AS same').get(word, name)?.same);

/**
 * A kind to be created or renamed: a name of its own, not too long.
 * @param {Db} db
 * @param {Record<string, any>} body
 * @param {number} [id] the kind being renamed
 * @returns {Record<string, any>} body with the trimmed name
 * @throws {HttpError} 400 without a usable name, 409 if the name is taken
 */
export function checkedKind(db, body, id = 0) {
  if (id && !('name' in body)) return body;
  const name = String(body.name ?? '').replace(/\s+/g, ' ').trim();
  if (!name) throw new HttpError(400, 'Name fehlt');
  if ([...name].length > OWN_KIND_NAME_MAX) throw new HttpError(400, `Der Name darf höchstens ${OWN_KIND_NAME_MAX} Zeichen lang sein`);
  if (isFixedTick(db, name)) throw new HttpError(400, 'So heißt schon ein fester Haken bei „Nur für“');
  if (kindNamed(db, name, id)) throw new HttpError(409, 'Diese Art gibt es schon');
  return { ...body, name };
}

/** Storage location: of the ticked own kinds only those that exist. @param {Db} db @param {Record<string, any>} body @returns {Record<string, any>} */
export function withKnownKinds(db, body) {
  if (!('custom_kinds' in body)) return body;
  return { ...body, custom_kinds: kindIds(body.custom_kinds).filter((id) => kindExists(db, id)).join(',') };
}

/**
 * Spool: the chosen kind, null for none. A new spool drops a kind that is gone (a copied line may still name it); a change that newly names one is
 * refused, so that a choice on a stale page does not disappear without a word.
 * @param {Db} db
 * @param {Record<string, any>} body
 * @param {Record<string, any>|null} [stored] the spool before the change, null when creating
 * @returns {Record<string, any>}
 * @throws {HttpError} 400
 */
export function withSpoolKind(db, body, stored = null) {
  if (!('custom_kind' in body)) return body;
  if (Number.isNaN(Number(body.custom_kind ?? 0))) return body; // no number: the check of the table refuses it with a sentence
  const id = Number(body.custom_kind) || 0;
  if (!id || kindExists(db, id)) return { ...body, custom_kind: id || null };
  if (stored && Number(stored.custom_kind) !== id) throw new HttpError(400, 'Diese eigene Art gibt es nicht mehr. Lade die Seite neu');
  return { ...body, custom_kind: stored ? id : null };
}

/** The kind for a step back: null if it is gone meanwhile. @param {Db} db @param {unknown} id @returns {number|null} */
export const knownKind = (db, id) => (kindExists(db, id) ? Number(id) : null);

/**
 * Take a kind off all spools and places before it is deleted.
 * @param {Db} db
 * @param {number} id
 * @returns {Relink[]} what the trash attaches again on restore
 */
export function detachOwnKind(db, id) {
  const spools = db.prepare('SELECT id FROM spools WHERE custom_kind = ?').all(id);
  db.prepare('UPDATE spools SET custom_kind = NULL WHERE custom_kind = ?').run(id);
  const wanted = db.prepare('SELECT id FROM shopping WHERE custom_kind = ?').all(id);
  db.prepare('UPDATE shopping SET custom_kind = NULL WHERE custom_kind = ?').run(id);
  const places = db.prepare("SELECT id, custom_kinds FROM locations WHERE custom_kinds <> ''").all().filter((p) => kindIds(p.custom_kinds).includes(id));
  const update = db.prepare('UPDATE locations SET custom_kinds = ? WHERE id = ?');
  for (const p of places) update.run(kindIds(p.custom_kinds).filter((k) => k !== id).join(','), p.id);
  return [...spools.map((s) => ({ table: 'spools', col: 'custom_kind', id: Number(s.id), value: id })),
    ...wanted.map((s) => ({ table: 'shopping', col: 'custom_kind', id: Number(s.id), value: id })),
    ...places.map((p) => ({ table: 'locations', col: 'custom_kinds', id: Number(p.id), value: id, list: true }))];
}

/** Put a restored kind back into the list of a place. @param {Db} db @param {Relink} link @returns {void} */
export function relinkKindList(db, { id, value }) {
  const row = db.prepare('SELECT custom_kinds FROM locations WHERE id = ?').get(id);
  if (row) db.prepare('UPDATE locations SET custom_kinds = ? WHERE id = ?').run(kindIds(`${row.custom_kinds ?? ''},${value}`).join(','), id);
}

/**
 * Import: the kind with this name, created if there is none; null for an empty name or the name of a fixed tick.
 * @param {Db} db
 * @param {unknown} given
 * @param {{ id: number, name: string }[]} created receives a new kind
 * @returns {number|null}
 */
export function ensureKind(db, given, created) {
  const name = cutText(plainText(given).replace(/\s+/g, ' ').trim(), OWN_KIND_NAME_MAX).trim();
  if (!name || isFixedTick(db, name)) return null;
  const found = kindNamed(db, name);
  if (found) return found;
  const id = Number(db.prepare('INSERT INTO own_kinds (name) VALUES (?)').run(name).lastInsertRowid);
  created.push({ id, name });
  return id;
}
