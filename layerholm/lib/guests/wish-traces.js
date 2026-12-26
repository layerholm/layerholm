// What a wish left in the workshop when the workshop deletes it: the link to the project and the queue, so that a later deletion of the guest
// (lib/guests/guest-data.js) still cleans them. Entry: wishTraceKeep(db, id) before deleting a wish, wishTraces / wishTracesDrop for the guest.

import { tableExists } from '../util/util.js';

/** Fields of a wish that the cleaning needs (lib/guests/guest-workshop.js wishesRemove). */
const FIELDS = ['id', 'user_id', 'user_name', 'project_id', 'title', 'note', 'link', 'color', 'more_colors', 'material', 'model_id', 'model_from_wish', 'gateway_ref'];
const CREATE = 'CREATE TABLE IF NOT EXISTS wish_traces (wish_id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, data TEXT NOT NULL)';

/**
 * Remember the links of a wish that is about to be deleted. Nothing is kept for a wish without account or without anything made from it.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {void}
 */
export function wishTraceKeep(db, wishId) {
  const wish = db.prepare('SELECT * FROM wishes WHERE id = ?').get(wishId);
  if (!wish?.user_id) return;
  const queued = tableExists(db, 'planned_prints') && db.prepare('PRAGMA table_info(planned_prints)').all().some((c) => c.name === 'wish_id')
    && db.prepare('SELECT 1 FROM planned_prints WHERE wish_id = ?').get(wishId);
  if (!wish.project_id && !wish.model_id && !queued) return;
  db.exec(CREATE);
  const data = Object.fromEntries(FIELDS.filter((k) => wish[k] != null).map((k) => [k, wish[k]]));
  db.prepare('INSERT OR REPLACE INTO wish_traces (wish_id, user_id, data) VALUES (?, ?, ?)').run(wishId, wish.user_id, JSON.stringify(data));
}

/**
 * Remembered links of a guest, each as a wish row.
 * @param {import('../core/types.js').Db} db
 * @param {number} userId
 * @returns {Array<Record<string, any>>}
 */
export function wishTraces(db, userId) {
  if (!tableExists(db, 'wish_traces')) return [];
  return db.prepare('SELECT data FROM wish_traces WHERE user_id = ?').all(userId).map((r) => JSON.parse(String(r.data)));
}

/** Forget the links of a guest. @param {import('../core/types.js').Db} db @param {number} userId @returns {void} */
export function wishTracesDrop(db, userId) {
  if (tableExists(db, 'wish_traces')) db.prepare('DELETE FROM wish_traces WHERE user_id = ?').run(userId);
}
