// "Do not print again" on a print wish can be taken back: the print is deleted, brought back or rated again (lib/printing/reprint.js answers it).
// Such an answer keeps in print_reprints: again = 0, planned_id = row of the parts list, planned_created = plate, missing = lost pieces.
// One piece needs all plates, so a row gives up as many pieces as its worst plate has lost, not the sum of the plates.
import { partsLoad, partsStored, nothingPrinted, openOf } from './wish-parts.js';
import { entryFollow } from './wish-parts-queue.js';
import { projectReopen, projectFinish } from './wish-state.js';
import { pickupTakeBack } from '../gateway/gateway-pickup.js';
import { nowIso } from '../core/input-values.js';

/** Plate of a queue entry as the answer remembers it; '' without a sliced file. @param {Record<string, any>|undefined} entry @returns {string} */
export const plateKey = (entry) => (entry?.file ? `p${entry.plate}` : '');

/** Lost pieces of the worst plate of a row; only answers whose print still exists and still counts as lost. */
const MOST_SQL = `SELECT MAX(n) AS n FROM (SELECT SUM(COALESCE(r.missing, 1)) AS n FROM print_reprints r JOIN prints p ON p.id = r.print_id
  WHERE r.again = 0 AND r.planned_id = ? AND p.success = 0 AND COALESCE(p.flawed, 0) = 0 AND COALESCE(p.open_outcome, 0) = 0
  GROUP BY r.planned_created)`;

/** @param {import('../core/types.js').Db} db @param {number} rowId @returns {number} */
const most = (db, rowId) => Number(db.prepare(MOST_SQL).get(rowId)?.n) || 0;

/**
 * Pieces given up move by this many (negative: they count as printed again). Never more than the row has printed or given up.
 * @param {import('../core/types.js').Db} db
 * @param {number} rowId row of the parts list
 * @param {number} delta
 * @param {boolean} [uncounted] the lost pieces of this print never counted as printed (wish-counted.js): they leave the open ones
 * @returns {void}
 */
function shift(db, rowId, delta, uncounted = false) {
  const wishId = delta && db.prepare('SELECT wish_id FROM wish_parts WHERE id = ?').get(rowId)?.wish_id;
  const wish = wishId ? db.prepare('SELECT * FROM wishes WHERE id = ?').get(wishId) : null;
  if (!wish || !['accepted', 'printed'].includes(String(wish.status))) return;
  const row = partsLoad(db, wish).find((r) => r.id === rowId);
  if (!row) return;
  const open = uncounted && delta > 0 ? Math.min(delta, openOf(row)) : 0;
  const n = delta > 0 ? open + Math.min(delta - open, row.done_qty) : -Math.min(-delta, row.given_up);
  if (!n) return;
  const done = uncounted ? row.done_qty - Math.max(0, n - open) : row.done_qty - n;
  db.prepare('UPDATE wish_parts SET done_qty = ?, given_up = ? WHERE id = ?').run(done, row.given_up + n, rowId);
  db.prepare('UPDATE wishes SET updated_at = ? WHERE id = ?').run(nowIso(), wish.id);
  reopenEmpty(db, wish);
  if (uncounted) rowSettle(db, Number(wish.id), row);
  else if (n > 0) finishRest(db, wish);
}

/**
 * A row moved by the count of a print: its queue entries follow; nothing open prints the wish, something open again opens it.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @param {import('./wish-parts.js').WishPart} old the row before the change
 * @returns {void}
 */
export function rowSettle(db, wishId, old) {
  const wish = db.prepare('SELECT * FROM wishes WHERE id = ?').get(wishId);
  const rows = partsStored(db, wishId), index = rows.findIndex((r) => r.id === old.id);
  if (!wish || index < 0) return;
  const linked = 'SELECT 1 FROM planned_prints WHERE wish_part_id = ? OR (? = 0 AND wish_id = ? AND wish_part_id IS NULL)';
  if (db.prepare(linked).get(old.id, index, wishId)) entryFollow(db, wish, rows[index], index, old);
  db.prepare('UPDATE wishes SET updated_at = ? WHERE id = ?').run(nowIso(), wishId);
  if (!openOf(rows[index])) finishRest(db, wish);
  else if (db.prepare("UPDATE wishes SET status = 'accepted' WHERE id = ? AND status = 'printed'").run(wishId).changes) {
    projectReopen(db, wishId);
    pickupTakeBack(db, wish);
  }
}

