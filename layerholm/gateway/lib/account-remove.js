// Remove an account and everything attached to it from the gateway (command account_delete, guest self-deletion, account expiry): invitations,
// login log rows (IP addresses), files (rows and bytes), wishes, messages, sessions and photos. After "Delete account" the guest should
// have nothing left in the gateway (a11a-4): not only at the next cleanup. The counters go into the reply or the event to the app (deletion log).
// Entry: accountRemove(db, extId) → { counters, fileIds } (call inside a gateway transaction), then bytesRemove(folder, fileIds).
import fs from 'node:fs';

/**
 * Counts of an account before deletion (wishes, messages, sessions, photos).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} ext Number of the account in the app
 * @returns {{ wishes: number, messages: number, sessions: number, photos: number, guest_images: number }}
 */
export function countAccount(db, ext) {
  const account = '(SELECT id FROM accounts WHERE ext_id = ?)';
  const wish = `(SELECT ref FROM wishes WHERE account_id IN ${account})`;
  /** Count the rows of a table. */
  const n = (/** @type {string} */ table, /** @type {string} */ wo) => Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${wo}`).get(ext)?.n);
  return { wishes: n('wishes', `account_id IN ${account}`), messages: n('messages', `wish_ref IN ${wish}`),
    sessions: n('sessions', `account_id IN ${account}`), photos: n('wish_photos', `wish_ref IN ${wish}`),
    guest_images: n('guest_images', `account_id IN ${account}`) };
}

/**
 * Delete account, invitations and login log; sessions, wishes, messages, photos and file rows go with them through the foreign keys.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} ext Number of the account in the app
 * @returns {{ counters: Record<string, number>, fileIds: string[] }} counters (like the reply of account_delete) and the ids of the files whose bytes are still to delete
 */
export function accountRemove(db, ext) {
  const { wishes, messages, sessions, photos, guest_images: images } = countAccount(db, ext);
  const invitations = Number(db.prepare('DELETE FROM invitations WHERE ext_id = ?').run(ext).changes);
  const files = db.prepare('SELECT id FROM files WHERE account_id IN (SELECT id FROM accounts WHERE ext_id = ?)').all(ext);
  // Login log entries (IP addresses) belong to the account and go with it (M7: not only after ip_days)
  const loginLog = Number(db.prepare('DELETE FROM ip_log WHERE ext_id = ?').run(ext).changes);
  db.prepare('DELETE FROM reset_links WHERE ext_id = ?').run(ext);
  const accounts = Number(db.prepare('DELETE FROM accounts WHERE ext_id = ?').run(ext).changes);
  return { counters: { accounts, invitations, sessions, wishes, messages, files: files.length, photos, guest_images: images,
    login_log: loginLog }, fileIds: files.map((d) => String(d.id)) };
}

/**
 * Delete the bytes of files (the rows are already gone with the account or wish). Without a folder (files off) nothing happens.
 * @param {string|null|undefined} folder
 * @param {string[]} ids
 * @returns {void}
 */
export function bytesRemove(folder, ids) {
  if (folder) for (const id of ids) fs.rmSync(`${folder}/${id}.bin`, { force: true });
}
