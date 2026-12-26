// The parts list of a wish and the reminder entries in the queue (planned_prints): one entry per row (planned_prints.wish_part_id), kept in step with quantity,
// colours and state of the row; entries without a link (plates of a sliced file, old reminders) belong to the first row. Used by wish-material.js.
import { nowIso } from '../core/input-values.js';
import { furtherColors } from './wish-guest.js';
import { rowLabel } from './wish-parts.js';

/** Open quantity of an entry, the rest of the row counts as ticked off (the total of the parts list stays). Parameters: open, row quantity, open */
const OPEN_QTY = 'qty = ?, ticked_qty = MAX(0, ? - ?)';

/**
 * Filament entries of the reminder in the queue: one per colour, for a multicolour wish also the further ones; without colour and material none.
 * @param {Record<string, any>} wish
 * @returns {{ type: string|null, color: string|null, name: string|null }[]}
 */
export function noteFilaments(wish) {
  if (!wish.color && !wish.material && !wish.more_colors) return [];
  const type = wish.material || null;
  return [{ type, color: null, name: wish.color || null }, ...furtherColors(wish.more_colors).map((f) => ({ type, color: f.hex, name: f.color }))];
}

/**
 * Store the rows: removed ones go, kept ones are updated, new ones get their number.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @param {import('./wish-parts.js').WishPart[]} before
 * @param {import('./wish-parts.js').WishPart[]} rows
 * @returns {void}
 */
export function rowsSave(db, wishId, before, rows) {
  const kept = new Set(rows.map((r) => r.id).filter((id) => id !== null));
  for (const o of before) if (o.id !== null && !kept.has(o.id)) db.prepare('DELETE FROM wish_parts WHERE id = ?').run(o.id);
  const update = db.prepare('UPDATE wish_parts SET qty = ?, material = ?, color = ?, color_hex = ?, done_qty = ?, position = ? WHERE id = ?');
  const insert = db.prepare('INSERT INTO wish_parts (wish_id, qty, material, color, color_hex, done_qty, position, reprint) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const r of rows) {
    if (r.id !== null) update.run(r.qty, r.material, r.color, r.color_hex, r.done_qty, r.position, r.id);
    else r.id = Number(insert.run(wishId, r.qty, r.material, r.color, r.color_hex, r.done_qty, r.position, r.reprint).lastInsertRowid);
  }
}

/**
 * Entries without a link belong to the first row: reminders without file take its colours, a new quantity goes to the open ones, a row that is printed
 * closes them, a row that was printed and is open again reopens them.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @param {number} left what is still open in the first row
 * @param {string} filaments
 * @param {{ qtyChanged: boolean, wasDone: boolean, rowQty: number }} was what the change did to the row, and its quantity now
 * @returns {void}
 */
function looseFollow(db, wishId, left, filaments, was) {
  const loose = 'wish_id = ? AND wish_part_id IS NULL';
  db.prepare(`UPDATE planned_prints SET filaments = ? WHERE ${loose} AND file IS NULL AND COALESCE(done, 0) = 0`).run(filaments, wishId);
  if (left <= 0) db.prepare(`UPDATE planned_prints SET done = 1 WHERE ${loose}`).run(wishId);
  else if (was.wasDone) db.prepare(`UPDATE planned_prints SET done = 0, ${OPEN_QTY} WHERE ${loose}`).run(left, was.rowQty, left, wishId);
  else if (was.qtyChanged) db.prepare(`UPDATE planned_prints SET ${OPEN_QTY} WHERE ${loose} AND COALESCE(done, 0) = 0`).run(left, was.rowQty, left, wishId);
}

/**
 * Reminder entry of one row in the queue (a new one for a new row), kept in step with quantity, colours and state.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @param {import('./wish-parts.js').WishPart} r
 * @param {number} index position of the row (the first row also owns entries without a link)
 * @param {import('./wish-parts.js').WishPart|undefined} old the row before the change
 * @returns {void}
 */
export function entryFollow(db, wish, r, index, old) {
  const left = r.qty - r.done_qty;
  const filaments = JSON.stringify(noteFilaments({ material: r.material, color: r.color, more_colors: index === 0 ? wish.more_colors : null }));
  const own = db.prepare('SELECT id FROM planned_prints WHERE wish_part_id = ? ORDER BY id').get(r.id);
  if (own) {
    db.prepare(`UPDATE planned_prints SET ${OPEN_QTY}, done = ?, filaments = ? WHERE id = ?`)
      .run(Math.max(1, left), r.qty, Math.max(1, left), left > 0 ? 0 : 1, filaments, own.id);
  } else if (index === 0 && db.prepare('SELECT 1 FROM planned_prints WHERE wish_id = ? AND wish_part_id IS NULL').get(wish.id)) {
    const was = { qtyChanged: old ? old.qty !== r.qty : false, wasDone: old ? old.done_qty >= old.qty : false, rowQty: r.qty };
    looseFollow(db, wish.id, left, filaments, was);
  } else if (left > 0) {
    const name = `🙋 ${wish.title}${index > 0 ? ` · ${rowLabel(r)}` : ''}`;
    const sql = 'INSERT INTO planned_prints (name, qty, ticked_qty, filaments, created_at, wish_id, wish_part_id) VALUES (?, ?, ?, ?, ?, ?, ?)';
    db.prepare(sql).run(name, left, r.done_qty, filaments, nowIso(), wish.id, r.id);
  }
}

/**
 * Entries of removed rows go (with their small parts); the wish points at an entry that still exists.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @param {import('./wish-parts.js').WishPart[]} before
 * @param {import('./wish-parts.js').WishPart[]} rows
 * @returns {void}
 */
export function entriesRemove(db, wishId, before, rows) {
  const kept = new Set(rows.map((r) => r.id));
  const gone = before.filter((o) => o.id !== null && !kept.has(o.id));
  const ids = gone.flatMap((o) => db.prepare('SELECT id FROM planned_prints WHERE wish_part_id = ?').all(o.id).map((e) => Number(e.id)));
  for (const id of ids) {
    try { db.prepare('DELETE FROM planned_parts WHERE planned_id = ?').run(id); } catch { /* table missing (older database) */ }
    db.prepare('DELETE FROM planned_prints WHERE id = ?').run(id);
  }
  if (!ids.length) return;
  db.prepare(`UPDATE wishes SET planned_id = (SELECT MIN(id) FROM planned_prints WHERE wish_id = wishes.id)
    WHERE id = ? AND planned_id IS NOT NULL AND planned_id NOT IN (SELECT id FROM planned_prints)`).run(wishId);
}
