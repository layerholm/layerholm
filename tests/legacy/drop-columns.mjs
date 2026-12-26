// Turns a database back into an older shape: drops columns that a newer version added, so that tests can start the app on an "old" database.
import { DatabaseSync } from 'node:sqlite';

/**
 * Drop columns from a table of the database file.
 * @param {string} file path of the database file (the server must be stopped)
 * @param {string} table table name
 * @param {string[]} columns columns to drop
 * @returns {void}
 */
export function dropColumns(file, table, columns) {
  const db = new DatabaseSync(file);
  for (const c of columns) db.exec(`ALTER TABLE ${table} DROP COLUMN ${c}`);
  db.close();
}
