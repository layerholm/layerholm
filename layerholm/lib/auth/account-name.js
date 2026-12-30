// Deleting an account takes its name out of the records that only say who did something (ACCOUNT_NAME_COLUMNS), live and in the trash.
// Receipts and the app log keep it (retention duty, own deadline).

import { trashRowsEdit, trashKey } from '../db/trash-rows.js';
import { allOrNothing } from '../db/all-or-nothing.js';
import { ACCOUNT_NAME_COLUMNS } from '../util/name-fields.js';

/** Stands in place of the name of a deleted account */
export const DELETED_ACCOUNT = 'gelöschtes Konto';

/** Replace the name in the trashed rows. @param {import('../core/types.js').Db} db @param {string} name @returns {void} */
function trashReplace(db, name) {
  trashRowsEdit(db, (table, row) => {
    const keys = ACCOUNT_NAME_COLUMNS.filter(([t]) => t === table).map(([, column]) => trashKey(table, row, column))
      .filter((key) => key !== undefined && row[key] === name);
    for (const key of keys) row[/** @type {string} */ (key)] = DELETED_ACCOUNT;
    return keys.length > 0;
  });
}

/**
 * Delete an account with its sessions and take its name out, in one step.
 * @param {import('../core/types.js').Db} db
 * @param {{ id: number, name: string }} user
 * @returns {void}
 */
export function accountRemove(db, user) {
  allOrNothing(db, () => {
    accountNameRemove(db, user.name);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
  });
}

/** Replace exactly this name (a longer name that contains it stays). @param {import('../core/types.js').Db} db @param {string} name @returns {void} */
function accountNameRemove(db, name) {
  for (const [table, column] of ACCOUNT_NAME_COLUMNS) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) continue; // feature never used
    db.prepare(`UPDATE ${table} SET "${column}" = ? WHERE "${column}" = ?`).run(DELETED_ACCOUNT, name);
  }
  trashReplace(db, name);
}
