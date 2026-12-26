// Readable time since a stored point in time for the status page. A point in the future (clock was ahead, or is behind now) gets
// words of its own and counts as a reason to warn. Entry: ago(iso), clockAhead(iso). Used by lib/core/status.js.
import { MS_PER_MINUTE } from './time-units.js';

/** So much later than now still counts as "just now" (clocks never run exactly in step) */
const CLOCK_SLACK_MS = 5 * MS_PER_MINUTE;
const MIN_PER_HOUR = 60, HOURS_SHOWN = 48, MIN_PER_DAY = 1440;

/** Is the point in time later than the clock of this device allows? @param {string} iso @returns {boolean} */
export const clockAhead = (iso) => new Date(iso).getTime() - Date.now() > CLOCK_SLACK_MS;

/**
 * `vor 5 min`, `vor 3 h`, `vor 2 Tagen`; for a point in the future the date and the advice to check the clock.
 * @param {string} iso point in time
 * @returns {string}
 */
export function ago(iso) {
  if (clockAhead(iso)) return `am ${new Date(iso).toLocaleDateString('de-DE')}, das liegt in der Zukunft. Prüfe die Uhr`;
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / MS_PER_MINUTE));
  if (minutes < MIN_PER_HOUR) return `vor ${minutes} min`;
  return minutes < HOURS_SHOWN * MIN_PER_HOUR ? `vor ${Math.round(minutes / MIN_PER_HOUR)} h` : `vor ${Math.round(minutes / MIN_PER_DAY)} Tagen`;
}

/** Status of a line that reports a point in time: green only if there is one, it is not in the future and `good` holds. */
export const stateSince = (/** @type {string|null|undefined} */ at, good = true) => (at && good && !clockAhead(at) ? 'ok' : 'warn');
