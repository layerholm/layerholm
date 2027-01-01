// Schema steps of the gateway database after schema 6. db-schema.js creates exactly schema 6 and is frozen: a new column, table or index is a step here.
// Entry: stepsForward (openDb, every start) and stepsBack (--names-back-for, way back to a previous gateway). A new file gets SCHEMA and then every step,
// so a new and an upgraded file cannot differ. Checklist: docs/checklists.md, "New field on the account or new event of the guest gateway".
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { BASE_SCHEMA } from './db-schema.js';

/**
 * One step: `version` 7, 8, 9 … without a gap; SCHEMA_VERSION (db-schema.js) is the last one. `run` is repeatable: after the way back to a previous
 * gateway it runs again on the same file, so use addColumn and `IF NOT EXISTS`. Only additive steps need no `back`: the previous gateway ignores an extra
 * column or table. A new column is nullable or has a default (the previous gateway inserts without it). A new table has no foreign key to the existing
 * tables (a schema step would have to carry them), see reset-links.js. A step that renames or removes something needs `back`.
 * @typedef {{ version: number, run: (db: DatabaseSync) => void, back?: (db: DatabaseSync) => void }} SchemaStep
 */

/** @type {ReadonlyArray<SchemaStep>} none yet: schema 6 is the newest */
export const STEPS = Object.freeze([]);

/**
 * Add a column if the table does not have it yet.
 * @param {DatabaseSync} db
 * @param {string} table
 * @param {string} column
 * @param {string} definition SQL type with default, e.g. 'INTEGER NOT NULL DEFAULT 0'
 * @returns {void}
 */
export function addColumn(db, table, column, definition) {
  if (db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

/** Schema number of the file. @param {DatabaseSync} db @returns {number} */
const stateOf = (db) => Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0);

/**
 * Change the file and its schema number in one transaction.
 * @param {DatabaseSync} db
 * @param {number} version schema number afterwards
 * @param {() => void} change
 * @returns {void}
 */
function inTransaction(db, version, change) {
  db.exec('BEGIN IMMEDIATE');
  try {
    change();
    db.exec(`PRAGMA user_version = ${version}; COMMIT`);
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* already rolled back: the error e counts */ }
    throw e;
  }
}

/**
 * Run every step the file does not have yet, each in its own transaction.
 * @param {DatabaseSync} db file with the English names (schema 6 or later)
 * @param {ReadonlyArray<SchemaStep>} [steps]
 * @returns {void}
 */
export function stepsForward(db, steps = STEPS) {
  const state = stateOf(db);
  for (const step of steps) {
    if (step.version > state) inTransaction(db, step.version, () => step.run(db));
  }
}

/**
 * Lower the file to the schema a previous gateway knows (6 or later), newest step first. Additive changes stay in the file.
 * @param {string} file path of the database file
 * @param {number} known schema number of the previous gateway
 * @param {{ steps?: ReadonlyArray<SchemaStep>, log?: (line: string) => void }} [opt]
 * @returns {boolean} true if the number was lowered
 */
export function stepsBack(file, known, { steps = STEPS, log = () => {} } = {}) {
  if (!fs.existsSync(file)) return false;
  const db = new DatabaseSync(file);
  try {
    const state = stateOf(db), target = Math.max(known, BASE_SCHEMA);
    if (state <= target) return false;
    const undo = steps.filter((s) => s.version > target && s.version <= state).reverse();
    inTransaction(db, target, () => { for (const step of undo) step.back?.(db); });
    log(`Datenbank des Gast-Zugangs zurück auf Schema ${target}; der vorige Gast-Zugang kann sie wieder öffnen.`);
    return true;
  } finally { db.close(); }
}
