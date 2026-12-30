// What the Spoolman interface deducted while a print that is not booked yet was running: remembered per spool and job (table
// spoolman_job_use), so that booking the print later takes only the difference off the spool – every gram once. A row names the
// jobs it may belong to (several printers on one device cannot be told apart); the first one booked takes it.
import { round2 } from '../util/util.js';
import { restRound } from './spool-booking.js';
import { withSpool } from '../db/trashed-spool.js';

/** Below this an amount counts as nothing (cent precision) */
const NOTHING_G = 0.005;

/**
 * Remember a deduction the interface just made; consecutive reports of the same jobs into the same usage line add up.
 * @param {any} db
 * @param {{ spool: number, line: number, grams: number, jobs: number[] }} use line = id in usage_log, grams = really deducted
 */
export function noteJobUse(db, { spool, line, grams, jobs }) {
  if (!(grams > NOTHING_G)) return;
  const list = JSON.stringify([...jobs].sort((a, b) => a - b));
  const same = db.prepare('SELECT id FROM spoolman_job_use WHERE spool_id = ? AND usage_id = ? AND jobs = ?').get(spool, line, list);
  if (same) db.prepare('UPDATE spoolman_job_use SET grams = ROUND(grams + ?, 2) WHERE id = ?').run(grams, same.id);
  else db.prepare('INSERT INTO spoolman_job_use (spool_id, usage_id, grams, jobs) VALUES (?, ?, ?, ?)').run(spool, line, round2(grams), list);
}

/** Grams reported on this spool while the job ran that its booking will take over. @param {any} db @param {number} job @param {number} spool @returns {number} */
export const reportedForJob = (db, job, spool) => Number(db.prepare(`SELECT COALESCE(SUM(u.grams), 0) AS g FROM spoolman_job_use u, json_each(u.jobs) c
  WHERE c.value = ? AND u.spool_id = ?`).get(job, spool).g);

/**
 * Of these rows those that only this booking can settle: on a spool the print does not name, not weighed or corrected since (then the
 * spool is right already), and every job they may belong to is this one or booked.
 * @param {any} db
 * @param {any[]} rows
 * @param {number[]} named spools of the print
 * @param {number} job the job being booked, 0 = booked already
 * @returns {any[]}
 */
function strayRows(db, rows, named, job) {
  const booked = db.prepare('SELECT 1 FROM printer_jobs WHERE id = ? AND print_id IS NOT NULL');
  return rows.filter((r) => r.grams > NOTHING_G && !named.includes(r.spool_id) && !handAfter(db, r.spool_id, r.usage_id)
    && JSON.parse(r.jobs).every((id) => id === job || !!booked.get(id)));
}

/**
 * Before booking a job: grams the printer reported on spools the print does not name (the printer may have had the wrong spool active).
 * @param {any} db
 * @param {number} job
 * @param {number[]} named spools of the print
 * @returns {Array<{ spool_id: number, grams: number }>} one line per spool
 */
export function strayReports(db, job, named) {
  const rows = db.prepare('SELECT DISTINCT u.* FROM spoolman_job_use u, json_each(u.jobs) c WHERE c.value = ? ORDER BY u.id').all(job);
  const sums = new Map();
  for (const r of strayRows(db, rows, named, job)) sums.set(r.spool_id, round2((sums.get(r.spool_id) || 0) + r.grams));
  return [...sums].map(([spool_id, grams]) => ({ spool_id, grams }));
}

/**
 * The person says the report on these spools was wrong: they get the grams back and the report leaves the usage log. Call inside the
 * booking's transaction, after the jobs are linked to the print.
 * @param {any} db
 * @param {number} printId
 * @param {unknown} chosen chosen spools as sent
 */
export function returnStrayUse(db, printId, chosen) {
  const spools = Array.isArray(chosen) ? chosen.map(Number) : [];
  const named = db.prepare('SELECT spool_id FROM print_items WHERE print_id = ?').all(printId).map((i) => i.spool_id);
  for (const row of strayRows(db, rowsOf(db, printId), named, 0)) {
    if (spools.includes(row.spool_id)) withSpool(db, row.spool_id, () => takeRow(db, row, row.grams));
  }
}

/** Rows that may belong to a job of this print. @param {any} db @param {number} printId @returns {any[]} */
const rowsOf = (db, printId) => db.prepare(`SELECT DISTINCT u.* FROM spoolman_job_use u, json_each(u.jobs) c
  JOIN printer_jobs j ON j.id = c.value WHERE j.print_id = ? ORDER BY u.id`).all(printId);

