// Retention by tiers (grandfather-father-son): which backups stay, which may go?
//   daily: the newest N days with a backup (the last one per day)
//   weekly: per calendar week (ISO, Monday–Sunday) the last one, for the newest W weeks with a backup
//   monthly / yearly: likewise per month / year
// The tiers build on each other (as in Borg/restic): what an earlier tier already keeps does not count in the next one;
// its period counts as done. So 7 days + 4 weeks really reach back a good 5 weeks and not
// only 4 weeks from today (the first weeks would otherwise already be covered by the daily tier). Counting is by periods
// that have a backup – not by calendar from today: if the backups pause for a while, this keeps
// everything from being deleted suddenly.
// Pure functions without file or time access (easy to test, lib/backup/backup.js applies them).
// Media packages (only photos/clips) have their own simple rule: surplusMedia.
import { MEDIA_RE, MEDIA_KEEP } from './package-info.js';
import { MS_PER_DAY as DAY_MS } from '../util/time-units.js';

/** @typedef {{ daily: number, weekly: number, monthly: number, yearly: number }} LevelList */
/** @typedef {{ name: string, date: string }} DatedBackup  date: `YYYY-MM-DD` or `YYYY-MM-DD HHMM` */

/** @type {LevelList} default for new settings */
export const LEVELS_DEFAULT = Object.freeze({ daily: 7, weekly: 4, monthly: 12, yearly: 0 });
/** Maximum values per tier (input check) */
const LEVELS_MAX = { daily: 365, weekly: 520, monthly: 240, yearly: 50 };
const LEVELS_NAMES = { daily: 'Täglich', weekly: 'Wöchentlich', monthly: 'Monatlich', yearly: 'Jährlich' };
const DAYS_PER_WEEK = 7, DAYS_PER_MONTH = 30, WEEKS_KEPT_ON_CONVERSION = 4;
const THURSDAY = 4; // ISO week: the week belongs to the year in which its Thursday falls

/** Number of a further backup in the same minute ("-0300-2.tar" → 2), 1 without one. @param {string} name @returns {number} */
const copyNumber = (name) => Number((/-\d{4}-\d{2}-\d{2}-\d{4}-(\d+)\.[a-z]+$/.exec(name) || [])[1] || 1);

/**
 * Date (and time) from a backup name: `…-2026-11-25.tar`, `…-2026-11-25-0300.tar` or `…-2026-11-25-0300-2.tar`.
 * @param {string} name
 * @returns {string|null} `YYYY-MM-DD` or `YYYY-MM-DD HHMM`, null = no date in the name
 */
export function dateOfName(name) {
  const match = /(\d{4}-\d{2}-\d{2})(?:-(\d{4})(?:-\d+)?)?\.[a-z]+$/.exec(String(name));
  if (!match) return null;
  return match[2] ? `${match[1]} ${match[2]}` : match[1];
}

/**
 * ISO calendar week as key `YYYY-Www` (year change: 2026-12-31 can belong to week 2026-W53 or 2027-W01).
 * @param {string} day YYYY-MM-DD
 * @returns {string}
 */
