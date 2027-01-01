// Deleting an account takes its name out of the records that only say who did something (ACCOUNT_NAME_COLUMNS), live and in the trash.
// Receipts and the app log keep it (retention duty, own deadline).

import { trashRowsEdit } from '../db/trash-rows.js';
import { allOrNothing } from '../db/all-or-nothing.js';
import { ACCOUNT_NAME_COLUMNS } from '../util/name-fields.js';
import { parsePieces } from '../printing/piece-texts.js';
import { accessRemove } from './passkeys.js';

/** Stands in place of the name of a deleted account */
export const DELETED_ACCOUNT = 'gelöschtes Konto';

/** Wish texts per piece with the name replaced where it says who ticked a piece; null = nothing to do. @param {unknown} stored @param {string} name @returns {string|null} */
function piecesReplace(stored, name) {
  const pieces = parsePieces(stored);
  if (!pieces.some((p) => p.done_by === name)) return null;
  return JSON.stringify(pieces.map((p) => (p.done_by === name ? { ...p, done_by: DELETED_ACCOUNT } : p)));
}

/** Replace the name in the trashed rows. @param {import('../core/types.js').Db} db @param {string} name @returns {void} */
function trashReplace(db, name) {
  trashRowsEdit(db, (table, row) => {
    const keys = ACCOUNT_NAME_COLUMNS.filter(([t, column]) => t === table && row[column] === name).map(([, column]) => column);
    for (const key of keys) row[key] = DELETED_ACCOUNT;
    const pieces = table === 'planned_prints' ? piecesReplace(row.piece_texts, name) : null;
    if (pieces) row.piece_texts = pieces;
    return keys.length > 0 || pieces !== null;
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
    accessRemove(db, user.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
  });
}

/** The same for the planned prints. @param {import('../core/types.js').Db} db @param {string} name @returns {void} */
function piecesLive(db, name) {
  if (!db.prepare('PRAGMA table_info(planned_prints)').all().some((c) => c.name === 'piece_texts')) return;
  for (const row of db.prepare('SELECT id, piece_texts FROM planned_prints WHERE piece_texts IS NOT NULL').all()) {
    const pieces = piecesReplace(row.piece_texts, name);
    if (pieces) db.prepare('UPDATE planned_prints SET piece_texts = ? WHERE id = ?').run(pieces, row.id);
  }
}

/** Replace exactly this name (a longer name that contains it stays). @param {import('../core/types.js').Db} db @param {string} name @returns {void} */
function accountNameRemove(db, name) {
  for (const [table, column] of ACCOUNT_NAME_COLUMNS) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) continue; // feature never used
    db.prepare(`UPDATE ${table} SET "${column}" = ? WHERE "${column}" = ?`).run(DELETED_ACCOUNT, name);
  }
  piecesLive(db, name);
  trashReplace(db, name);
}
