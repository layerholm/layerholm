// Changes rows that lie inside trash entries (names of persons must not come back with a restore).

import { tableExists } from '../util/util.js';

/** Rows of a trash entry per table; null for an unreadable entry. @param {unknown} data JSON of the entry @returns {Record<string, any>|null} */
function parsed(data) {
  try { const value = JSON.parse(String(data)); return value?.rows ? value : null; } catch { return null; /* unreadable entry: stays as it is */ }
}

/**
 * Run edit over every row of every trash entry and write back the entries it changed.
 * @param {import('../core/types.js').Db} db
 * @param {(table: string, row: Record<string, any>) => boolean} edit changes the row in place; true if it did
 * @returns {void}
 */
export function trashRowsEdit(db, edit) {
  if (!tableExists(db, 'trash')) return;
  const update = db.prepare('UPDATE trash SET data = ? WHERE id = ?');
  for (const entry of /** @type {any[]} */ (db.prepare('SELECT id, data FROM trash').all())) {
    const data = parsed(entry.data);
    if (!data) continue;
    const changed = Object.entries(data.rows).flatMap(([table, rows]) => rows.map((/** @type {Record<string, any>} */ row) => edit(table, row))).includes(true);
    if (changed) update.run(JSON.stringify(data), entry.id);
  }
}