export function isoWeek(day) {
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  const weekday = d.getUTCDay() || DAYS_PER_WEEK; // Sonntag = 7
  const thursday = new Date(d.getTime() + (THURSDAY - weekday) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const week = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / DAY_MS / DAYS_PER_WEEK) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Key per tier @type {Record<keyof LevelList, (day: string) => string>} */
const PERIOD_KEY = {
  daily: (day) => day.slice(0, 10),
  weekly: isoWeek,
  monthly: (day) => day.slice(0, 7),
  yearly: (day) => day.slice(0, 4),
};

/**
 * The newest backup per period, until `count` new ones have been added. If the newest of a period is already
 * kept by an earlier tier, the period is done and does not count.
 * @param {DatedBackup[]} newestFirst
 * @param {(day: string) => string} keyOf
 * @param {number} count
 * @param {Set<string>} alreadyKept names that earlier tiers already keep
 * @returns {string[]} newly kept names
 */
function newestPerPeriod(newestFirst, keyOf, count, alreadyKept) {
  const out = [];
  let lastKey = null;
  for (const backup of newestFirst) {
    if (out.length >= count) break;
    const key = keyOf(backup.date);
    if (key === lastKey) continue;
    lastKey = key;
    if (!alreadyKept.has(backup.name)) out.push(backup.name);
  }
  return out;
}

/**
 * Order `neueste zuerst` (newest first); on the same day the new package format (.tar) wins over an old .db file.
 * @param {DatedBackup} a
 * @param {DatedBackup} b
 * @returns {number}
 */
function newestFirstOrder(a, b) {
  const tarFirst = Number(a.name.endsWith('.tar')) - Number(b.name.endsWith('.tar'));
  return b.date.localeCompare(a.date) || -tarFirst || copyNumber(b.name) - copyNumber(a.name) || b.name.localeCompare(a.name);
}

/**
 * Which backups stay? Backups without a readable date always stay (do not delete what you do not understand).
 * @param {DatedBackup[]} items
 * @param {LevelList} levels
 * @returns {{ keep: string[], remove: string[] }}
 */
export function pickKeep(items, levels) {
  const valid = items.filter((b) => /^\d{4}-\d{2}-\d{2}/.test(b.date || ''));
  const newestFirst = [...valid].sort(newestFirstOrder);
  const keep = new Set(items.filter((b) => !valid.includes(b)).map((b) => b.name));
  const keptByLevels = new Set();
  for (const level of /** @type {(keyof LevelList)[]} */ (Object.keys(PERIOD_KEY))) {
    const count = Math.max(0, Number(levels[level]) || 0);
    for (const name of newestPerPeriod(newestFirst, PERIOD_KEY[level], count, keptByLevels)) keptByLevels.add(name);
  }
  for (const name of keptByLevels) keep.add(name);
  // never delete everything: the newest one stays in any case
  if (newestFirst.length) keep.add(newestFirst[0].name);
  return { keep: items.filter((b) => keep.has(b.name)).map((b) => b.name), remove: items.filter((b) => !keep.has(b.name)).map((b) => b.name) };
}

/**
 * Convert the earlier setting `N Tage behalten` (keep N days) into tiers that safely reach back at least N days, with as
 * few files as possible: first days (up to 7), then weeks (up to 4), then months. One extra per tier, because its first
 * period is usually already covered by the tier before it (see newestPerPeriod).
 * Months count from the end of the daily tier, not from the end of the weekly tier: depending on the weekday, the weeks end in the middle
 * of a month, which the monthly tier then skips as done (otherwise e.g. 58 days would reach back only 56 days –
 * checked for every day as `heute` (today) in tests/unit/retention.test.mjs).
 * @param {number} n
 * @returns {LevelList}
 */
export function levelsFromCount(n) {
  const days = Math.max(1, Math.round(Number(n) || 1));
  if (days <= DAYS_PER_WEEK) return { daily: days, weekly: 0, monthly: 0, yearly: 0 };
  const weekly = Math.min(WEEKS_KEPT_ON_CONVERSION, Math.ceil((days - DAYS_PER_WEEK) / DAYS_PER_WEEK) + 1);
  const covered = DAYS_PER_WEEK * weekly; // 7 days + (weekly − 1) full weeks
  const monthly = days > covered ? Math.ceil((days - DAYS_PER_WEEK + 1) / DAYS_PER_MONTH) + 1 : 0;
  return { daily: DAYS_PER_WEEK, weekly, monthly, yearly: 0 };
}

/**
 * Check tiers from a form (missing fields: previous value).
 * @param {Record<string, any>} input
 * @param {LevelList} current
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {LevelList}
 */
export function checkLevels(input, current, HttpError) {
  const out = /** @type {LevelList} */ ({ ...current });
  for (const level of /** @type {(keyof LevelList)[]} */ (Object.keys(LEVELS_MAX))) {
    const value = Number(input && input[level] !== undefined && input[level] !== '' ? input[level] : current[level]);
    if (!Number.isInteger(value) || value < 0 || value > LEVELS_MAX[level]) throw new HttpError(400, `${LEVELS_NAMES[level]}: 0 bis ${LEVELS_MAX[level]}`);
    out[level] = value;
  }
  if (!out.daily && !out.weekly && !out.monthly && !out.yearly) throw new HttpError(400, 'Mindestens eine Stufe muss über 0 sein');
  return out;
}

/**
 * Valid tiers from saved values (or null if nothing usable is saved).
 * @param {any} saved saved value
 * @returns {LevelList|null}
 */
function levelsOrNull(saved) {
  if (!saved || typeof saved !== 'object') return null;
  const levels = { daily: Number(saved.daily) || 0, weekly: Number(saved.weekly) || 0, monthly: Number(saved.monthly) || 0, yearly: Number(saved.yearly) || 0 };
  return levels.daily + levels.weekly + levels.monthly + levels.yearly > 0 ? levels : null;
}

/**
 * Surplus media packages (local or on the NAS): each contains ALL photos and clips, so tiers as for the
 * night packages would only keep the same gigabytes several times. The newest MEDIA_KEEP stay –
 * and always the current one (setting backup_media.file), even if it is not the newest.
 * @param {string[]} names file names in the folder (others than media packages are skipped)
 * @param {string} [current] current media package
 * @param {number} [keep] how many of the newest stay
 * @returns {string[]} media packages to delete
 */
export function surplusMedia(names, current = '', keep = MEDIA_KEEP) {
  const media = names.filter((n) => MEDIA_RE.test(n)).sort().reverse(); // date in the name: text sort = chronological
  return media.slice(keep).filter((n) => n !== current);
}

/**
 * How many media packages stay local (audit run 8 BT8-07, decision 02.12.): if the current one is already on the NAS
 * (setting offsite_media, set after a successful copy), one local is enough – otherwise two as a reserve.
 * @param {Record<string, any>} settings all settings
 * @param {string} [current] current local media package
 * @returns {number}
 */
export function mediaLokalKeep(settings, current = '') {
  const onNas = settings.offsite_media && typeof settings.offsite_media === 'object' ? settings.offsite_media.file : '';
  return current && onNas === current ? 1 : MEDIA_KEEP;
}

/** @type {LevelList} Complete backup: every copy contains library and archive (often many GB) – hence fewer than at night */
export const COMPLETE_LEVELS_DEFAULT = Object.freeze({ daily: 2, weekly: 2, monthly: 3, yearly: 0 });
// earlier defaults `Sicherungen behalten`: as long as nobody has changed them, the new tier defaults apply
const OLD_KEEP_DAYS_DEFAULT = 14, OLD_OFFSITE_KEEP_DEFAULT = 30;

/**
 * Tiers of a kind – saved (setting `backup_levels`) or converted from the earlier count.
 * @param {Record<string, any>} settings all settings
 * @param {'local'|'nas'|'complete'} kind
 * @returns {LevelList}
 */
export function levelsFor(settings, kind) {
  const all = settings.backup_levels;
  const saved = levelsOrNull(all && typeof all === 'object' ? all[kind] : null);
  if (saved) return saved;
  if (kind === 'complete') return { ...COMPLETE_LEVELS_DEFAULT };
  const old = kind === 'local' ? Number(settings.backup_keep_days) : Number(settings.offsite && settings.offsite.keep);
  const oldDefault = kind === 'local' ? OLD_KEEP_DAYS_DEFAULT : OLD_OFFSITE_KEEP_DEFAULT;
  return old > 0 && old !== oldDefault ? levelsFromCount(old) : { ...LEVELS_DEFAULT };
}

const MONTHS_PER_YEAR = 12;
/**
 * How many months a backup reaches back at most: the longest of the three kinds (night, NAS, complete) by their tiers
 * (default: 12 months and the current one, so 13). The data protection notice of the guest gateway names the number.
 * @param {Record<string, any>} settings settings (backup_levels, backup_keep_days, offsite)
 * @returns {number} months, at least 1
 */
export function backupMonths(settings) {
  let months = 1;
  for (const kind of /** @type {const} */ (['local', 'nas', 'complete'])) {
    const st = levelsFor(settings, kind);
    const m = st.yearly > 0 ? st.yearly * MONTHS_PER_YEAR : st.monthly > 0 ? st.monthly + 1 : Math.ceil((st.weekly * DAYS_PER_WEEK + st.daily) / DAYS_PER_MONTH);
    months = Math.max(months, m);
  }
  return months;
}
