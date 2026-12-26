// What the app booked on its own for a job (printer_jobs.booking): lib/core/fallback-role.js may correct only that after the print, a choice
// by hand stays. If two equal spools sit in two slots and the printer has not said which one it takes, the job history says so.
import { round1 } from '../util/util.js';
import { isWorthBooking } from './print-auto-booking.js';

const WHOLE_PERCENT = 100;

/**
 * Note the positions the app booked (the booked filaments of the file with their suggested spool), and whether it had to guess.
 * @param {import('../core/types.js').Db} db
 * @param {number} jobId
 * @param {Array<{ used_g: number, best?: number|null, used?: boolean, guess?: boolean, candidates?: any[] }>} filaments spool suggestion of the plate
 * @param {number} percent booked share of the plate
 */
export function rememberBooking(db, jobId, filaments, percent) {
  const booked = filaments.map((f, i) => ({ f, i })).filter(({ f }) => isWorthBooking(f, round1((f.used_g * percent) / WHOLE_PERCENT)));
  const guess = booked.some(({ f }) => f.guess);
  db.prepare('UPDATE printer_jobs SET booking = ? WHERE id = ?').run(JSON.stringify({ auto: booked.map(({ f, i }) => [f.best, i]), guess }), jobId);
  if (guess) noteGuess(db, jobId, booked.map(({ f }) => nameOfBest(f)));
}
/** The booked spool of a filament: name, place and number, so that two equal spools stay apart. @param {any} f @returns {string} */
function nameOfBest(f) {
  const spool = (f.candidates || []).find((/** @type {any} */ c) => c.spool_id === f.best);
  return `${spool?.label}${spool?.location ? ` · ${spool.location}` : ''} (#${f.best})`;
}
/** Say in the job history that the app had to guess. @param {import('../core/types.js').Db} db @param {number} jobId @param {string[]} names */
function noteGuess(db, jobId, names) {
  const text = `Gleiche Rollen stecken in mehreren Fächern, und der Drucker hat noch nicht gemeldet, welche er nimmt. Gebucht: ${names.join(', ')}. `
    + 'Stimmt das nicht, tippe unter Drucker › Verlauf auf den Druck und wähle die Rolle.';
  db.prepare("INSERT OR IGNORE INTO job_events (job_id, ts, kind, title, text, key) VALUES (?, ?, 'warn', ?, ?, ?)")
    .run(jobId, new Date().toISOString(), 'Rolle geraten', text, `guess:${jobId}`);
}
