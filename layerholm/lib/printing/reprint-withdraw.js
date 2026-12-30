// A failed print answered "yes, print the missing parts again" is deleted or rated good: a reprint that has not started goes with it, and the wish
// counts as before the failure. Other counts move such a reprint along. The undo record
// goes into the trash entry, restoring the print brings the queue entry back (lib/db/trash.js).
import { projectReopen } from '../guests/wish-state.js';
import { finishRest, countsByNumber } from '../guests/wish-given.js';
import { partsStored, openOf } from '../guests/wish-parts.js';

/** @typedef {import('../core/types.js').Db} Db */

/**
 * Was the reprint begun: fetched for printing, a copy ticked off since the answer, fewer pieces open than were lost, or a job running for it?
 * @param {any} core
 * @param {Record<string, any>} entry queue entry
 * @param {Record<string, any>} r the answer
 * @returns {boolean}
 */
function started(core, entry, r) {
  if (entry.fetched_at || (entry.wish_id && entry.qty < (r.missing || 1))) return true;
  if (core.db.prepare('SELECT 1 FROM queue_ticks WHERE planned_id = ? AND planned_created = ? AND julianday(at) > julianday(?)').get(entry.id, entry.created_at, r.at)) return true;
  const jobs = core.db.prepare("SELECT * FROM printer_jobs WHERE state IN ('RUNNING', 'PAUSE')").all();
  const items = jobs.length ? core.getAssist().plannedList().items : [];
  return jobs.some((/** @type {any} */ job) => core.matchJob(job, items)?.id === entry.id);
}

/**
 * The lost pieces of a row count as printed again.
 * @param {Db} db
 * @param {number} partId row of the parts list
 * @param {number} lost
 * @returns {{ part: { id: number, done_qty: number }, wish: any, open: number, need: number }|null}
 */
export function rowBack(db, partId, lost) {
  const wishId = db.prepare('SELECT wish_id FROM wish_parts WHERE id = ?').get(partId)?.wish_id;
  const wish = wishId ? db.prepare('SELECT * FROM wishes WHERE id = ?').get(wishId) : null;
  const row = wish && ['accepted', 'printed'].includes(String(wish.status)) ? partsStored(db, Number(wishId)).find((x) => x.id === partId) : null;
  if (!row || !wish) return null;
  const need = row.qty - row.given_up, done = Math.min(need, row.done_qty + lost);
  db.prepare('UPDATE wish_parts SET done_qty = ? WHERE id = ?').run(done, partId);
  return { part: { id: partId, done_qty: row.done_qty }, wish: { id: wish.id, status: wish.status }, open: openOf({ ...row, done_qty: done }), need };
}

/**
 * Take the lost copies off the reprint entry; an entry made by the answer goes when nothing is left on it.
 * @param {Db} db
 * @param {Record<string, any>} entry
 * @param {Record<string, any>} r the answer
 * @param {{ open: number, need: number }|null} row null: no wish, one copy was added
 * @param {boolean} gone the print goes, or counts by its number of parts: an entry made for a plate count goes with it
 */
function entryBack(db, entry, r, row, gone) {
  const open = row ? row.open : entry.qty - 1;
  if (gone && r.made && r.counted !== null && r.counted !== undefined) { db.prepare('DELETE FROM planned_prints WHERE id = ?').run(entry.id); return; }
  if (open > 0) {
    const ticked = row ? Math.max(0, row.need - open) : entry.ticked_qty + 1;
    db.prepare('UPDATE planned_prints SET qty = ?, ticked_qty = ? WHERE id = ?').run(open, ticked, entry.id);
  } else if (r.made) db.prepare('DELETE FROM planned_prints WHERE id = ?').run(entry.id);
  else db.prepare('UPDATE planned_prints SET done = 1 WHERE id = ?').run(entry.id);
}

/** The row of the parts list an entry prints. @param {Db} db @param {Record<string, any>} entry @returns {number} */
const partOf = (db, entry) => Number(entry.wish_part_id ?? partsStored(db, Number(entry.wish_id))[0]?.id);

/**
 * Before a print is deleted, or when it is rated good: take back what "yes" queued for it, as far as it has not started.
 * @param {any} core
 * @param {number} printId
 * @param {boolean} [good] rated good: all lost pieces count as printed; deleted: only what "yes" took off comes back
 * @returns {Record<string, any>|null} what restoring the print has to put back
 */
export function reprintWithdraw(core, printId, good = false) {
  const { db } = core;
  const r = db.prepare('SELECT * FROM print_reprints WHERE print_id = ? AND again IN (1, 2)').get(printId);
  if (!r) return null;
  const entry = r.again === 1 ? db.prepare('SELECT * FROM planned_prints WHERE id = ? AND created_at = ?').get(r.planned_id, r.planned_created) : null;
  if (r.again === 1 && (!entry || entry.done || started(core, entry, r))) return null;
  // again = 2: the reprint entry was deleted before, only the row still misses the pieces
  const partId = entry?.wish_id ? partOf(db, entry) : r.again === 2 ? Number(r.planned_id) : null;
  const byNumber = countsByNumber(db, printId); // then wish-counted.js adds the good parts, not this
  const row = partId ? rowBack(db, partId, (good && !byNumber ? r.missing : r.counted ?? r.missing) ?? 1) : null;
  if (partId && !row) return null;
  if (entry) entryBack(db, entry, r, row, !good || byNumber);
  if (row) finishRest(db, db.prepare('SELECT * FROM wishes WHERE id = ?').get(row.wish.id));
  return { print: printId, entry, part: row?.part ?? null, wish: row?.wish ?? null };
}

