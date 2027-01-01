// Trash entries from before the beta: they name tables, columns or words that no longer exist, or words the database no longer stores. They are not
// turned into the new form: they stay in the trash as they are and cannot be restored.
import fs from 'node:fs';

const { values: WORDS } = JSON.parse(fs.readFileSync(new URL('./old-trash.json', import.meta.url), 'utf8'));

/** Why such an entry is not restored (also shown to the user) */
export const OLD_ENTRY_TEXT = 'Dieser Eintrag stammt aus einer Version vor dem 26.12.2026. Er bleibt im Papierkorb und lässt sich nicht zurückholen.';

/** Columns of a table (empty when there is no such table). @param {import('../../core/types.js').Db} db @param {string} table @returns {Set<string>} */
const columnsOf = (db, table) => new Set(db.prepare('SELECT name FROM pragma_table_info(?)').all(table).map((c) => String(c.name)));

/** Does this row carry a column the table does not have, or an old word? @param {string} table @param {Set<string>} have @param {Record<string, any>} row */
const rowOld = (table, have, row) => Object.entries(row).some(([column, value]) => !have.has(column) || !!WORDS[table]?.[column]?.includes(value));

/**
 * Is this the content of a trash entry from before the beta?
 * @param {import('../../core/types.js').Db} db
 * @param {{ rows?: Record<string, any[]>, relink?: { table: string, col: string }[], debits?: any[] }} data
 * @returns {boolean}
 */
export function trashEntryOld(db, data) {
  const rows = Object.entries(data.rows || {}).some(([table, list]) => {
    const have = columnsOf(db, table);
    return !have.size || list.some((row) => rowOld(table, have, row));
  });
  return rows || (data.relink || []).some((link) => !columnsOf(db, link.table).has(link.col))
    || (data.debits || []).some((debit) => WORDS.spools.status.includes(debit.prev?.status));
}
