// Recommend drying and report shelf warmers:
//   - open spools of moisture-sensitive material that lie in the air too long,
//   - AMS with high humidity that hold such material,
//   - on Mondays: opened spools that have not been used for a long time (shelf warmers).
// The check runs once a day at 10 o'clock; the reports are due only once per week or day respectively.
import { consumedSql } from './spool-facts.js';
import { dryBase, airtightDays } from './airtight.js';
import { errorText, hourInTimeZone, TZ, plural } from '../util/util.js';
import { MINUTE_MS, DAY_MS } from '../bot/assist-shared.js';
import { sampleIds } from '../db/sample-marks.js';
// Weeks until drying again per material: one version for server and browser (/gen/rules.js)
import { matWeeks } from './drying-rules.js';
import { shownPlace } from '../db/slot-place.js';

/**
 * Names of the dry storage places. A place with an own statement (is_dry 1 dry, -1 not dry) keeps it, otherwise it takes over
 * that of the place it lies in (the browser does the same, locationIsDry in public/stock-basics.js).
 * @param {Array<Record<string, any>>} places rows with id, name, parent_id, is_dry
 * @returns {Set<string>}
 */
export function dryPlaceNames(places) {
  const byId = new Map(places.map((p) => [p.id, p]));
  /** Dry? @param {Record<string, any>|undefined} p @param {Set<number>} seen guards against a loop @returns {boolean} */
  const dry = (p, seen) => {
    if (!p || seen.has(p.id)) return false;
    return p.is_dry ? p.is_dry > 0 : dry(byId.get(p.parent_id), seen.add(p.id));
  };
  return new Set(places.filter((p) => dry(p, new Set())).map((p) => p.name));
}

const DRY_CHECK_HOUR = 10;
// look every 30 min whether it is 10 o'clock – this way the check reliably hits the hour, even after a restart
const DRY_TICK_MS = 30 * MINUTE_MS;
const DAYS_PER_WEEK = 7;
// Default values of the settings drying_weeks (weeks open) and ams_hum_max (humidity in %)
const DEFAULT_DRYING_WEEKS = 4;
const DEFAULT_AMS_HUMIDITY_MAX = 40;
// Shelf warmers: opened and not used for longer than shelf_days (default 90, at least 14)
const DEFAULT_SHELF_DAYS = 90;
const LOWEST_SHELF_DAYS = 14;
// unknown opening date sorts to the very top (most urgent case)
const UNKNOWN_DAYS_SORT = 999;
// longer lists are cut off in the message, otherwise it becomes unreadable on a phone
const NOTIFY_LIST_MAX = 12;

/**
 * List for a message: at most NOTIFY_LIST_MAX rows, followed by "… and N more".
 * @template T
 * @param {T[]} entries
 * @param {(entry: T) => string} formatLine
 * @returns {string}
 */
const bulletList = (entries, formatLine) => entries.slice(0, NOTIFY_LIST_MAX).map(formatLine).join('\n')
  + (entries.length > NOTIFY_LIST_MAX ? `\n… und ${entries.length - NOTIFY_LIST_MAX} weitere` : '');

