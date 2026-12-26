// Ask the printer's history how a print ended that the app did not watch (Klipper: Moonraker server/history).
// Only one entry that names the same file AND the same start counts; anything else stays open and is asked about.
import { errorText } from '../util/util.js';
import { sameJobName, NO_NAME } from './job-resume.js';
import { cutText } from '../../shared/cut-text.js';

/** Start of the job and start in the history may differ this much (the two clocks, rounding) */
const SAME_START_MS = 2 * 60 * 1000;
const MS_PER_S = 1000, FULL_PERCENT = 100;
/** Words of the history that say how the print ended; the others (lost link, still running) say nothing */
const ENDED = { completed: 'FINISH', cancelled: 'FAILED', error: 'FAILED', klippy_shutdown: 'FAILED' };

/** File of a history entry as a job name. @param {any} entry @returns {string} */
const nameOf = (entry) => cutText(String(entry.filename || '').replace(/^.*\//, ''), 255).replace(/\.gcode(\.3mf)?$|\.3mf$/i, '').trim();

/** Share of the file's filament that was used, in percent; null if the history does not say. @param {any} entry @returns {number|null} */
function usedPercent(entry) {
  const used = Number(entry.filament_used), total = Number(entry.metadata?.filament_total);
  if (!(total > 0) || !Number.isFinite(used) || used < 0) return null;
  return Math.min(FULL_PERCENT, Math.round((used / total) * FULL_PERCENT));
}

/**
 * How the job ended according to the history.
 * @param {any[]} entries history entries of the printer
 * @param {{ name: string, started_at: string }} job
 * @returns {{ state: 'FINISH'|'FAILED', percent: number|null }|null} null = nothing fits without doubt
 */
export function matchPast(entries, job) {
  const started = Date.parse(job.started_at);
  const fits = entries.filter((e) => job.name !== NO_NAME && sameJobName(job.name, nameOf(e))
    && Math.abs(Number(e.start_time) * MS_PER_S - started) <= SAME_START_MS);
  const state = fits.length === 1 ? ENDED[/** @type {keyof typeof ENDED} */ (fits[0].status)] : null;
  if (!state) return null;
  return { state: /** @type {'FINISH'|'FAILED'} */ (state), percent: state === 'FINISH' ? FULL_PERCENT : usedPercent(fits[0]) };
}

/**
 * Questions to the history, one at a time per job.
 * @param {{ connOf: (pid: number) => any, getRow: (table: string, id: number) => any,
 *   end: (job: any, how: { state: string, percent: number|null, followed: boolean }) => void }} deps end = store the job's end
 * @returns {{ finish: (job: any, seen: { state: string, percent: number|null, followed: boolean }) => boolean,
 *   recall: (job: any, otherwise: (job: any) => void) => boolean }} both: false = no history, the caller decides now
 */
export function createPastJobs({ connOf, getRow, end }) {
  const waiting = new Set();
  /** Answer of the history; no history or no answer = nothing found. @param {any} conn @param {any} job */
  const find = async (conn, job) => matchPast(await conn.history(Date.parse(job.started_at) - SAME_START_MS), job);
  /** Ask and call done with the answer, unless the job ended meanwhile. @returns {boolean} false = this printer has no history */
  function ask(job, done) {
    const conn = connOf(job.printer_id);
    if (!conn?.history) return false;
    if (waiting.has(job.id)) return true;
    waiting.add(job.id);
    find(conn, job).catch(() => null /* printer gone or no history: not known */).then((found) => {
      waiting.delete(job.id);
      const now = getRow('printer_jobs', job.id);
      if (now && !now.ended_at) done(found, now);
    }).catch((e) => console.error('Druck-Ende:', errorText(e)));
    return true;
  }
  return {
    /** The report shows an end nobody watched: result and used share of the history come before the report's. */
    finish: (job, seen) => ask(job, (found, now) => end(now, { ...seen, ...found, percent: found?.percent ?? seen.percent })),
    /** The printer shows nothing any more: take the history's end, otherwise do as before. */
    recall: (job, otherwise) => ask(job, (found, now) => (found ? end(now, { ...found, percent: found.percent ?? now.percent, followed: false }) : otherwise(now))),
  };
}