/**
 * Put the queue entry back as it was; if its number is taken meanwhile it gets a new one and the answer follows.
 * @param {Db} db
 * @param {number} printId
 * @param {Record<string, any>} saved
 */
function entryAgain(db, printId, saved) {
  if (db.prepare('SELECT 1 FROM planned_prints WHERE id = ? AND created_at = ?').get(saved.id, saved.created_at)) {
    db.prepare('UPDATE planned_prints SET qty = ?, ticked_qty = ?, done = ? WHERE id = ?').run(saved.qty, saved.ticked_qty, saved.done, saved.id);
    return;
  }
  const taken = db.prepare('SELECT 1 FROM planned_prints WHERE id = ?').get(saved.id);
  const cols = Object.keys(saved).filter((c) => !(taken && c === 'id'));
  const added = db.prepare(`INSERT INTO planned_prints (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => saved[c]));
  db.prepare('UPDATE print_reprints SET planned_id = ? WHERE print_id = ? AND again = 1').run(Number(added.lastInsertRowid), printId);
}

/**
 * The deleted print comes back: so does its reprint.
 * @param {Db} db
 * @param {Record<string, any>|null|undefined} saved record of reprintWithdraw
 */
export function reprintBack(db, saved) {
  if (!saved) return;
  if (saved.entry) entryAgain(db, saved.print, saved.entry);
  if (!saved.part) return;
  db.prepare('UPDATE wish_parts SET done_qty = MIN(done_qty, ?) WHERE id = ?').run(saved.part.done_qty, saved.part.id);
  if (saved.wish.status !== 'accepted') return;
  const reopened = db.prepare("UPDATE wishes SET status = 'accepted' WHERE id = ? AND status = 'printed'").run(saved.wish.id);
  if (reopened.changes) projectReopen(db, saved.wish.id);
}

/**
 * The open pieces of a row and its waiting entry move to another number of lost pieces.
 * @param {Db} db
 * @param {Record<string, any>|null} entry waiting reprint entry, null: it was deleted before
 * @param {number} partId
 * @param {number} delta more (positive) or fewer lost pieces
 */
function rowMove(db, entry, partId, delta) {
  const row = rowBack(db, partId, -delta);
  if (row && entry) db.prepare('UPDATE planned_prints SET qty = ?, ticked_qty = ? WHERE id = ?').run(Math.max(1, row.open), Math.max(0, row.need - row.open), entry.id);
}

/**
 * The counts of a failed print changed: a reprint that has not started follows. Without a wish the entry prints the plate again, whatever is missing.
 * @param {any} core
 * @param {Record<string, any>} r the answer
 * @param {Record<string, any>} after the print as it will be
 */
function countsFollow(core, r, after) {
  const { db } = core, missing = after.parts_total ? after.parts_total - (after.parts_ok || 0) : null;
  if (!missing || missing < 0 || missing === r.missing) return;
  const entry = r.again === 1 ? db.prepare('SELECT * FROM planned_prints WHERE id = ? AND created_at = ?').get(r.planned_id, r.planned_created) : null;
  if (r.again === 1 && (!entry || entry.done || started(core, entry, r))) return;
  const partId = entry?.wish_id ? partOf(db, entry) : r.again === 2 ? Number(r.planned_id) : null;
  // a plate count that took nothing off the row moves nothing
  if (partId && r.counted !== 0) rowMove(db, entry, partId, missing - (r.missing || 1));
  db.prepare('UPDATE print_reprints SET missing = ? WHERE print_id = ?').run(missing, after.id);
}

/**
 * A print answered "yes" is rated anew: good takes a waiting reprint back (again = 3: failed once more, the app asks again), other counts move it.
 * Call inside the transaction of the change.
 * @param {any} core
 * @param {Record<string, any>} before print before the change
 * @param {Record<string, any>} changes changed columns
 */
export function reprintRated(core, before, changes) {
  const { db } = core, after = { ...before, ...changes };
  const r = db.prepare('SELECT * FROM print_reprints WHERE print_id = ? AND again IN (1, 2)').get(before.id);
  // an open outcome is no rating yet
  if (!r || after.open_outcome || ['success', 'flawed', 'parts_ok', 'parts_total'].every((k) => after[k] === before[k])) return;
  if (after.success !== 1 && !after.flawed) countsFollow(core, r, after);
  else if (reprintWithdraw(core, before.id, true)) {
    db.prepare('UPDATE print_reprints SET again = 3, planned_id = NULL, planned_created = NULL WHERE print_id = ?').run(before.id);
  }
}
