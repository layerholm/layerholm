// Undo of an import (lib/util/import-export.js): the projects and storage locations the import created go away again, unless something
// else hangs on them by now or somebody changed them. Those that stay are named.

import { kindIds } from '../inventory/own-kinds.js';

/** A place the import created: its record and name.
 * @typedef {{ id: number, name: string }} Made */
/** @typedef {import('../core/types.js').Db} Db */

/** Columns that point to a storage location by its name */
const LOCATION_COLUMNS = ['location', 'prev_location', 'missing_prev'];
/** Columns a new record does not leave at the default of the database, per table: what the import writes itself */
const SET_BY_IMPORT = { projects: { name: null }, locations: { name: null, sort: 999 }, own_kinds: { name: null } };
/** Columns that say nothing about a change to the record; „position“: putting the list in another order (lib/inventory/location-order.js) changes no place */
const NOT_COMPARED = ['id', 'created_at', 'position'];

/** Columns of every table. @param {Db} db @returns {Array<{ table: string, column: string }>} */
const allColumns = (db) => db.prepare("SELECT m.name AS t, c.name AS c FROM sqlite_master m, pragma_table_info(m.name) c WHERE m.type = 'table'").all()
  .map((r) => ({ table: String(r.t), column: String(r.c) }));

/**
 * Is the record still as the import wrote it (same name, everything else at its default)?
 * @param {Db} db
 * @param {'projects'|'locations'|'own_kinds'} table
 * @param {Made} made
 * @returns {boolean}
 */
function untouched(db, table, { id, name }) {
  /** @type {Record<string, string|number|null>} */
  const fixed = { ...SET_BY_IMPORT[table], name };
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().filter((c) => !NOT_COMPARED.includes(String(c.name)) && !Object.hasOwn(fixed, String(c.name)));
  const where = [...columns.map((c) => `"${c.name}" IS ${c.dflt_value ?? 'NULL'}`), ...Object.keys(fixed).map((c) => `"${c}" = ?`)];
  return !!db.prepare(`SELECT 1 FROM ${table} WHERE id = ? AND ${where.join(' AND ')}`).get(id, ...Object.values(fixed));
}

/** Rows in the recycle bin: they can come back and need their project or location. @param {Db} db @returns {Record<string, any>[]} */
const trashedRows = (db) => db.prepare('SELECT data FROM trash WHERE restored_at IS NULL').all()
  .flatMap((t) => Object.values(JSON.parse(String(t.data)).rows || {}).flat());

/** Does a record still point to the project? @param {Db} db @param {Made} made @returns {boolean} */
function projectUsed(db, { id }) {
  const linked = allColumns(db).filter((c) => c.column === 'project_id').some((c) => db.prepare(`SELECT 1 FROM "${c.table}" WHERE project_id = ?`).get(id));
  return linked || trashedRows(db).some((r) => r.project_id === id);
}

/** Does a record still name the location? @param {Db} db @param {Made} made @returns {boolean} */
function locationUsed(db, { id, name }) {
  const named = allColumns(db).filter((c) => LOCATION_COLUMNS.includes(c.column))
    .some((c) => db.prepare(`SELECT 1 FROM "${c.table}" WHERE namekey("${c.column}") = namekey(?)`).get(name));
  const inside = db.prepare('SELECT 1 FROM locations WHERE parent_id = ?').get(id);
  return named || !!inside || trashedRows(db).some((r) => LOCATION_COLUMNS.some((c) => r[c] === name));
}

/** Does a spool, a place or an entry of the bin still have this own kind? @param {Db} db @param {Made} made @returns {boolean} */
function kindUsed(db, { id }) {
  const listed = db.prepare('SELECT custom_kinds FROM locations').all().some((r) => kindIds(r.custom_kinds).includes(id));
  return listed || !!db.prepare('SELECT 1 FROM spools WHERE custom_kind = ?').get(id)
    || trashedRows(db).some((r) => r.custom_kind === id || kindIds(r.custom_kinds).includes(id));
}

/**
 * Remove the records of one table that nothing needs.
 * @param {Db} db
 * @param {'projects'|'locations'|'own_kinds'} table
 * @param {Made[]|undefined} made created by the last import
 * @param {(db: Db, made: Made) => boolean} used
 * @returns {string[]} names of the records that stay
 */
function removeUnused(db, table, made, used) {
  /** @type {string[]} */
  const kept = [];
  for (const m of Array.isArray(made) ? made : []) {
    const now = db.prepare(`SELECT name FROM ${table} WHERE id = ?`).get(m.id);
    if (!now) continue;
    if (used(db, m) || !untouched(db, table, m)) kept.push(String(now.name));
    else db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(m.id);
  }
  return kept;
}

/**
 * Projects, storage locations and own kinds of the last import: remove the unused ones, name the others (own kinds that stay are not named).
 * Call after the entries themselves are gone.
 * @param {Db} db
 * @param {{ projects?: Made[], locations?: Made[], own_kinds?: Made[] }} last the last import
 * @returns {{ kept_projects: string[], kept_locations: string[] }}
 */
export function undoImportedPlaces(db, last) {
  const places = { kept_projects: removeUnused(db, 'projects', last.projects, projectUsed), kept_locations: removeUnused(db, 'locations', last.locations, locationUsed) };
  removeUnused(db, 'own_kinds', last.own_kinds, kindUsed); // after the places: an imported one may have had the kind
  return places;
}
