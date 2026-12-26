// Time zone of the app: one setting in the app (settings key time_zone), found by this order of precedence:
//   1. setting in the app ('Einstellungen › Zeitzone'), stored in the database and kept across updates
//   2. the environment: TZ_DISPLAY (service file, compose file, add-on option); only in the Home Assistant add-on then the zone
//      of the supervisor (TZ of the container). Docker and Linux skip TZ (often UTC or empty)
//   3. default Europe/Berlin
// Everything that calculates a day, a plan time or a name with a date follows TZ from util.js (a live binding): the day of a booking,
// the name of the night backup (from 03:00), the reminders, the quiet hours. A change takes effect at once, no restart needed.
// SQLite 'localtime' is not used any more: SQLite reads the zone of the operating system (on Windows even ignoring TZ), so the SQL
// function local_offset() returns the offset of the app zone instead (registered per connection). Two triggers stored in the database
// cannot call a function that an older version does not know, so they read the offset from the settings row time_zone_offset, which the
// app keeps current (start, change, every ten minutes); without the row they fall back to 'localtime'.
import { TZ, setTimeZone, jsonOr, errorText, environmentZone } from '../util/util.js';
import { zoneModifier } from '../util/local-time.js';
import { settingRawSet } from './setting-save.js';
import { MS_PER_MINUTE } from '../util/time-units.js';
import { cutText } from '../../shared/cut-text.js';

export const DEFAULT_ZONE = 'Europe/Berlin';
/** key of the setting in the app: '' or missing = automatic (TZ_DISPLAY or default) */
export const ZONE_SETTING = 'time_zone';
/** key of the row that the two triggers read (SQLite date modifier such as '+60 minutes') */
export const OFFSET_SETTING = 'time_zone_offset';
const CHECK_EVERY_MINUTES = 10;
const NAME_SHOWN_CHARS = 60;
/** length of a plain date 'YYYY-MM-DD' */
const DATE_ONLY_CHARS = 10;
/** shape of an IANA name (Area/Location, UTC); keeps offsets like '+01:00' and other things that Intl accepts out */
const NAME_RE = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/;

/**
 * Is this an IANA time zone name that the runtime knows?
 * @param {unknown} name
 * @returns {boolean}
 */
export function isZoneName(name) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) return false;
  try { new Intl.DateTimeFormat('sv-SE', { timeZone: name }); return true; } catch { return false; } // the runtime does not know the name
}

/**
 * The zone that applies, and where it comes from.
 * @param {unknown} stored value of the setting in the app ('' or unknown = none)
 * @param {string|undefined} [env] TZ_DISPLAY from the environment
 * @returns {{ zone: string, source: 'app'|'env'|'default' }}
 */
export function chooseZone(stored, env = environmentZone().zone) {
  if (isZoneName(stored)) return { zone: /** @type {string} */ (stored), source: 'app' };
  if (isZoneName(env)) return { zone: /** @type {string} */ (env), source: 'env' };
  return { zone: DEFAULT_ZONE, source: 'default' };
}

/**
 * Value of the setting in the app, read straight from the table (the start needs it before the schema exists).
 * @param {import('./types.js').Db} db
 * @returns {string}
 */
export function storedZone(db) {
  if (!db.prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'settings'").get()) return '';
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(ZONE_SETTING);
  const parsed = row ? jsonOr(String(row.value), '') : '';
  return typeof parsed === 'string' ? parsed : '';
}

/**
 * Write the offset for the triggers when it changed (no write, no cache reset otherwise).
 * @param {import('./types.js').Db} db
 * @returns {void}
 */
export function offsetWrite(db) {
  if (!db.prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'settings'").get()) return; // early start: the triggers use 'localtime'
  const wanted = zoneModifier(TZ);
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(OFFSET_SETTING);
  if (!row || row.value !== wanted) settingRawSet(db, OFFSET_SETTING, wanted);
}

/**
 * Pick the zone from setting, environment and default, and switch to it.
 * @param {import('./types.js').Db} db
 * @param {string|undefined} [env] TZ_DISPLAY (default: from the environment)
 * @returns {{ zone: string, source: 'app'|'env'|'default' }}
 */
export function zoneApply(db, env = environmentZone().zone) {
  const chosen = chooseZone(storedZone(db), env);
  if (chosen.zone !== TZ || process.env.TZ !== chosen.zone) setTimeZone(chosen.zone);
  offsetWrite(db);
  return chosen;
}

/**
 * Parse the instant that SQLite hands over (UTC text such as '2026-12-17 22:48:11', or ISO) for local_offset().
 * @param {unknown} value
 * @returns {Date|null}
 */
function sqlInstant(value) {
  if (value === undefined) return new Date();
  const text = String(value).trim().replace(' ', 'T');
  if (!/^\d{4}-\d{2}-\d{2}/.test(text)) return null;
  const withZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text.length === DATE_ONLY_CHARS ? `${text}T00:00:00` : text}Z`;
  const at = new Date(withZone);
  return Number.isNaN(at.getTime()) ? null : at;
}

/**
 * Register the SQL function local_offset([instant]) on a connection: the date modifier of the app zone ('+60 minutes'), at the
 * given UTC instant or now. Use it instead of the modifier 'localtime': date('now', local_offset()), date(created_at, local_offset(created_at)).
 * @param {import('./types.js').Db} db
 * @returns {void}
 */
export function zoneSqlRegister(db) {
  db.function('local_offset', { varargs: true }, (/** @type {unknown[]} */ ...args) => {
    const at = sqlInstant(args[0]);
    return at ? zoneModifier(TZ, at) : null;
  });
}

/**
 * Start: register the SQL function, apply the zone, and keep zone and offset current (restored backup, daylight saving time).
 * @param {import('./types.js').Db} db
 * @returns {{ zone: string, source: 'app'|'env'|'default' }}
 */
export function zoneStart(db) {
  zoneSqlRegister(db);
  const chosen = zoneApply(db);
  // a restored backup brings its own setting and offset: the check picks them up within minutes, and daylight saving time moves the offset
  setInterval(() => { try { zoneApply(db); } catch (e) { console.error('Zeitzone:', errorText(e)); } }, CHECK_EVERY_MINUTES * MS_PER_MINUTE).unref();
  return chosen;
}

/**
 * Check the value of the setting: empty (automatic) or an IANA name that the runtime knows.
 * @param {unknown} value
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {string}
 */
export function zoneChecked(value, HttpError) {
  const name = String(value ?? '').trim();
  if (name && !isZoneName(name)) throw new HttpError(400, `Zeitzone „${cutText(name, NAME_SHOWN_CHARS)}“ ist unbekannt. Beispiel: Europe/Berlin oder America/New_York`);
  return name;
}

/**
 * What applies and where it comes from, for the browser (next to the value that is stored).
 * @param {unknown} stored value of the setting
 * @returns {{ zone: string, source: 'app'|'env'|'default', env: string, supervisor: boolean, default: string }}
 */
export function zoneActive(stored) {
  const env = environmentZone();
  return { ...chooseZone(stored, env.zone), env: env.zone, supervisor: env.supervisor, default: DEFAULT_ZONE };
}

/**
 * After saving settings: switch to the new zone at once. Only after the commit, so a rolled-back value cannot change the zone.
 * @param {import('./types.js').Db} db
 * @param {Record<string, unknown>} body what was saved
 * @returns {void}
 */
export function zoneAfterSave(db, body) {
  if (ZONE_SETTING in body) zoneApply(db);
}
