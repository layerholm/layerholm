// Steps of a print that a process end may cut off: each gets a mark in alert_state, written together with the change that makes it
// due. A start of the app carries out what still carries a mark – only marks this version wrote, never older jobs. Part of
// lib/printing/orders.js.
//   book_due:<job>  the print file arrived while the print ran, or (Creality CFS, no file) the printer told the consumption: the automatic
//                   booking is not through yet. Without a file the mark keeps the plan, the printer may tell another print by then
//   end_due:<job>   the print ended, its booking, message or queue entry is not through yet ('queued' = the entry is ticked off)
//   tell_due:<job>  the end was not seen, the message about it is not stored yet
import { errorText, jsonOr } from '../util/util.js';

const BOOK = 'book_due:', END = 'end_due:', TELL = 'tell_due:';
/** A print that ended longer ago than this is booked without a message (like an unseen end, lib/printing/job-resume.js) */
const TELL_MAX_AGE_MS = 48 * 60 * 60 * 1000;

/**
 * Should a print finished late still be announced?
 * @param {Record<string, any>} job job
 * @returns {boolean}
 */
export const worthTelling = (job) => !job.dismissed && Date.now() - Date.parse(job.ended_at) < TELL_MAX_AGE_MS;

/**
 * What follows a saved print file: start warning, automatic booking.
 * @param {Record<string, any>} assist helpers (lib/bot/assist.js)
 * @param {number} jobId job
 * @param {boolean} fileInTime the file arrived while the print ran: book it even if the print has ended since
 * @returns {boolean} false = the booking failed
 */
export function bookOnFile(assist, jobId, fileInTime) {
  try { assist.checkJobStart(jobId); } catch (e) { console.error('Startwarnung:', errorText(e)); }
  try { assist.autoBook(jobId, { fileInTime }); return true; } catch (e) { console.error('Automatisch buchen:', errorText(e)); return false; }
}

/** Reasons that a spool named by the printer can settle */
const SPOOL_REASONS = ['no_spool', 'uncertain'];
/**
 * The printer names a slot: a booking that only lacked a certain spool is tried again. From then on that slot counts, whatever its colour.
 * @param {() => any} getAssist lib/bot/assist.js
 * @param {Record<string, any>} job running job
 */
export function bookOnSlot(getAssist, job) {
  const waiting = jsonOr(job.book_reason, []) || []; // an empty column parses to null
  if (job.print_id || job.dismissed || !waiting.length || !waiting.every((/** @type {any} */ g) => SPOOL_REASONS.includes(g.code))) return;
  try { getAssist().autoBook(job.id); } catch (e) { console.error('Automatisch buchen:', errorText(e)); }
}

/** Jobs that carry a mark. @param {import('../core/types.js').Db} db @param {string} prefix @returns {number[]} */
const idsOf = (db, prefix) => db.prepare('SELECT key FROM alert_state WHERE key GLOB ?').all(`${prefix}*`)
  .map((r) => Number(String(r.key).slice(prefix.length)));
/** A row of alert_state. @param {import('../core/types.js').Db} db @param {string} key @returns {any} */
const stateRow = (db, key) => db.prepare('SELECT value FROM alert_state WHERE key = ?').get(key);
/** Take a mark away. @param {import('../core/types.js').Db} db @param {string} key */
const drop = (db, key) => db.prepare('DELETE FROM alert_state WHERE key = ?').run(key);
/** A job by number. @param {import('../core/types.js').Db} db @param {number} id @returns {any} */
const jobOf = (db, id) => db.prepare('SELECT * FROM printer_jobs WHERE id = ?').get(id);
/**
 * The plan a booking mark keeps (a job without a print file, lib/inventory/cfs-debit.js).
 * @param {import('../core/types.js').Db} db
 * @param {number} jobId
 * @returns {{ plate: Record<string, any>, sug: Record<string, any> }|null}
 */
export const storedPlan = (db, jobId) => jsonOr(stateRow(db, `${BOOK}${jobId}`)?.value, null);
/** Run one missed step; a failure is logged and leaves the others alone. @param {string} what @param {() => any} step */
async function attempt(what, step) {
  try { await step(); } catch (e) { console.error(what, errorText(e)); }
}

