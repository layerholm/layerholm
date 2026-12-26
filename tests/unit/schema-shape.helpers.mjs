// Shape of a database for the schema comparisons (gateway-schema-steps, app-schema-upgrade): columns with type, default and key,
// indexes, foreign keys and triggers, one line per part so that a difference names it.
import { DatabaseSync } from 'node:sqlite';

/** Names of the tables. @param {DatabaseSync} db @returns {string[]} */
export const tablesOf = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name")
  .all().map((t) => String(t.name));

/** Columns, indexes and foreign keys of one table. @param {DatabaseSync} db @param {string} table @returns {Array<[string, string]>} */
function tableParts(db, table) {
  const columns = db.prepare(`PRAGMA table_info("${table}")`).all()
    .map((c) => [`column ${table}.${c.name}`, `${c.type} notnull=${c.notnull} default=${c.dflt_value} pk=${c.pk}`]);
  const indexes = db.prepare(`PRAGMA index_list("${table}")`).all().map((i) => {
    const keys = db.prepare(`PRAGMA index_xinfo("${i.name}")`).all().filter((k) => k.key).map((k) => `${k.name} ${k.coll} ${k.desc}`).join(', ');
    const name = String(i.name).startsWith('sqlite_autoindex') ? `of (${keys})` : String(i.name);
    return [`index ${table} ${name}`, `${keys} unique=${i.unique} partial=${i.partial}`];
  });
  const foreign = db.prepare(`PRAGMA foreign_key_list("${table}")`).all().map((k) => [`foreign key ${table}.${k.from}`, `${k.table}.${k.to} ${k.on_delete}`]);
  return /** @type {Array<[string, string]>} */ ([...columns, ...indexes, ...foreign]);
}

/**
 * Every part of the schema with its definition.
 * @param {DatabaseSync} db
 * @returns {Map<string, string>}
 */
export function shapeOf(db) {
  const parts = tablesOf(db).flatMap((table) => tableParts(db, table));
  const triggers = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger'").all();
  return new Map([...parts, ...triggers.map((t) => /** @type {[string, string]} */ ([`trigger ${t.name}`, String(t.sql).replace(/\s+/g, ' ')]))]);
}

/**
 * Parts of the new database that the upgraded one lacks or defines differently. Parts only the old file has (leftovers) do not count.
 * @param {Map<string, string>} fresh
 * @param {Map<string, string>} upgraded
 * @returns {string[]}
 */
export function missingIn(fresh, upgraded) {
  return [...fresh].filter(([part, definition]) => upgraded.get(part) !== definition)
    .map(([part, definition]) => `${part}: new "${definition}", upgraded "${upgraded.get(part) ?? 'missing'}"`);
}

/** Create a database file from the SQL text of a frozen schema. @param {string} file @param {string} sql @returns {void} */
export function databaseFrom(file, sql) {
  const db = new DatabaseSync(file);
  db.exec(sql);
  db.close();
}
