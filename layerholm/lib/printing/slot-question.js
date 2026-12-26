// Another spool put into a slot the running print has already printed from, while the printer prints from another one: nobody can tell
// whether it was in from the start or has just been swapped, so the app asks (public/ams.js). "Swapped" needs nothing: the slot history
// splits at this point. "From the start" corrects it. Without an answer it stays with "swapped". Part of lib/inventory/ams-occupancy.js.
import { fedFrom, countFromStart } from './order-history.js';
import { spoolName } from '../core/fallback-role.js';
import { jsonOr } from '../util/util.js';

/** The running job of the printer the unit belongs to. @param {any} db @param {Record<string, any>} unit @returns {any} */
function runningJob(db, unit) {
  const job = db.prepare('SELECT * FROM printer_jobs WHERE printer_id = ? ORDER BY id DESC LIMIT 1').get(unit.printer_id ?? 0);
  return job && !job.ended_at && job.tray_log ? job : null;
}

/**
 * The spool the running print has printed with from this slot, if the printer prints from somewhere else now.
 * @param {any} db
 * @param {Record<string, any>} unit
 * @param {number} slot
 * @returns {number|null}
 */
export function fedSpool(db, unit, slot) {
  const job = runningJob(db, unit);
  return job ? fedFrom(jsonOr(job.tray_log, []), `${unit.id}:${slot}`)?.spool ?? null : null;
}

/**
 * The user says the spool now in the slot was in it from the start: the whole print counts for it.
 * @param {{ db: any, getRow: (table: string, id: number) => any, spoolLabel: (spool: object) => string }} core
 * @param {Record<string, any>} unit
 * @param {number} slot
 * @param {number} spool right spool
 * @returns {void}
 */
export function countsFromStart(core, unit, slot, spool) {
  const { db } = core, job = runningJob(db, unit);
  if (!job) return;
  const log = jsonOr(job.tray_log, []), wrong = countFromStart(log, `${unit.id}:${slot}`, spool, job.percent);
  if (!wrong) return;
  db.prepare('UPDATE printer_jobs SET tray_log = ? WHERE id = ?').run(JSON.stringify(log), job.id);
  const right = spoolName(core, spool);
  db.prepare('INSERT INTO job_events (job_id, ts, kind, title, text) VALUES (?, ?, ?, ?, ?)').run(job.id, new Date().toISOString(), 'info', 'Rolle korrigiert',
    `Im Fach steht jetzt ${right} statt ${spoolName(core, wrong)}. Du sagst, die Rolle war von Anfang an drin, darum zählt der ganze Druck für ${right}.`);
}
