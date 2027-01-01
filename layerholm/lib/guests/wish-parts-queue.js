// The parts list of a wish and the reminder entries in the queue (planned_prints): one entry per row (planned_prints.wish_part_id), kept in step with quantity,
// colours and state of the row; entries without a link (plates of a sliced file, old reminders) belong to the first row. Used by wish-material.js.
import { nowIso } from '../core/input-values.js';
import { furtherColors } from './wish-guest.js';
import { partsLoad, rowLabel, nothingPrinted, deletedCovered, givenForget, openOf } from './wish-parts.js';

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
  const first = String(wish.color || '').toLowerCase(); // a row changed to one of the further colors names it once
  const further = furtherColors(wish.more_colors).filter((f) => !first || String(f.color || '').toLowerCase() !== first);
  return [{ type, color: null, name: wish.color || null }, ...further.map((f) => ({ type, color: f.hex, name: f.color }))];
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
  for (const r of rows) if (r.given_up < (before.find((o) => o.id === r.id)?.given_up ?? 0)) givenForget(db, r.id);
  const update = db.prepare('UPDATE wish_parts SET qty = ?, material = ?, color = ?, color_hex = ?, done_qty = ?, position = ?, given_up = ? WHERE id = ?');
  const insert = db.prepare('INSERT INTO wish_parts (wish_id, qty, material, color, color_hex, done_qty, position, reprint) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const r of rows) {
    if (r.id !== null) update.run(r.qty, r.material, r.color, r.color_hex, r.done_qty, r.position, r.given_up || 0, r.id);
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
 * The entries of a row a change has to move: the open ones; if none is open one per plate (a sliced file of several plates links all of them).
 * @param {import('../core/types.js').Db} db
 * @param {number|null} partId
 * @returns {Record<string, any>[]}
 */
function entriesOfRow(db, partId) {
  const all = /** @type {Record<string, any>[]} */ (db.prepare('SELECT * FROM planned_prints WHERE wish_part_id = ? ORDER BY COALESCE(done, 0), id').all(partId));
  const open = all.filter((e) => !e.done);
  if (open.length) return open;
  return [...new Map(all.map((e) => [e.file ? `${e.file} ${e.plate}` : '', e])).values()];
}

/**
 * Bring one entry in step with its row. A sliced file keeps its filaments, and its quantity too while neither quantity nor state of the row changed
 * (several plates count separately).
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} entry
 * @param {import('./wish-parts.js').WishPart} r
 * @param {string} filaments
 * @param {boolean} unchanged quantity and printed quantity of the row are as before
 * @returns {void}
 */
function entrySet(db, entry, r, filaments, unchanged) {
  if (entry.file && unchanged) return;
  const left = openOf(r), qty = Math.max(1, left), need = r.qty - (r.given_up || 0);
  if (left > 0) deletedCovered(db, r.id);
  db.prepare(`UPDATE planned_prints SET ${OPEN_QTY}, done = ? WHERE id = ?`).run(qty, need, qty, left > 0 ? 0 : 1, entry.id);
  if (!entry.file) db.prepare('UPDATE planned_prints SET filaments = ? WHERE id = ?').run(filaments, entry.id);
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
  const left = openOf(r);
  const filaments = JSON.stringify(noteFilaments({ material: r.material, color: r.color, more_colors: index === 0 ? wish.more_colors : null }));
  const own = entriesOfRow(db, r.id);
  if (own.length) {
    const unchanged = Boolean(old && old.qty === r.qty && old.done_qty === r.done_qty && old.given_up === r.given_up);
    for (const e of own) entrySet(db, e, r, filaments, unchanged);
  } else if (index === 0 && db.prepare('SELECT 1 FROM planned_prints WHERE wish_id = ? AND wish_part_id IS NULL').get(wish.id)) {
    const was = { qtyChanged: old ? old.qty !== r.qty : false, wasDone: old ? openOf(old) === 0 : false, rowQty: r.qty - (r.given_up || 0) };
    looseFollow(db, wish.id, left, filaments, was);
  } else if (left > 0) {
    deletedCovered(db, r.id);
    const name = `🙋 ${wish.title}${index > 0 ? ` · ${rowLabel(r)}` : ''}`;
    const sql = 'INSERT INTO planned_prints (name, qty, ticked_qty, filaments, created_at, wish_id, wish_part_id) VALUES (?, ?, ?, ?, ?, ?, ?)';
    db.prepare(sql).run(name, left, r.done_qty, filaments, nowIso(), wish.id, r.id);
  }
}

/**
 * Pieces of a row were lost and are printed again (lib/printing/reprint.js): the row counts that many less, the reprint entry has the open ones.
 * @param {import('../core/types.js').Db} db
 * @param {import('./wish-parts.js').WishPart[]} rows parts list with the progress from before the reprint entry
 * @param {number} entryId the reprint entry
 * @param {number} lost pieces that come off the printed ones
 * @param {number} missing pieces the print lost
 * @returns {boolean} false: nothing came off, the whole row had been given up and these pieces are wanted after all
 */
export function piecesLost(db, rows, entryId, lost, missing) {
  const part = db.prepare('SELECT wish_part_id FROM planned_prints WHERE id = ?').get(entryId)?.wish_part_id;
  const row = rows.find((r) => r.id === Number(part)) ?? rows[0];
  if (row?.id === null || row?.id === undefined) return true;
  deletedCovered(db, row.id);
  const allGiven = row.qty > 0 && row.given_up >= row.qty;
  if (allGiven) wantedAgain(db, row, Math.min(row.qty, missing));
  const done = Math.max(0, row.done_qty - lost), need = row.qty - (row.given_up || 0), open = openOf({ ...row, done_qty: done });
  db.prepare('UPDATE wish_parts SET done_qty = ? WHERE id = ?').run(done, row.id);
  // a row with an entry of its own keeps one link per entry: the open one is found first (entryFollow)
  const own = db.prepare('SELECT 1 FROM planned_prints WHERE wish_part_id = ? AND id <> ?').get(row.id, entryId);
  db.prepare(`UPDATE planned_prints SET ${OPEN_QTY}, done = 0, wish_part_id = COALESCE(?, wish_part_id) WHERE id = ?`)
    .run(open, need, open, own ? row.id : null, entryId);
  return !allGiven;
}

/**
 * A row was given up as a whole ("do not print again") and now a reprint is wanted: this many pieces are open again, the earlier answers no longer count.
 * @param {import('../core/types.js').Db} db
 * @param {import('./wish-parts.js').WishPart} row changed as well
 * @param {number} pieces
 * @returns {void}
 */
function wantedAgain(db, row, pieces) {
  row.given_up = row.qty - pieces;
  db.prepare('UPDATE wish_parts SET given_up = ? WHERE id = ?').run(row.given_up, row.id);
  givenForget(db, Number(row.id));
}

/**
 * "Plan again" for an accepted wish of which nothing is printed: what was given up is open again and goes back into the queue.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @returns {boolean} false: not such a wish
 */
export function planAgain(db, wish) {
  const rows = wish.status === 'accepted' ? partsLoad(db, wish) : [];
  if (!nothingPrinted(rows)) return false;
  rows.forEach((r, i) => {
    db.prepare('UPDATE wish_parts SET given_up = 0 WHERE id = ?').run(r.id);
    givenForget(db, r.id);
    entryFollow(db, wish, { ...r, given_up: 0 }, i, { ...r, done_qty: r.qty });
  });
  return true;
}

/**
 * Reminders of removed rows go (with their small parts), sliced files stay in the queue without the wish; the wish points at an entry that still exists.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @param {import('./wish-parts.js').WishPart[]} before
 * @param {import('./wish-parts.js').WishPart[]} rows
 * @returns {void}
 */
export function entriesRemove(db, wishId, before, rows) {
  const kept = new Set(rows.map((r) => r.id));
  const gone = before.filter((o) => o.id !== null && !kept.has(o.id));
  const entries = gone.flatMap((o) => db.prepare('SELECT * FROM planned_prints WHERE wish_part_id = ?').all(o.id));
  for (const e of entries) {
    if (e.file) { db.prepare('UPDATE planned_prints SET wish_id = NULL, wish_part_id = NULL WHERE id = ?').run(e.id); continue; }
    try { db.prepare('DELETE FROM planned_parts WHERE planned_id = ?').run(e.id); } catch { /* table missing (older database) */ }
    db.prepare('DELETE FROM planned_prints WHERE id = ?').run(e.id);
  }
  if (!entries.length) return;
  db.prepare(`UPDATE wishes SET planned_id = (SELECT MIN(id) FROM planned_prints WHERE wish_id = wishes.id)
    WHERE id = ? AND planned_id IS NOT NULL AND planned_id NOT IN (SELECT id FROM planned_prints WHERE wish_id = wishes.id)`).run(wishId);
}

/**
 * Which reminder a linked sliced file replaces, and so which row and how many pieces it prints. With several rows the row is never guessed:
 * the reminder of the row is named, or only one row is open.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @param {unknown} noteId the reminder the person tapped
 * @param {number[]} ids the entries with a file that are linked
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {{ note: Record<string, any>|null, partId: number|null, qty: number, exact: boolean }} exact: only the open pieces of one row
 */
export function linkTarget(db, wish, noteId, ids, HttpError) {
  const notes = /** @type {Record<string, any>[]} */ (db.prepare('SELECT * FROM planned_prints WHERE wish_id = ? AND file IS NULL AND COALESCE(done, 0) = 0')
    .all(wish.id)).filter((n) => !ids.includes(n.id));
  const rows = partsLoad(db, wish), several = rows.length > 1;
  if (noteId && !notes.some((n) => n.id === Number(noteId))) throw new HttpError(409, 'Diesen Eintrag gibt es nicht mehr. Lade die Seite neu.');
  if (!noteId && notes.length > 1) {
    throw new HttpError(400, 'Dieser Wunsch hat mehrere Einträge ohne Datei. Tippe in der Warteschlange beim passenden Teil auf „Druckdatei verknüpfen“.');
  }
  const note = notes.find((n) => n.id === Number(noteId)) ?? notes[0] ?? null;
  if (note) return { note, partId: note.wish_part_id ?? null, qty: Math.max(1, Number(note.qty) || 1), exact: several };
  const open = rows.filter((r) => openOf(r) > 0);
  if (several && open.length !== 1) throw new HttpError(400, 'Bei mehreren offenen Zeilen verknüpfst du die Datei am Eintrag der Zeile.');
  const qty = several ? openOf(open[0]) : Math.max(1, Number(wish.qty) || 1);
  return { note: null, partId: several ? open[0].id : null, qty, exact: several };
}

/**
 * Queue a sliced file for a wish: one set of entries per row with open pieces, each linked to its row, so finished pieces count for that row.
 * Without stored rows (or with nothing open: print everything again) one set over the whole quantity, without a link.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @param {(qty: number) => number[]} add puts the file into the queue, returns the new entries
 * @returns {number[]}
 */
export function planFile(db, wish, add) {
  const rows = partsLoad(db, { ...wish, status: 'accepted' }).filter((r) => r.id !== null && openOf(r) > 0);
  if (!rows.length) return add(Number(wish.qty));
  const link = db.prepare('UPDATE planned_prints SET wish_part_id = ?, name = name || ? WHERE id = ?');
  return rows.flatMap((r) => {
    const ids = add(openOf(r));
    for (const id of ids) link.run(r.id, rows.length > 1 ? ` · ${rowLabel(r)}` : '', id);
    return ids;
  });
}
