// Helper of the delete list tests: a data folder with a database (accounts, wishes, customers) and a delete list on it.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createDeleteList } from '../../layerholm/lib/db/delete-list.js';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * A data folder with a database and a delete list.
 * @param {string} prefix name start of the data folder
 * @returns {{ dir: string, db: DatabaseSync, list: ReturnType<typeof createDeleteList>, deleted: number[] }} data folder, database, the list and the guests it deleted
 */
export function environment(prefix) {
  const dir = tempDir(prefix);
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT);
    CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, photo TEXT, file_name TEXT, gateway_ref TEXT);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE wish_messages (id INTEGER PRIMARY KEY, wish_id INTEGER);
    CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT, customer_no TEXT)`);
  /** @type {number[]} */
  const deleted = [];
  const list = createDeleteList({ db: /** @type {any} */ (db), DATA_DIR: dir, transaction: (/** @type {Function} */ fn) => fn(),
    /** Delete the data of one guest. @param {number} id guest number @returns {void} */
    deleteGuestData: (id) => { deleted.push(id); db.prepare('DELETE FROM wishes WHERE user_id = ?').run(id); } });
  return { dir, db, list, deleted };
}
