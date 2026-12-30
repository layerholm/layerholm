// A print recorded by hand for a wish with a stated number of parts on the plate counts its good parts on the row of the wish.
// The print keeps the row (wish_part_id) and what it put there (wish_counted), so deleting, restoring and rating it anew move exactly that.
import { partsFollow, partsStored, openOf } from './wish-parts.js';
import { rowSettle } from './wish-given.js';
import { openOutcomeSql } from '../db/open-print.js';
import { rowBack } from '../printing/reprint-withdraw.js';

/** @typedef {import('../core/types.js').Db} Db */

/** Good parts of a counting print: the whole plate if good or flawed, else the good ones; none while its outcome is open (unrated). @param {any} p @returns {number} */
function goodOf(p) {
  if (p.unrated) return 0;
  return p.success === 1 || p.flawed ? Number(p.parts_total) || 0 : Number(p.parts_ok) || 0;
}

/** The wish a row of a parts list belongs to, if it still takes prints. @param {Db} db @param {number} partId @returns {Record<string, any>|undefined} */
const wishOfRow = (db, partId) => db.prepare(`SELECT w.* FROM wish_parts t JOIN wishes w ON w.id = t.wish_id
  WHERE t.id = ? AND w.status IN ('accepted', 'printed')`).get(partId);

/**
 * Bring the row of the wish to what the print says now. A print that is deleted or moved to another project counts nothing.
 * Call inside the transaction of the change.
 * @param {Db} db
 * @param {number} printId
 * @param {boolean} [gone] the print is being deleted
 * @returns {void}
 */
export function wishRecount(db, printId, gone = false) {
  const p = db.prepare(`SELECT *, ${openOutcomeSql('prints')} AS unrated FROM prints WHERE id = ?`).get(printId);
  const wish = p?.wish_part_id ? wishOfRow(db, Number(p.wish_part_id)) : undefined;
  if (!p || !wish) return;
  const counted = Number(p.wish_counted) || 0, want = gone || wish.project_id !== p.project_id ? 0 : goodOf(p);
  if (want === counted) return;
  partsFollow(db);
  const row = partsStored(db, Number(wish.id)).find((r) => r.id === Number(p.wish_part_id));
  if (!row) return;
  const n = want > counted ? Math.min(want - counted, openOf(row)) : -Math.min(counted - want, row.done_qty);
  rowBack(db, Number(row.id), n);
  db.prepare('UPDATE prints SET wish_counted = ? WHERE id = ?').run(want > counted ? counted + n : want, printId);
  rowSettle(db, Number(wish.id), row);
}

/**
 * A new print counts for a wish if a person recorded it with a number of parts, in the project of exactly one open wish with one row.
 * @param {Db} db
 * @param {number} printId
 * @param {Record<string, any>} body input of the print
 * @returns {void}
 */
export function wishCountStart(db, printId, body) {
  if (body.job_id || !(Number(body.parts_total) > 0) || db.prepare('SELECT 1 FROM printer_jobs WHERE print_id = ?').get(printId)) return;
  const project = db.prepare('SELECT project_id FROM prints WHERE id = ?').get(printId)?.project_id;
  const wishes = project ? db.prepare("SELECT id FROM wishes WHERE project_id = ? AND status IN ('accepted', 'printed')").all(project) : [];
  const rows = wishes.length === 1 ? partsStored(db, Number(wishes[0].id)) : [];
  if (rows.length !== 1) return;
  db.prepare('UPDATE prints SET wish_part_id = ?, wish_counted = 0 WHERE id = ?').run(rows[0].id, printId);
  wishRecount(db, printId);
}

/** A print is back from the trash: nothing of it is on the row, so it counts anew. @param {Db} db @param {number} printId @returns {void} */
export function wishCountAgain(db, printId) {
  db.prepare('UPDATE prints SET wish_counted = 0 WHERE id = ? AND wish_part_id IS NOT NULL').run(printId);
  wishRecount(db, printId);
}
