// A spool that lies in the trash still gets the bookings of its prints: deleting a print with its filament or bringing it back changes the
// spool as it is stored in the trash entry, so that every order of deleting and bringing back ends with the same remainder.
import { newTableName, newColumnName } from './names-migration.js';
import { newValue } from './values-migration.js';

/** @typedef {import('../core/types.js').Db} Db */

/** What a booking may change on a spool */
const BOOKED = ['status', 'remaining_g', 'opened_at', 'emptied_at', 'location', 'prev_location', 'ams_unit_id', 'ams_slot', 'weigh_g'];

/** A row of an entry from before the names migration under today's names. @param {Record<string, any>} row @returns {Record<string, any>} */
const renamed = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => { const col = newColumnName('spools', k); return [col, newValue('spools', col, v)]; }));

/** The spool rows of a trash entry ([] for a broken one). @param {string} json @returns {any[]} */
function spoolRows(json) {
  try { return /** @type {any[]} */ (Object.entries(JSON.parse(json).rows || {}).find(([table]) => newTableName(table) === 'spools')?.[1] || []); }
  catch { return []; }
}

/** The spools that lie in the trash, under today's names. @param {Db} db @returns {Map<number, any>} id → row */
export function trashedSpools(db) {
  const entries = /** @type {any[]} */ (db.prepare('SELECT data FROM trash WHERE restored_at IS NULL ORDER BY id').all());
  return new Map(entries.flatMap((t) => spoolRows(t.data)).map((row) => [row.id, renamed(row)]));
}

/** The spools of the trash entries that match a condition. @param {Db} db @param {string} where @param {any[]} args @returns {number[]} */
export function spoolIdsInTrash(db, where, args) {
  const entries = /** @type {any[]} */ (db.prepare(`SELECT data FROM trash WHERE restored_at IS NULL AND ${where}`).all(...args));
  return entries.flatMap((t) => spoolRows(t.data)).map((row) => Number(row.id));
}

/** The trash entry that holds this spool. @param {Db} db @param {number} id @returns {{ entry: number, data: any, rows: any[], at: number }|null} */
function find(db, id) {
  for (const t of /** @type {any[]} */ (db.prepare('SELECT id, data FROM trash WHERE restored_at IS NULL ORDER BY id DESC').all())) {
    let data;
    try { data = JSON.parse(t.data); } catch { continue; } // broken: nothing to book there
    const rows = /** @type {any[]} */ (Object.entries(data.rows || {}).find(([table]) => newTableName(table) === 'spools')?.[1] || []);
    const at = rows.findIndex((r) => r.id === id);
    if (at >= 0) return { entry: t.id, data, rows, at };
  }
  return null;
}

/** Put the stored row into the table for the time of one booking; references to deleted records stay out. @param {Db} db @param {any} row */
function lay(db, row) {
  const have = new Set(db.prepare('PRAGMA table_info(spools)').all().map((c) => c.name));
  const record = Object.fromEntries(Object.entries(row).filter(([k]) => have.has(k)));
  for (const fk of /** @type {any[]} */ (db.prepare('PRAGMA foreign_key_list(spools)').all())) record[fk.from] = null;
  const keys = Object.keys(record);
  db.prepare(`INSERT INTO spools (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => record[k]));
}

/** Write what the booking changed back into the entry and take the row out again. @param {Db} db @param {NonNullable<ReturnType<typeof find>>} found @param {any} before */
function liftOff(db, found, before) {
  const id = found.rows[found.at].id, after = /** @type {any} */ (db.prepare('SELECT * FROM spools WHERE id = ?').get(id));
  for (const column of BOOKED) if (after[column] !== before[column]) found.rows[found.at][column] = after[column];
  db.prepare('DELETE FROM spools WHERE id = ?').run(id);
  db.prepare('UPDATE trash SET data = ? WHERE id = ?').run(JSON.stringify(found.data), found.entry);
}

/**
 * Run a booking on a spool, also when it lies in the trash (inside the caller's transaction). A spool that is gone for good: not run.
 * @template T
 * @param {Db} db
 * @param {number} id spool
 * @param {() => T} book reads and writes the spool in the table
 * @returns {T|undefined}
 */
export function withSpool(db, id, book) {
  if (db.prepare('SELECT 1 FROM spools WHERE id = ?').get(id)) return book();
  const found = find(db, id);
  if (!found) return undefined;
  found.rows[found.at] = renamed(found.rows[found.at]);
  lay(db, found.rows[found.at]);
  const before = db.prepare('SELECT * FROM spools WHERE id = ?').get(id);
  const result = book();
  liftOff(db, found, before);
  return result;
}

/**
 * When a spool that is not used up now was used up before the deletion of another of its prints revived it, so that bringing both back
 * in any order ends "used up" again.
 * @param {Db} db
 * @param {number} id spool
 * @returns {string|null} day it was used up
 */
export function emptiedBefore(db, id) {
  for (const t of /** @type {any[]} */ (db.prepare("SELECT data FROM trash WHERE restored_at IS NULL AND kind = 'print'").all())) {
    let debits = [];
    try { debits = JSON.parse(t.data).debits || []; } catch { continue; }
    const hit = debits.find((d) => d.spool_id === id && d.emptied);
    if (hit) return hit.emptied;
  }
  return null;
}