/**
 * The steps of what a start of the app carries out.
 * @typedef {object} MissedSteps
 * @property {(jobId: number, endThrough: boolean) => Promise<any>} book endThrough = the end has passed without this booking
 * @property {(jobId: number) => Promise<any>} end
 * @property {(jobId: number) => Promise<any>} tell
 */

/**
 * One after the other: the start of a print is booked before its end.
 * @param {import('../core/types.js').Db} db
 * @param {{ book: number[], end: number[], tell: number[] }} marks
 * @param {MissedSteps} steps
 */
async function runMissed(db, marks, steps) {
  for (const id of marks.book) {
    const endThrough = !!jobOf(db, id)?.ended_at && !marks.end.includes(id);
    await attempt('Automatisch buchen nachholen:', () => steps.book(id, endThrough));
  }
  for (const id of marks.end) {
    if (!jobOf(db, id)?.ended_at) drop(db, `${END}${id}`); // deleted, or running again: its end comes anew
    else await attempt('Druckende nachholen:', () => steps.end(id));
  }
  for (const id of marks.tell) {
    const job = jobOf(db, id);
    // the message and its one-time key are stored together (lib/mail/notifications.js): with the key it is on its way
    if (job?.state === 'UNKNOWN' && worthTelling(job) && !stateRow(db, `n:job:${id}`)) await attempt('Druck-Meldung:', () => steps.tell(id));
    else drop(db, `${TELL}${id}`);
  }
}

/**
 * At the start: the marks, read now (before any printer message), carried out once all parts exist.
 * @param {import('../core/types.js').Db} db
 * @param {MissedSteps} steps
 */
function finishOpen(db, steps) {
  const marks = { book: idsOf(db, BOOK), end: idsOf(db, END), tell: idsOf(db, TELL) };
  if (marks.book.length || marks.end.length || marks.tell.length) setImmediate(() => runMissed(db, marks, steps));
}

/**
 * The marks.
 * @param {{ db: import('../core/types.js').Db, transaction: (fn: Function) => any }} deps
 * @returns {{ mark: (jobId: number) => void, markBook: (jobId: number, plan?: object) => void, markTell: (jobId: number) => void, booked: (jobId: number) => void,
 *   told: (jobId: number) => void, tickOff: (jobId: number, booked: boolean, queue: () => void) => void, meteredEnergy: (jobId: number) => void,
 *   finishOpen: (steps: MissedSteps) => void }}
 */
export function createEndDue({ db, transaction }) {
  /** Set or change a mark. @param {string} key @param {string} value */
  const set = (key, value = 'open') => db.prepare('INSERT OR REPLACE INTO alert_state (key, value) VALUES (?, ?)').run(key, value);
  /** The mark of an end. @param {number} jobId @returns {string|undefined} */
  const valueOf = (jobId) => stateRow(db, `${END}${jobId}`)?.value;

  /**
   * Last step of an end: tick off the queue entry, once. Entry and mark change together.
   * @param {number} jobId
   * @param {boolean} booked false = the booking failed: the mark stays for the next start
   * @param {() => void} queue ticks off the entry
   */
  function tickOff(jobId, booked, queue) {
    try {
      transaction(() => {
        if (valueOf(jobId) !== 'queued') queue();
        if (booked) drop(db, `${END}${jobId}`); else set(`${END}${jobId}`, 'queued');
      });
    } catch (e) { console.error('Warteschlange:', errorText(e)); }
  }
  /**
   * Power of a job finished late: the meter has moved on since (maybe for the next print), so only what was counted while it ran.
   * @param {number} jobId
   */
  function meteredEnergy(jobId) {
    db.prepare(`UPDATE printer_jobs SET energy_wh = ROUND(metered_wh, 1)
      WHERE id = ? AND energy_wh IS NULL AND energy_start_wh IS NOT NULL AND metered_wh > 0`).run(jobId);
  }
  return { mark: (jobId) => set(`${END}${jobId}`), markBook: (jobId, plan) => set(`${BOOK}${jobId}`, plan && JSON.stringify(plan)), markTell: (jobId) => set(`${TELL}${jobId}`),
    booked: (jobId) => drop(db, `${BOOK}${jobId}`), told: (jobId) => drop(db, `${TELL}${jobId}`), tickOff, meteredEnergy,
    finishOpen: (steps) => finishOpen(db, steps) };
}