/** ISO calendar week "YYYY-Www" (the Thursday of the week determines the year) – key for weekly messages. @returns {string} */
function isoWeek() {
  const now = new Date();
  const thursday = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const weekday = thursday.getUTCDay() || DAYS_PER_WEEK;
  thursday.setUTCDate(thursday.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  return `${thursday.getUTCFullYear()}-W${Math.ceil(((thursday.getTime() - yearStart.getTime()) / DAY_MS + 1) / DAYS_PER_WEEK)}`;
}

/**
 * Calendar days since the reference date. Both days are set to 12:00 so that the time (and the clock change)
 * does not swallow a day; days spent airtight do not count.
 * @param {Record<string, any>} spool spool
 * @param {string|null} since reference date (opening, unpacking or last drying)
 * @param {string} todayLocal today “YYYY-MM-DD”
 * @param {boolean} airtight feature “airtight” on?
 * @returns {number|null} null = reference date unknown
 */
function daysOpen(spool, since, todayLocal, airtight) {
  if (!since) return null;
  const days = Math.round((Date.parse(`${todayLocal}T12:00:00Z`) - Date.parse(`${String(since).slice(0, 10)}T12:00:00Z`)) / DAY_MS);
  return days - (airtight ? airtightDays(spool, todayLocal) : 0);
}

/**
 * Hints on drying and on shelf warmers.
 * @param {Record<string, any>} deps dependencies from the server (see createAssist)
 * @param {Record<string, any>} shared shared helpers (createAssistShared)
 * @returns {{ dryAdvice: Function, shelfWarmers: Function }}
 */
export function createDryingAdvice(deps, shared) {
  const { db, getSettings, notify, effRemaining, spoolLabel, bambuLive, mainPrinterId, printerIds, prTag } = deps;
  const { localDay, featOn } = shared;

  /**
   * Does the spool belong to the candidates? Moisture-sensitive, not in the drying stock, not packed airtight.
   * @param {Record<string, any>} spool spool
   * @param {string[]} hygroscopic moisture-sensitive materials (lower case)
   * @param {Set<string>} dryLocations storage locations with desiccant
   * @param {{ unpackedToo: boolean, airtight: boolean }} features feature switches
   * @returns {boolean}
   */
  function isDryingCandidate(spool, hygroscopic, dryLocations, features) {
    // unpacked new spools count only with the feature "Sealed spools" (from unpacking)
    if (spool.status === 'new' && !features.unpackedToo) return false;
    const material = String(spool.material || '').toLowerCase();
    if (!hygroscopic.some((h) => material.includes(h)) || dryLocations.has(spool.location)) return false;
    // packed airtight (vacuum bag/box): the time in the air is stopped
    return !(features.airtight && spool.airtight_since);
  }

  /** A lent roll is not at home: nobody can dry or use it up. @param {Record<string, any>} spool @returns {boolean} */
  const atHome = (spool) => !(featOn('lent') && spool.lent_to);

  /**
   * Open spools that should be dried – the longest open first.
   * @param {Record<string, any>} settings settings
   * @param {string[]} hygroscopic moisture-sensitive materials
   * @returns {Array<{ id: number, label: string, location: string, days: number|null, weeks: number }>}
   */
  function spoolsToDry(settings, hygroscopic) {
    const fallbackWeeks = Number(settings.drying_weeks || DEFAULT_DRYING_WEEKS);
    const dryLocations = dryPlaceNames(db.prepare('SELECT id, name, parent_id, is_dry FROM locations').all());
    const features = { unpackedToo: featOn('sealed'), airtight: featOn('airtight') };
    const rows = db.prepare(`SELECT * FROM spools WHERE ams_unit_id IS NULL AND (status = 'opened'
      OR (status = 'new' AND COALESCE(sealed, 0) = 0 AND unpacked_at IS NOT NULL))`).all();
    const out = [];
    for (const spool of rows.filter((s) => atHome(s) && isDryingCandidate(s, hygroscopic, dryLocations, features))) {
      const weeks = matWeeks(String(spool.material || '').toLowerCase(), fallbackWeeks);
      const days = daysOpen(spool, dryBase(spool), localDay(), features.airtight);
      if (days === null || days > weeks * DAYS_PER_WEEK) out.push({ id: spool.id, label: spoolLabel(spool), location: spool.location, days, weeks });
    }
    return out.sort((a, b) => (b.days ?? UNKNOWN_DAYS_SORT) - (a.days ?? UNKNOWN_DAYS_SORT));
  }

  /**
   * Warning for an AMS when it is too humid and moisture-sensitive filament is in it.
   * @param {Record<string, any>} ams AMS according to the printer
   * @param {number} pid printer
   * @param {string[]} hygroscopic moisture-sensitive materials
   * @param {number} limit humidity limit in %
   * @returns {{ id: string|number, name: string, humidity: number, mats: string[] }|null}
   */
  function humidAmsWarning(ams, pid, hygroscopic, limit) {
    if (ams.drying || ams.humidity === null || ams.humidity === undefined || ams.humidity < limit) return null;
    const materials = ams.trays.filter((t) => !t.empty && hygroscopic.some((h) => String(t.type).toLowerCase().includes(h))).map((t) => t.type);
    if (!materials.length) return null;
    return { id: `${pid}-${ams.id}`, name: `${ams.name}${prTag(pid)}`, humidity: ams.humidity, mats: [...new Set(materials)] };
  }

  /**
   * All AMS of all printers with too high humidity and moisture-sensitive filament.
   * @param {string[]} hygroscopic moisture-sensitive materials
   * @param {number} limit humidity limit in %
   * @returns {Array<{ id: string|number, name: string, humidity: number, mats: string[] }>}
   */
  function humidAms(hygroscopic, limit) {
    const warnings = [];
    for (const pid of printerIds().length ? printerIds() : [mainPrinterId()]) {
      const live = bambuLive(pid);
      if (!live || !Array.isArray(live.ams)) continue;
      warnings.push(...live.ams.map((ams) => humidAmsWarning(ams, pid, hygroscopic, limit)).filter(Boolean));
    }
    return warnings;
  }

  /** Drying recommendation for the UI and the daily message. @returns {{ spools: object[], ams: object[], ams_limit: number }} */
  function dryAdvice() {
    const settings = getSettings();
    const hygroscopic = String(settings.hygroscopic || '').split(/[,;]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    const limit = Number(settings.ams_hum_max || DEFAULT_AMS_HUMIDITY_MAX);
    const spools = spoolsToDry(settings, hygroscopic);
    return { spools, ams: humidAms(hygroscopic, limit), ams_limit: limit };
  }

  /** Shelf warmers: opened spools (without samples) not used for longer than shelf_days. @returns {{ days: number, spools: object[] }} */
  function shelfWarmers() {
    const days = Math.max(LOWEST_SHELF_DAYS, Number(getSettings().shelf_days ?? DEFAULT_SHELF_DAYS) || DEFAULT_SHELF_DAYS);
    const rows = db.prepare(`SELECT s.*, (SELECT MAX(date) FROM usage_log u WHERE u.spool_id = s.id AND ${consumedSql(db, 'u.')}) AS last_use
      FROM spools s WHERE s.status = 'opened' AND COALESCE(s.is_sample, 0) = 0`).all();
    const today = localDay();
    const spools = rows.filter(atHome).map((s) => {
      const idle = daysOpen(s, s.last_use || s.opened_at, today, false); // calendar days, whatever the time of day
      const where = shownPlace(db, s) || 'ohne Lagerort';
      return { id: s.id, label: spoolLabel(s), rest: effRemaining(s), where, idle, last_use: s.last_use, color: s.color, color_hex: s.color_hex, more_colors: s.more_colors };
    }).filter((s) => s.idle !== null && s.idle > days).sort((a, b) => b.idle - a.idle);
    return { days, spools };
  }

  /**
   * Report shelf warmers (once per week).
   * @param {string} week ISO week
   * @returns {void}
   */
  function notifyShelfWarmers(week) {
    const warmers = shelfWarmers(), samples = sampleIds(db, 'spools');
    warmers.spools = warmers.spools.filter((/** @type {any} */ s) => !samples.has(s.id)); // invented rolls raise no message
    if (!warmers.spools.length) return;
    const count = warmers.spools.length;
    notify('shelf', `shelf:${week}`, { title: `📦 ${count} ${count === 1 ? 'Rolle liegt' : 'Rollen liegen'} offen herum`, hash: '#stock',
      text: `Angebrochen und seit über ${warmers.days} ${plural(warmers.days,
          'Tag', 'Tagen')} nicht benutzt. Aufbrauchen (z. B. für Testdrucke, Halter, Deckel) oder trocknen und gut lagern:\n`
        + bulletList(warmers.spools, (s) => `• ${s.label}${s.rest != null ? `, ${Math.round(s.rest)} g` : ''} (${s.where}): ${s.idle} ${plural(s.idle, 'Tag', 'Tage')}`) });
  }

  /**
   * Report spools that should be dried (once per week).
   * @param {object[]} spools result of spoolsToDry
   * @param {string} week ISO week
   * @returns {void}
   */
  function notifySpoolsToDry(spools, week) {
    const count = spools.length;
    const daysText = (s) => (s.days === null ? 'Öffnungsdatum unbekannt' : `seit ${s.days} ${plural(s.days, 'Tag', 'Tagen')} offen/ungetrocknet`);
    notify('dryrec', `dryrec:${week}`, { title: `💧 ${count} ${count === 1 ? 'Rolle sollte' : 'Rollen sollten'} getrocknet werden`, hash: '#stock',
      text: bulletList(spools, (s) => `• ${s.label}${s.location ? ` (${s.location})` : ''}: ${daysText(s)}`) });
  }

  /** Current hour in the configured time zone. @returns {number} */
  const localHourNow = () => hourInTimeZone(TZ);

  /** Daily check at DRY_CHECK_HOUR: spools, humid AMS, shelf warmers on Mondays. @returns {void} */
  function dryTick() {
    if (localHourNow() !== DRY_CHECK_HOUR) return;
    const advice = dryAdvice();
    const week = isoWeek();
    const samples = sampleIds(db, 'spools'), own = advice.spools.filter((/** @type {any} */ s) => !samples.has(s.id));
    if (own.length) notifySpoolsToDry(own, week);
    for (const ams of advice.ams) {
      notify('dryrec', `amshum:${ams.id}:${localDay()}`, { title: `💧 ${ams.name} ist feucht (${ams.humidity} %)`, hash: '#ams',
        text: `Darin: ${ams.mats.join(', ')}. Trocknen starten oder Trockenmittel tauschen.` });
    }
    if (new Date().toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short' }) === 'Mon') notifyShelfWarmers(week);
  }

  setInterval(() => { try { dryTick(); } catch (e) { console.error('Trocknen-Hinweis:', errorText(e)); } }, DRY_TICK_MS).unref();

  return { dryAdvice, shelfWarmers };
}
