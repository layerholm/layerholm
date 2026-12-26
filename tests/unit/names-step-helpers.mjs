// Shared by the tests of the stored-name steps (names-j1, receipt-archive-legacy, ai-notify-legacy) and the MCP tests (mcp-names, mcp-alias).
import check from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_NAME } from '../../layerholm/lib/db/database-name.js';
import { valuesBackPlan, valuesBackRun } from '../../layerholm/lib/db/names-rollback.js';

/**
 * A database with the settings table and some rows.
 * @param {Record<string, string>} rows key → stored text
 * @returns {DatabaseSync}
 */
export function dbWith(rows) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  for (const [k, v] of Object.entries(rows)) db.prepare('INSERT INTO settings VALUES (?, ?)').run(k, v);
  return db;
}

/**
 * All settings of a database.
 * @param {DatabaseSync} db
 * @returns {Record<string, string>} key → stored text
 */
export function allSettings(db) {
  const rows = /** @type {{ key: string, value: string }[]} */ (db.prepare('SELECT key, value FROM settings ORDER BY key').all());
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

/**
 * A data folder with a database that has the content of `source` and the names version `version` (the state after an update).
 * @param {string} folder parent folder
 * @param {string} name folder name
 * @param {DatabaseSync} source database whose content is copied
 * @param {number} version names version written into the copy
 * @returns {{ data: string, file: string }}
 */
export function dataFolderFrom(folder, name, source, version) {
  const data = path.join(folder, name);
  fs.mkdirSync(path.join(data, 'backups'), { recursive: true });
  const file = path.join(data, DB_NAME);
  source.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA user_version = ${version}`);
  db.close();
  return { data, file };
}

/**
 * Send one JSON-RPC message to an MCP endpoint without a network (request as a stream, answer collected).
 * @param {{ handle: (req: any, res: any) => Promise<void> }} mcp
 * @param {object} msg JSON-RPC message
 * @returns {Promise<any>} parsed answer
 */
export async function mcpAnswer(mcp, msg) {
  /** Body of the request as a stream. @returns {AsyncGenerator<string>} */
  async function* body() { yield JSON.stringify(msg); }
  const req = { method: 'POST', [Symbol.asyncIterator]: body };
  /** @type {{ text: string }} */
  const out = { text: '' };
  /** @type {any} */
  const res = { writeHead() { out.text = ''; }, end(/** @type {string} */ t) { out.text = t; } };
  await mcp.handle(req, res);
  return JSON.parse(out.text);
}

/**
 * Log function that says nothing (the migration reports go nowhere in a test).
 * @returns {void}
 */
export const noLog = () => {};

/**
 * Runs the way back to version 16 on a data folder with a database of version 17 and opens the result read-only.
 * Before it: a version that knows step 17 needs nothing, version 16 needs the way back.
 * @param {string} data data folder
 * @param {string} file database file in it
 * @returns {Promise<DatabaseSync>} the database after the way back (the caller closes it)
 */
export async function wayBackTo16(data, file) {
  check.equal(valuesBackPlan({ dataDir: data, namesVersion: 17 }).needed, false, 'a previous version that knows version 17 needs nothing');
  check.equal(valuesBackPlan({ dataDir: data, namesVersion: 16 }).needed, true);
  const done = await valuesBackRun({ dataDir: data, namesVersion: 16, log: noLog });
  check.equal(done.done, true);
  return new DatabaseSync(file, { readOnly: true });
}
