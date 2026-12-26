// Date and time in the configured time zone of the app (default Europe/Berlin, see TZ in util.js) – independent of the
// time zone the container or Windows runs in. Needed for scheduled tasks ("on the 1st of the month from 9 am", "only after the
// nightly backup") and for file names with the day's date. The name zonedNow dates from the time of a fixed German zone.
import { TZ } from './util.js';

/**
 * Date and hour in the configured time zone.
 * @param {Date} [date] instant (default: now)
 * @returns {{ ymd: string, y: number, m: number, day: number, hour: number }} ymd = "YYYY-MM-DD", m = month 1–12
 */
export function zonedNow(date = new Date()) {
  const p = zoneParts(TZ, date), two = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return { ymd: `${p.year}-${two(p.month)}-${two(p.day)}`, y: p.year, m: p.month, day: p.day, hour: p.hour };
}

/**
 * Previous month in the configured time zone (for the monthly report, which summarizes the month just ended).
 * @param {Date} [date] instant (default: now)
 * @returns {string} "YYYY-MM"
 */
export function previousMonth(date = new Date()) {
  const now = zonedNow(date);
  const year = now.m === 1 ? now.y - 1 : now.y;
  const month = now.m === 1 ? 12 : now.m - 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** @typedef {{ year: number, month: number, day: number, hour: number, minute: number, weekday: number }} ZoneParts month 1-12, weekday 0 = Sunday */
/** @type {Map<string, Intl.DateTimeFormat>} one formatter per zone (building them is the slow part) */
const ZONE_FORMATS = new Map();
const ZONE_FIX_ROUNDS = 2; // the offset is read at the guess; a second round settles it across a daylight-saving change

/**
 * Wall-clock parts of an instant in any time zone (the display zone of the app, not the zone of the process).
 * @param {string} timeZone e.g. 'Europe/Berlin'
 * @param {Date} [date] instant (default: now)
 * @returns {ZoneParts}
 */
export function zoneParts(timeZone, date = new Date()) {
  let format = ZONE_FORMATS.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    ZONE_FORMATS.set(timeZone, format);
  }
  const p = Object.fromEntries(format.formatToParts(date).map((part) => [part.type, Number(part.value)]));
  return { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute, weekday: new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay() };
}

/**
 * The instant at which the wall clock of a zone shows the given day and time. Day, month and hour may overflow (day 0 = last day
 * of the month before): the calendar arithmetic is done on the wall clock, so no daylight-saving drift creeps in.
 * @param {string} timeZone e.g. 'Europe/Berlin'
 * @param {number} year
 * @param {number} month 1-12 (0 and 13 roll over)
 * @param {number} day
 * @param {number} hour
 * @param {number} minute
 * @returns {Date}
 */
export function zoneInstant(timeZone, year, month, day, hour, minute) {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  let guess = wall;
  for (let i = 0; i < ZONE_FIX_ROUNDS; i += 1) {
    const p = zoneParts(timeZone, new Date(guess));
    guess += wall - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return new Date(guess);
}

const MS_PER_MINUTE = 60000;

/**
 * Offset of a zone to UTC at an instant, in minutes (Berlin in winter: 60, New York in winter: -300).
 * @param {string} timeZone e.g. 'Europe/Berlin'
 * @param {Date} [date] instant (default: now)
 * @returns {number}
 */
export function zoneOffsetMinutes(timeZone, date = new Date()) {
  const p = zoneParts(timeZone, date);
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(date.getTime() / MS_PER_MINUTE) * MS_PER_MINUTE) / MS_PER_MINUTE);
}

/**
 * Offset as a SQLite date modifier, e.g. '+60 minutes' or '-300 minutes' (the replacement for the modifier 'localtime').
 * @param {string} timeZone e.g. 'Europe/Berlin'
 * @param {Date} [date] instant (default: now)
 * @returns {string}
 */
export function zoneModifier(timeZone, date = new Date()) {
  const minutes = zoneOffsetMinutes(timeZone, date);
  return `${minutes < 0 ? '-' : '+'}${Math.abs(minutes)} minutes`;
}
