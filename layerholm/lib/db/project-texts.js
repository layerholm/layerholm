// Free texts beside a project that can name its customer or guest: cost contributions and notes on bookings of finished parts.

import { tableExists } from '../util/util.js';
import { trashRowsEdit, trashKey } from './trash-rows.js';

/** Table → columns that can carry the name */
const PROJECT_TEXTS = { overhead_contributions: ['person', 'note'], product_moves: ['note'] };

/**
 * Apply clean to these texts of one row.
 * @param {Record<string, any>} row
 * @param {Array<[string, string|undefined]>} keys column and the key it has in the row
 * @param {(column: string, value: string) => string|null} clean
 * @returns {Array<[string, string|null]>} changed keys with their new value
 */
const changes = (row, keys, clean) => keys.flatMap(([column, key]) => {
  if (key === undefined || !row[key]) return [];
  const next = clean(column, String(row[key]));
  return next === row[key] ? [] : [/** @type {[string, string|null]} */ ([key, next])];
});

/** Rows in the live tables. @param {import('../core/types.js').Db} db @param {Set<number>} projects @param {Function} clean @returns {void} */
function liveSolve(db, projects, clean) {
  const ids = [...projects], marks = ids.map(() => '?').join(', ');
  for (const [table, columns] of Object.entries(PROJECT_TEXTS)) {
    if (!tableExists(db, table)) continue;
    const found = db.prepare(`SELECT id, ${columns.join(', ')} FROM ${table} WHERE project_id IN (${marks})`).all(...ids);
    for (const row of found) rowSolve(db, table, row, changes(row, columns.map((c) => [c, c]), /** @type {any} */ (clean)));
  }
}

/**
 * Write the changed texts of one row.
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @param {Record<string, any>} row
 * @param {Array<[string, string|null]>} next changed keys with their new value
 * @returns {void}
 */
function rowSolve(db, table, row, next) {
  for (const [key, value] of next) db.prepare(`UPDATE ${table} SET ${key} = ? WHERE id = ?`).run(value, row.id);
}

/**
 * Clean these texts for the given projects, in the tables and in the trash.
 * @param {import('../core/types.js').Db} db
 * @param {number[]} ids projects
 * @param {(column: string, value: string) => string|null} clean new value of the text
 * @returns {void}
 */
export function projectTextsClean(db, ids, clean) {
  if (!ids.length) return;
  const projects = new Set(ids.map(Number));
  liveSolve(db, projects, clean);
  trashRowsEdit(db, (table, row) => {
    const columns = PROJECT_TEXTS[/** @type {keyof typeof PROJECT_TEXTS} */ (table)];
    if (!columns || !projects.has(Number(row[trashKey(table, row, 'project_id') ?? 'project_id']))) return false;
    const next = changes(row, columns.map((c) => [c, trashKey(table, row, c)]), clean);
    for (const [key, value] of next) row[key] = value;
    return next.length > 0;
  });
}
