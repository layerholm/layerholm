// Printing › limits of a recorded print: the same for capturing (prints-capture.js) and for changing it in the history
// (prints-rebooking.js).
import { round2 } from '../util/util.js';
import { addDays } from '../util/time-units.js';
import { readQuantity } from '../core/input-values.js';
import { cutText } from '../../shared/cut-text.js';

/** most grams per spool in one print */
export const MAX_PRINT_GRAMS = 20000;
const SECONDS_PER_MINUTE = 60;
/** longest print time */
export const MAX_PRINT_SECONDS = 30 * 24 * SECONDS_PER_MINUTE * SECONDS_PER_MINUTE;
/** longest name of a print */
export const MAX_PRINT_NAME = 200;
const BAD_INPUT = 400;
/** characters of an unreadable input shown in the message */
export const QUANTITY_SHOW = 20;

/** Message for more grams per spool than allowed. */
export const tooManyGrams = () => `Menge je Rolle höchstens ${MAX_PRINT_GRAMS.toLocaleString('de-DE')} g`;
/** Message for an unreadable or negative amount. @param {unknown} value input @returns {string} */
export const badGrams = (value) => `Menge „${cutText(String(value), QUANTITY_SHOW)}“ in Gramm angeben, z. B. 12,5`;

/**
 * New gram amount of a position: empty = unchanged; unreadable or negative → 400 as when capturing.
 * @param {unknown} value input
 * @param {number} before amount so far
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {number}
 */
export function gramsChanged(value, before, HttpError) {
  if (value === undefined || value === null || value === '') return before;
  const grams = readQuantity(value);
  if (grams === null || grams < 0) throw new HttpError(BAD_INPUT, badGrams(value));
  return round2(grams);
}

/**
 * Grams of a print per spool.
 * @param {import('../core/types.js').Db} db
 * @param {number} id print
 * @returns {Map<unknown, number>}
 */
function gramsPerSpool(db, id) {
  const rows = db.prepare('SELECT spool_id, SUM(grams) AS g FROM print_items WHERE print_id = ? AND spool_id IS NOT NULL GROUP BY spool_id').all(id);
  return new Map(rows.map((/** @type {Record<string, any>} */ r) => [r.spool_id, round2(r.g)]));
}

/**
 * Run a change of the positions; a spool whose sum changed must be within the limit afterwards. An older entry above it stays as
 * long as its amount stays. Call inside the transaction of the change.
 * @template T
 * @param {import('../core/types.js').Db} db
 * @param {number} id print
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @param {() => T} change
 * @returns {T} result of the change
 */
export function withSpoolLimit(db, id, HttpError, change) {
  const before = gramsPerSpool(db, id);
  const result = change();
  for (const [spool, grams] of gramsPerSpool(db, id)) {
    if (grams > MAX_PRINT_GRAMS && grams !== before.get(spool)) throw new HttpError(BAD_INPUT, tooManyGrams());
  }
  return result;
}

/** Whole minutes of a duration. @param {unknown} seconds @returns {number} */
const minutes = (seconds) => Math.round((Number(seconds) || 0) / SECONDS_PER_MINUTE);

/**
 * Print time and date changed here follow the limits of capturing. The duration counts in whole minutes because the form sends it that way.
 * @param {Record<string, any>} before print so far
 * @param {Record<string, any>} f changed fields
 * @param {string} today YYYY-MM-DD
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {Record<string, any>} the changed fields
 */
export function changedLimitsCheck(before, f, today, HttpError) {
  const s = f.duration_s;
  if ('duration_s' in f && minutes(s) !== minutes(before.duration_s) && !(s >= 0 && s <= MAX_PRINT_SECONDS)) {
    throw new HttpError(BAD_INPUT, 'Druckzeit: 0 bis 30 Tage');
  }
  if (f.date && f.date !== before.date && f.date > addDays(today, 1)) throw new HttpError(BAD_INPUT, 'Das Datum liegt in der Zukunft');
  return f;
}