/** Weighed, corrected or booked out since that line: the spool already shows it. @param {any} db @param {number} spool @param {number} line */
const handAfter = (db, spool, line) => !!db.prepare(`SELECT 1 FROM usage_log WHERE spool_id = ? AND id > ?
  AND source NOT IN ('print', 'print-undo', 'spoolman', 'opened')`).get(spool, line);

/** The interface's usage line gives these grams to the print. @param {any} db @param {number} line @param {number} grams */
function shrinkLine(db, line, grams) {
  db.prepare('UPDATE usage_log SET delta_g = ROUND(delta_g + ?, 2) WHERE id = ?').run(grams, line);
  db.prepare('DELETE FROM usage_log WHERE id = ? AND delta_g > ?').run(line, -NOTHING_G);
}

/**
 * Put the grams of one row back on its spool (the booking that follows deducts them with the print).
 * @param {any} db
 * @param {any} row
 * @param {number} want grams of the print on this spool still to cover
 * @returns {{ grams: number, shown: number }} grams taken over; shown = the part a later weighing or correction already covers
 */
function takeRow(db, row, want) {
  const grams = round2(Math.min(want, row.grams));
  const shown = handAfter(db, row.spool_id, row.usage_id) ? grams : 0;
  db.prepare("UPDATE spools SET remaining_g = ROUND(remaining_g + ?, 2) WHERE id = ? AND status <> 'empty' AND remaining_g IS NOT NULL").run(grams, row.spool_id);
  shrinkLine(db, row.usage_id, grams);
  db.prepare('UPDATE spoolman_job_use SET grams = ? WHERE id = ?').run(restRound(row.grams - grams), row.id);
  return { grams, shown };
}

/**
 * Take over what the interface deducted for the jobs of this print, at most the print's grams per spool. Call inside the booking's
 * transaction, before the spools are charged; call the result once they are.
 * @param {any} db
 * @param {number} printId print the jobs are linked to
 * @param {Array<{ spool_id: number, grams: number }>} items positions of the print
 * @returns {() => void} finishes the take-over
 */
export function takeJobUse(db, printId, items) {
  const done = new Set(), shown = take(db, printId, items, done);
  return () => shareJobUse(db, printId, done, shown);
}

/**
 * Take over for the spools of these positions that are not handled yet.
 * @param {any} db
 * @param {number} printId
 * @param {Array<{ spool_id: number, grams: number }>} items
 * @param {Set<number>} done spools handled before; the spools handled here are added
 * @returns {Map<number, number>} spool → grams a weighing already showed (they must not come back when the print is deleted)
 */
function take(db, printId, items, done) {
  const want = new Map(), shown = new Map();
  for (const item of items) {
    if (!done.has(item.spool_id)) want.set(item.spool_id, round2((want.get(item.spool_id) || 0) + Number(item.grams)));
  }
  for (const row of rowsOf(db, printId)) {
    const left = want.get(row.spool_id);
    if (!(left > NOTHING_G)) continue;
    const taken = takeRow(db, row, left);
    want.set(row.spool_id, round2(left - taken.grams));
    if (taken.shown) shown.set(row.spool_id, round2((shown.get(row.spool_id) || 0) + taken.shown));
  }
  for (const spool of want.keys()) done.add(spool);
  return shown;
}

/**
 * The booking is written: take over for spools a replacement split added, note what must not come back, and let go of what is left
 * for these jobs (reported beyond the print).
 * @param {any} db
 * @param {number} printId
 * @param {Set<number>} done spools handled before the booking
 * @param {Map<number, number>} shown of those, what a weighing already showed
 */
function shareJobUse(db, printId, done, shown) {
  const added = take(db, printId, db.prepare('SELECT spool_id, grams FROM print_items WHERE print_id = ?').all(printId), done);
  for (const [spool, grams] of [...shown, ...added]) {
    db.prepare(`UPDATE print_items SET deducted_g = MAX(0, ROUND(COALESCE(deducted_g, grams) - ?, 2))
      WHERE id = (SELECT id FROM print_items WHERE print_id = ? AND spool_id = ? ORDER BY id LIMIT 1)`).run(grams, printId, spool);
  }
  const booked = db.prepare('SELECT id FROM printer_jobs WHERE print_id = ?').all(printId).map((job) => job.id);
  for (const row of rowsOf(db, printId)) {
    const others = JSON.parse(row.jobs).filter((id) => !booked.includes(id));
    if (others.length && row.grams > NOTHING_G) db.prepare('UPDATE spoolman_job_use SET jobs = ? WHERE id = ?').run(JSON.stringify(others), row.id);
    else db.prepare('DELETE FROM spoolman_job_use WHERE id = ?').run(row.id);
  }
}
