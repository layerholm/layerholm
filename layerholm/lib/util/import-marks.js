// What each imported record looked like right after the import. Undoing the import keeps the ones changed since (by hand, another device,
// the printer or the scale): the undo only takes back what the import itself did.
import crypto from 'node:crypto';

/** Table behind an import kind */
const TABLES = { spools: 'spools', costs: 'expenses', prints: 'prints', printers: 'printers' };
const MARK_CHARS = 12;

/** Short fingerprint of one record; prints with their filament positions. @param {any} db @param {string} kind @param {number} id @returns {string} */
function markOf(db, kind, id) {
  const table = TABLES[/** @type {keyof typeof TABLES} */ (kind)];
  const row = table ? db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) : null;
  const items = kind === 'prints' ? db.prepare('SELECT * FROM print_items WHERE print_id = ? ORDER BY id').all(id) : [];
  return crypto.createHash('sha256').update(JSON.stringify([row, items])).digest('hex').slice(0, MARK_CHARS);
}

/** Fingerprints of the imported records. @param {any} db @param {string} kind @param {number[]} ids @returns {Record<string, string>} */
export const importMarks = (db, kind, ids) => Object.fromEntries(ids.map((id) => [id, markOf(db, kind, id)]));

/**
 * Split the records of the last import into untouched ones and ones changed since (an import of an older version has no fingerprints).
 * @param {any} db
 * @param {{ ids: number[], kind: string, marks?: Record<string, string> }} last
 * @returns {{ untouched: number[], changed: number }}
 */
export function sinceImport(db, { ids, kind, marks }) {
  const table = TABLES[/** @type {keyof typeof TABLES} */ (kind)];
  /** Still there and no longer as imported? */
  const changed = (/** @type {number} */ id) => !!marks?.[id] && !!db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id) && marks[id] !== markOf(db, kind, id);
  const untouched = ids.filter((id) => !changed(id));
  return { untouched, changed: ids.length - untouched.length };
}
