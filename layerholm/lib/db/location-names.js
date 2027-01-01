// A storage location is referred to by its name, and copies of the name lie in several places: rolls, the history of the
// stocktaking, drafts, the recycle bin and the states an "undo" holds. A rename takes every one of them along.
import { nameKey } from '../util/name-key.js';

/** @typedef {import('../core/types.js').Db} Db */

/** Columns that hold the name of a storage location */
const COLUMNS = ['spools.location', 'spools.prev_location', 'hotends.location', 'parts.location', 'empty_spools.location', 'accessory_stock.location',
  'label_map.location', 'inventories.location', 'loc_sensors.location', 'humidity_log.location',
  'spool_moves.location'];
/** Keys that hold it inside stored JSON (drafts, recycle bin) */
const KEYS = ['location', 'prev_location'];

/** Does the database have this column? (tests work with a part of the tables) @param {Db} db @param {string} table @param {string} column @returns {boolean} */
const hasColumn = (db, table, column) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);

/**
 * A stored JSON value with the old name replaced; drafts that lie in it as text are opened too.
 * @param {any} value
 * @param {(name: string) => boolean} isOld
 * @param {string} newName
 * @returns {any}
 */
function renamedValue(value, isOld, newName) {
  if (Array.isArray(value)) return value.map((v) => renamedValue(v, isOld, newName));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => {
    if (KEYS.includes(key) && typeof v === 'string' && isOld(v)) return [key, newName];
    if (key === 'draft' && typeof v === 'string') return [key, renamedText(v, isOld, newName)];
    return [key, renamedValue(v, isOld, newName)];
  }));
}

/** As renamedValue for a JSON text; an unreadable one stays. @param {string} text @param {(name: string) => boolean} isOld @param {string} newName @returns {string} */
function renamedText(text, isOld, newName) {
  let value;
  try { value = JSON.parse(text); } catch { return text; /* not JSON: nothing to rename in it */ }
  const next = JSON.stringify(renamedValue(value, isOld, newName));
  return next === JSON.stringify(value) ? text : next;
}

/** Orders in the incoming list (their lines name a place). @param {Db} db @param {(name: string) => boolean} isOld @param {string} newName @returns {void} */
function renameInDrafts(db, isOld, newName) {
  if (!hasColumn(db, 'incoming', 'draft')) return;
  for (const row of db.prepare('SELECT id, draft FROM incoming WHERE draft IS NOT NULL').all()) {
    const next = renamedText(String(row.draft), isOld, newName);
    if (next !== row.draft) db.prepare('UPDATE incoming SET draft = ? WHERE id = ?').run(next, row.id);
  }
}

/**
 * Entries of the recycle bin, so that what comes back lies in the place under its new name.
 * @param {Db} db
 * @param {string} oldName
 * @param {(name: string) => boolean} isOld
 * @param {string} newName
 * @returns {void}
 */
function renameInTrash(db, oldName, isOld, newName) {
  if (!hasColumn(db, 'trash', 'data')) return;
  const tail = ` · ${oldName}`;
  for (const row of db.prepare('SELECT id, label, data FROM trash WHERE restored_at IS NULL').all()) {
    const data = renamedText(String(row.data), isOld, newName);
    if (data === row.data) continue;
    const label = String(row.label ?? '');
    db.prepare('UPDATE trash SET data = ?, label = ? WHERE id = ?').run(data, label.endsWith(tail) ? `${label.slice(0, -tail.length)} · ${newName}` : label, row.id);
  }
}

/**
 * Take every copy of the name of a storage location along.
 * @param {Db} db with the SQL function namekey
 * @param {string} oldName
 * @param {string} newName
 * @returns {void}
 */
export function renamePlaceCopies(db, oldName, newName) {
  // the list first: a write takes over the name standing there (place-spelling.js)
  db.prepare('UPDATE locations SET name = ? WHERE namekey(name) = namekey(?)').run(newName, oldName);
  for (const entry of COLUMNS) {
    const [table, column] = entry.split('.');
    // OR REPLACE: a sensor left over from an earlier place of the new name gives way
    if (hasColumn(db, table, column)) db.prepare(`UPDATE OR REPLACE ${table} SET ${column} = ? WHERE namekey(${column}) = namekey(?)`).run(newName, oldName);
  }
  /** Is this the old name? */
  const isOld = (/** @type {string} */ name) => nameKey(name) === nameKey(oldName);
  renameInDrafts(db, isOld, newName);
  renameInTrash(db, oldName, isOld, newName);
}

/**
 * A state that is kept to be written back later ("undo") also keeps the number of each place it names.
 * @template {Record<string, any>} T
 * @param {Db} db
 * @param {T} state
 * @returns {T}
 */
export function withPlaceNumbers(db, state) {
  /** @type {Record<string, any>} */
  const out = { ...state };
  for (const key of KEYS) {
    if (out[key]) out[`${key}_id`] = db.prepare('SELECT id FROM locations WHERE namekey(name) = namekey(?)').get(out[key])?.id ?? null;
  }
  return /** @type {T} */ (out);
}

/**
 * The kept state with the names its places have now; a place that is gone keeps the name, like the rolls lying there.
 * @template {Record<string, any>} T
 * @param {Db} db
 * @param {T} state
 * @returns {T}
 */
export function followPlaceNames(db, state) {
  /** @type {Record<string, any>} */
  const out = { ...state };
  for (const key of KEYS) {
    const id = Number(out[`${key}_id`]);
    const now = id ? db.prepare('SELECT name FROM locations WHERE id = ?').get(id) : null;
    if (now) out[key] = now.name;
  }
  return /** @type {T} */ (out);
}
