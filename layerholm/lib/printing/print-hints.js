// Hints in a queue entry: "at 40 % say: insert the magnets". The app sends them through the existing notification channels while the print runs.
// It never controls the printer. Storage: planned_prints.hints (JSON list of { pct, text }).
import { HttpError } from '../http/http-error.js';

/** Smallest and largest progress (percent) a hint can have. */
const PCT_MIN = 1, PCT_MAX = 99;
/** Most hints per queue entry. */
export const HINTS_MAX = 8;
/** Longest hint text (characters). */
export const HINT_TEXT_MAX = 80;
/** A hint that the app notices more than this many percent points too late is skipped (app was off, print already far along). */
export const HINT_LATE_PCT = 10;

/**
 * @typedef {object} PrintHint
 * @property {number} pct Progress in percent (1 to 99) at which the hint is sent
 * @property {string} text What the person should do
 */

/**
 * Check hints from the browser. Strict: wrong input is an error, nothing is silently changed.
 * @param {unknown} input List of { pct, text }; empty list or null removes all hints
 * @returns {PrintHint[]} hints sorted by progress
 * @throws {HttpError} 400 for a wrong list, percent, text, a double percent value or too many hints
 */
export function cleanHints(input) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw new HttpError(400, 'Hinweise müssen eine Liste sein');
  if (input.length > HINTS_MAX) throw new HttpError(400, `Es sind höchstens ${HINTS_MAX} Hinweise je Druck möglich`);
  const hints = input.map((raw) => {
    const row = raw && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : {};
    const pct = Number(row.pct);
    const text = typeof row.text === 'string' ? row.text.trim() : '';
    if (!Number.isInteger(pct) || pct < PCT_MIN || pct > PCT_MAX) throw new HttpError(400, `Der Fortschritt eines Hinweises liegt zwischen ${PCT_MIN} und ${PCT_MAX} Prozent`);
    if (!text) throw new HttpError(400, 'Schreibe zu jedem Hinweis einen Text');
    if (text.length > HINT_TEXT_MAX) throw new HttpError(400, `Ein Hinweis darf höchstens ${HINT_TEXT_MAX} Zeichen haben`);
    return { pct, text };
  });
  if (new Set(hints.map((h) => h.pct)).size !== hints.length) throw new HttpError(400, 'Jeder Fortschrittswert darf nur einmal vorkommen');
  return hints.sort((a, b) => a.pct - b.pct);
}

/**
 * Read stored hints. Unreadable data gives an empty list (the entry then simply has no hints).
 * @param {unknown} stored Text from planned_prints.hints
 * @returns {PrintHint[]}
 */
export function parseHints(stored) {
  if (typeof stored !== 'string' || !stored) return [];
  try {
    const list = JSON.parse(stored);
    return Array.isArray(list) ? list.filter((h) => h && Number.isInteger(h.pct) && typeof h.text === 'string' && h.text) : [];
  } catch {
    return [];
  }
}

/**
 * Which hints to send now?
 * @param {PrintHint[]} hints hints of the entry
 * @param {number|null} percent current progress of the print
 * @returns {PrintHint[]} hints reached and not too late; each one is sent once per print (the notification key does that)
 */
export function dueHints(hints, percent) {
  if (percent == null || !Number.isFinite(percent)) return [];
  return hints.filter((h) => h.pct <= percent && percent - h.pct <= HINT_LATE_PCT);
}

/**
 * Store the hints of a queue entry (feature print_hints must be on). An empty list removes them.
 * @param {import('../core/types.js').Db} db
 * @param {(key: string) => boolean} functionAn feature check
 * @param {number} id Queue entry
 * @param {unknown} hints List of { pct, text } from the browser
 * @returns {void}
 * @throws {HttpError} 403 when the feature is off, 400 for wrong input
 */
export function storeHints(db, functionAn, id, hints) {
  if (!functionAn('print_hints')) throw new HttpError(403, 'Hinweise im Druck sind unter Einstellungen › Funktionen ausgeschaltet');
  const clean = cleanHints(hints);
  db.prepare('UPDATE planned_prints SET hints = ? WHERE id = ?').run(clean.length ? JSON.stringify(clean) : null, id);
}
