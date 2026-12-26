// Message history per print wish (table wish_messages): follow-up questions and answers from the workshop and messages from the guest, chronological.
// Sender: the guest with their account name (wishes.user_name), the workshop never with the admin's name but with the workshop name
// from the settings (biz_name, empty → "Werkstatt"). Guests see the history only on their own wishes (the list filters beforehand).
// When a guest account is deleted, the history of their wishes is dropped (lib/guests/guest-data.js guestDataRemove).
// Read state per side (wishes.guest_read_until / workshop_read_until = highest read message number): "new" is, for the guest, a
// message from the workshop, for the workshop one from the guest, that is not yet read. Whoever writes has read the history up to that point.
import { nowIso } from '../core/input-values.js';
import { imagesDelete } from './wish-images.js';
import { cutText } from '../../shared/cut-text.js';

export const FROM_GUEST = 'guest';
export const FROM_WORKSHOP = 'workshop';
/** maximum length of a message (guest and workshop) */
export const MAX_MESSAGE = 1000;
const WORKSHOP_DEFAULT = 'Werkstatt';
const MAX_NAME = 80;
/** Column with the read state per side (fixed names – never from input) */
const READ_COLUMN = { guest: 'guest_read_until', workshop: 'workshop_read_until' };

/** The other side of the history (its messages are "new" for this side). @param {'guest'|'workshop'} visibility @returns {'guest'|'workshop'} */
const otherPage = (visibility) => (visibility === FROM_GUEST ? FROM_WORKSHOP : FROM_GUEST);

/** Name under which the workshop writes in the history. @param {Record<string, any>|null|undefined} settings @returns {string} */
export const workshopName = (settings) => cutText(String((settings && settings.biz_name) || '').trim(), MAX_NAME) || WORKSHOP_DEFAULT;

/**
 * Append a message; the sender's read state advances up to this message (whoever replies has read).
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @param {'guest'|'workshop'} from
 * @param {string} text already validated and trimmed
 * @param {string} [time]
 * @param {string} [kind] kind of the entry (only 'change' = change of material/colour); a plain message has none
 * @returns {number} id of the new message
 */
export function messageSave(db, wishId, from, text, time = nowIso(), kind = '') {
  const insert = kind ? db.prepare('INSERT INTO wish_messages (wish_id, sender, text, created_at, kind) VALUES (?, ?, ?, ?, ?)')
    : db.prepare('INSERT INTO wish_messages (wish_id, sender, text, created_at) VALUES (?, ?, ?, ?)');
  const id = Number((kind ? insert.run(wishId, from, text, time, kind) : insert.run(wishId, from, text, time)).lastInsertRowid);
  db.prepare(`UPDATE wishes SET ${READ_COLUMN[from]} = ? WHERE id = ?`).run(id, wishId);
  return id;
}

/**
 * History of a wish with sender names, oldest message first; new = not yet read for this side (message from the other side).
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @param {string} workshop name of the workshop
 * @param {'guest'|'workshop'} [visibility] who reads
 * @returns {Array<{ id: number, sender: string, name: string, text: string, created_at: string, unread: boolean, kind?: string }>} kind only on a change entry
 */
export function historyFrom(db, wish, workshop, visibility = FROM_WORKSHOP) {
  const until = Number(wish[READ_COLUMN[visibility]]) || 0, other = otherPage(visibility);
  // SELECT *: a partial database (tests, older file) may lack the column kind; the key is only there for a change entry
  return db.prepare('SELECT * FROM wish_messages WHERE wish_id = ? ORDER BY created_at, id').all(wish.id)
    .map((m) => ({ id: Number(m.id), sender: m.sender, name: m.sender === FROM_GUEST ? wish.user_name || 'Gast' : workshop, text: m.text, created_at: m.created_at,
      unread: m.sender === other && Number(m.id) > until, ...(m.kind ? { kind: String(m.kind) } : {}) }));
}

/**
 * Set the read state of a side: up to the given message (true = all). It is written only if it rises – repeated
 * reporting costs nothing and cannot be written arbitrarily often. Reading does not change the wish's state (changed/seen).
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @param {'guest'|'workshop'} visibility
 * @param {unknown} until true or number of the last displayed message
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {boolean} true = changed
 */
export function readSet(db, wish, visibility, until, HttpError) {
  if (until !== true && !(Number.isInteger(until) && Number(until) > 0)) throw new HttpError(400, 'gelesen: true oder Nummer der Nachricht');
  const column = READ_COLUMN[visibility];
  const highest = Number(db.prepare('SELECT MAX(id) AS n FROM wish_messages WHERE wish_id = ?').get(wish.id).n) || 0;
  const target = until === true ? highest : Math.min(Number(until), highest);
  if (target <= (Number(wish[column]) || 0)) return false;
  db.prepare(`UPDATE wishes SET ${column} = ? WHERE id = ?`).run(target, wish.id);
  return true;
}

/**
 * Delete a wish's history (with the photos guests sent for the wish and messages).
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {void}
 */
export function historyDelete(db, wishId) {
  imagesDelete(db, wishId);
  try { db.prepare('DELETE FROM wish_messages WHERE wish_id = ?').run(wishId); } catch { /* table missing (unit test with partial database) – nothing to delete */ }
}