/** Is the print one whose pieces are counted by their number (wish-counted.js)? @param {import('../core/types.js').Db} db @param {number} printId */
export function countsByNumber(db, printId) {
  try { return Boolean(db.prepare('SELECT wish_part_id FROM prints WHERE id = ?').get(printId)?.wish_part_id); } catch { return false; /* partial database */ }
}

/**
 * Nothing is left to print after giving up (the reprint entry was deleted, so no entry will ever finish): the wish is printed.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @returns {void}
 */
export function finishRest(db, wish) {
  const rows = partsLoad(db, wish);
  if (wish.status !== 'accepted' || nothingPrinted(rows) || rows.some((r) => r.done_qty < r.qty - r.given_up)) return;
  if (db.prepare('SELECT 1 FROM planned_prints WHERE wish_id = ? AND done = 0').get(wish.id)) return;
  db.prepare("UPDATE wishes SET status = 'printed' WHERE id = ?").run(wish.id);
  projectFinish(db, Number(wish.id));
}

/**
 * A printed wish of which nothing is printed any more is only accepted: its project and the pickup go back.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @returns {void}
 */
function reopenEmpty(db, wish) {
  if (wish.status !== 'printed' || !nothingPrinted(partsLoad(db, wish))) return;
  db.prepare("UPDATE wishes SET status = 'accepted' WHERE id = ?").run(wish.id);
  projectReopen(db, Number(wish.id));
  pickupTakeBack(db, wish);
}

/** Rows with a "no" whose last plate is recorded: printed pieces, no entry of the row open any more. */
const WAITING_SQL = `SELECT DISTINCT t.id, t.given_up FROM print_reprints r JOIN wish_parts t ON t.id = r.planned_id JOIN wishes w ON w.id = t.wish_id
  WHERE r.again = 0 AND w.status IN ('accepted', 'printed') AND t.done_qty > 0 AND NOT EXISTS (SELECT 1 FROM planned_prints e
    WHERE e.wish_id = w.id AND e.done = 0 AND (e.wish_part_id = t.id OR e.wish_part_id IS NULL))`;

/**
 * "No" answered before every plate was recorded: nothing was printed to take pieces from. It takes effect now.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function givenSettle(db) {
  let rows = [];
  try { rows = db.prepare(WAITING_SQL).all(); } catch { return; /* partial database */ }
  for (const r of rows) shift(db, Number(r.id), Math.max(0, most(db, Number(r.id)) - Number(r.given_up)));
}

/**
 * Make a change that touches the lost pieces of a row and give up exactly the difference.
 * @template T
 * @param {import('../core/types.js').Db} db
 * @param {number} rowId
 * @param {() => T} change
 * @param {() => boolean} [uncounted] see shift; asked after the change (a restored print is only there then)
 * @returns {T}
 */
export function givenShift(db, rowId, change, uncounted = () => false) {
  const before = most(db, rowId), out = change();
  shift(db, rowId, most(db, rowId) - before, uncounted());
  return out;
}

/**
 * The same for a change of one print (deleted, brought back, rated again); a print without such an answer is just changed.
 * @template T
 * @param {import('../core/types.js').Db} db
 * @param {number} printId
 * @param {() => T} change
 * @returns {T}
 */
export function givenAround(db, printId, change) {
  const rowId = db.prepare('SELECT planned_id FROM print_reprints WHERE print_id = ? AND again = 0').get(printId)?.planned_id;
  const was = countsByNumber(db, printId);
  return rowId ? givenShift(db, Number(rowId), change, () => was || countsByNumber(db, printId)) : change();
}

/**
 * The counts of an answered print were changed: the answer follows. A print rated "good" keeps them for the way back.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} before print before the change
 * @param {Record<string, any>} changes changed columns
 * @returns {void}
 */
export function answerCounts(db, before, changes) {
  const after = { ...before, ...changes };
  if (after.success !== 0 || after.open_outcome || (after.parts_total === before.parts_total && after.parts_ok === before.parts_ok)) return;
  const lost = after.parts_total ? after.parts_total - (after.parts_ok || 0) : null;
  db.prepare('UPDATE print_reprints SET missing = ? WHERE print_id = ? AND again = 0').run(lost, before.id);
}
