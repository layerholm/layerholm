// Reporting period of the evaluations (pages "Overview", "Print statistics" and "Costs"): a value from the address (?period=...) becomes
// the first day, the day after (exclusive) and the bars of the charts.
//   6m / 12m   the last 6 or 12 months including the current one (one bar per month)
//   YYYY       a calendar year (one bar per month)
//   YYYY-MM    one month (one bar per day)
//   month / last_month   the current or the previous month (one bar per day)
//   all   no date limit; bars start at the first data (not before PERIOD_FROM_YEAR), up to 24 months one bar per month, otherwise per year
// The old German keywords of the address and the old bar units are still read (lib/util/legacy/period.json) and answered with the new words.
// Years before PERIOD_FROM_YEAR and after the current year are rejected, so every bar list stays short (at most 31).
import fs from 'node:fs';
import { today } from './util.js';
import { HttpError } from '../http/http-error.js';

export const PERIOD_FROM_YEAR = 2000;
const MONTHS_PER_MONTH_BARS = 24;   // keyword all: up to this many months get one bar per month, more get one bar per year
const MONTHS_PER_YEAR = 12;
/** Old words as data: keywords and bar units (old → new) */
const OLD_WORDS = JSON.parse(fs.readFileSync(new URL('./legacy/period.json', import.meta.url), 'utf8'));
/** @type {Record<string, string>} */
const OLD_KEYS = OLD_WORDS.keys;
const PERIOD_RE = /^(?:6m|12m|all|month|last_month|(\d{4})(?:-(\d{2}))?)$/;
/** @type {Record<string, number>} */
const MONTH_FAST = { month: 0, last_month: 1 }; // quick choice: this many months before the current one

/**
 * The keyword in the new spelling (an old keyword becomes the new one, everything else stays).
 * @param {unknown} value value from the address
 * @returns {string}
 */
export function periodKeyNormal(value) {
  const text = String(value);
  return Object.hasOwn(OLD_KEYS, text) ? OLD_KEYS[text] : text;
}
/** @type {Record<string, number>} */
const LAST_MONTHS = { '6m': 6, '12m': 12 };
const YEAR_CHARS = 4, MONTH_CHARS = 7, DAY_CHARS = 10; // YYYY, YYYY-MM, YYYY-MM-DD
const MONTH_START = 5, DAY_START = 8;                    // position of MM and DD in the date
const LENGTH = { day: DAY_CHARS, month: MONTH_CHARS, year: YEAR_CHARS }; // characters of the date per bar (substr)

/**
 * An evaluated period.
 * @typedef {object} Period
 * @property {string} key value as in the address (6m, 12m, YYYY, YYYY-MM, month, last_month or all)
 * @property {string} from first day (YYYY-MM-DD) of the bars
 * @property {string} until day after the last one (exclusive)
 * @property {boolean} all no date limit for sums
 * @property {'day'|'month'|'year'} unit one bar per day, month or year
 * @property {number} dateChars characters of the date per bar (10, 7 or 4)
 * @property {string[]} buckets bars (YYYY-MM-DD, YYYY-MM or YYYY), oldest first
 * @property {string[]} years selectable years, newest first
 */
/** @typedef {{ year: number, month: number }} YearMonth */

/** Two-digit number. @param {number} n @returns {string} */
const two = (n) => String(n).padStart(2, '0');
/** Year and month of a date (YYYY-MM...); January if the month is missing. @param {string} date @returns {YearMonth} */
const yearMonth = (date) => ({ year: Number(date.slice(0, YEAR_CHARS)), month: Number(date.slice(MONTH_START, MONTH_CHARS)) || 1 });
/** Running month number (for calculations across year boundaries). @param {YearMonth} ym @returns {number} */
const monthNumber = (ym) => ym.year * MONTHS_PER_YEAR + ym.month - 1;
/** Year and month from the running month number. @param {number} number @returns {YearMonth} */
const fromNumber = (number) => ({ year: Math.floor(number / MONTHS_PER_YEAR), month: (number % MONTHS_PER_YEAR) + 1 });
/** First day of a month as YYYY-MM-DD. @param {YearMonth} ym @returns {string} */
const firstDay = (ym) => `${ym.year}-${two(ym.month)}-01`;
/** Day after a date (YYYY-MM-DD). @param {string} day @returns {string} */
function dayAfter(day) {
  const ym = yearMonth(day);
  return new Date(Date.UTC(ym.year, ym.month - 1, Number(day.slice(DAY_START, DAY_CHARS)) + 1)).toISOString().slice(0, DAY_CHARS);
}
/** All months from-until (both included) as YYYY-MM. @param {YearMonth} from @param {YearMonth} until @returns {string[]} */
function monthList(from, until) {
  const list = [];
  for (let i = monthNumber(from); i <= monthNumber(until); i++) list.push(firstDay(fromNumber(i)).slice(0, MONTH_CHARS));
  return list;
}
/** All days of a month as YYYY-MM-DD. @param {YearMonth} ym @returns {string[]} */
function daysOfMonth(ym) {
  const days = new Date(Date.UTC(ym.year, ym.month, 0)).getUTCDate();
  return Array.from({ length: days }, (_, i) => `${ym.year}-${two(ym.month)}-${two(i + 1)}`);
}

/**
 * Is the value a valid period? Years only from PERIOD_FROM_YEAR up to the current one, months 01...12.
 * @param {string} value
 * @param {string} [todayIso] YYYY-MM-DD (default: today)
 * @returns {boolean}
 */
export function periodValid(value, todayIso = today()) {
  const hit = PERIOD_RE.exec(periodKeyNormal(value));
  if (!hit) return false;
  if (!hit[1]) return true;
  const year = Number(hit[1]), month = hit[2] ? Number(hit[2]) : 1;
  return year >= PERIOD_FROM_YEAR && year <= yearMonth(todayIso).year && month >= 1 && month <= MONTHS_PER_YEAR;
}

/**
 * First month with data; the current month if there is no data (or nonsense data).
 * @param {string|null} earliest first date with data
 * @param {string} todayIso YYYY-MM-DD
 * @returns {YearMonth}
 */
function firstMonth(earliest, todayIso) {
  const usable = earliest && yearMonth(earliest).year >= PERIOD_FROM_YEAR && earliest.slice(0, MONTH_CHARS) <= todayIso.slice(0, MONTH_CHARS);
  return yearMonth(usable ? earliest : todayIso);
}
/**
 * Bars of a period: kind, list, first day and day after.
 * @param {string} key valid value
 * @param {YearMonth} now current month
 * @param {YearMonth} first first month with data
 * @param {string} tomorrow day after today
 * @returns {{ unit: 'day'|'month'|'year', buckets: string[], from: string, until: string }}
 */
function barsFrom(key, now, first, tomorrow) {
  if (LAST_MONTHS[key]) {
    const start = fromNumber(monthNumber(now) - LAST_MONTHS[key] + 1);
    return { unit: 'month', buckets: monthList(start, now), from: firstDay(start), until: tomorrow };
  }
  if (key === 'all') {
    const months = monthList(first, now);
    if (months.length <= MONTHS_PER_MONTH_BARS) return { unit: 'month', buckets: months, from: firstDay(first), until: tomorrow };
    const years = Array.from({ length: now.year - first.year + 1 }, (_, i) => String(first.year + i));
    return { unit: 'year', buckets: years, from: firstDay({ year: first.year, month: 1 }), until: tomorrow };
  }
  const ym = yearMonth(key);
  if (key.length === YEAR_CHARS) {
    return { unit: 'month', buckets: monthList(ym, { year: ym.year, month: MONTHS_PER_YEAR }), from: firstDay(ym), until: firstDay({ year: ym.year + 1, month: 1 }) };
  }
  return { unit: 'day', buckets: daysOfMonth(ym), from: firstDay(ym), until: firstDay(fromNumber(monthNumber(ym) + 1)) };
}

/**
 * Compute a period (the value must be valid, see periodValid).
 * @param {string} key 6m, 12m, month, last_month, all (or the old German word), YYYY or YYYY-MM
 * @param {string} todayIso YYYY-MM-DD
 * @param {string|null} earliest first date with data (for the all-time keyword and the year list), null = no data
 * @returns {Period}
 */
export function periodCompute(key, todayIso, earliest) {
  key = periodKeyNormal(key);
  const now = yearMonth(todayIso), first = firstMonth(earliest, todayIso);
  const years = Array.from({ length: now.year - first.year + 1 }, (_, i) => String(now.year - i));
  const monthKey = Object.hasOwn(MONTH_FAST, key) ? firstDay(fromNumber(monthNumber(now) - MONTH_FAST[key])).slice(0, MONTH_CHARS) : key;
  const barPeriod = barsFrom(monthKey, now, first, dayAfter(todayIso));
  return { key, from: barPeriod.from, until: barPeriod.until, all: key === 'all', unit: barPeriod.unit, dateChars: LENGTH[barPeriod.unit], buckets: barPeriod.buckets, years };
}

/**
 * First date with data (prints, usage, spool and other purchases), not before PERIOD_FROM_YEAR.
 * @param {import('../core/types.js').Db} db
 * @returns {string|null}
 */
export function earliestDate(db) {
  const lowerLimit = `${PERIOD_FROM_YEAR}-01-01`;
  const sources = [['prints', 'date'], ['usage_log', 'date'], ['spools', 'purchase_date'], ['expenses', 'date'], ['hotends', 'purchase_date']];
  let first = null;
  for (const [table, column] of sources) {
    let value = null;
    try {
      value = db.prepare(`SELECT MIN(${column}) AS d FROM ${table} WHERE ${column} >= ? AND ${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]*'`).get(lowerLimit)?.d ?? null;
    } catch { /* table missing in an old database: it does not count then */ }
    if (value && (!first || value < first)) first = value;
  }
  return first;
}

/**
 * Period from ?period= of the request; invalid values give 400.
 * @param {URL} url request address
 * @param {import('../core/types.js').Db} db
 * @param {string|null} fallback value if none is given; null = no period without a value (previous behaviour of the route)
 * @returns {Period|null}
 */
export function periodOutRequest(url, db, fallback) {
  const value = url.searchParams.get('period') || fallback;
  if (!value) return null;
  const todayStr = today();
  if (!periodValid(value, todayStr)) {
    throw new HttpError(400, `Ungültiger Zeitraum. Erlaubt: month, last_month, 6m, 12m, all, ein Jahr ${PERIOD_FROM_YEAR}–${yearMonth(todayStr).year} oder ein Monat (JJJJ-MM)`);
  }
  return periodCompute(value, todayStr, earliestDate(db));
}

/**
 * Date condition for SQL: column within the period; no limit without a period or for "all".
 * @param {Period|null} period
 * @param {string} column column name (fixed in code, never from the request)
 * @returns {{ sql: string, args: string[] }} sql without a leading AND
 */
export function periodCondition(period, column) {
  if (!period || period.all) return { sql: '1 = 1', args: [] };
  return { sql: `${column} >= ? AND ${column} < ?`, args: [period.from, period.until] };
}
/**
 * Condition for the bars: always limited (also for "all", then from the first data).
 * @param {Period} period
 * @param {string} column column name (fixed in code)
 * @returns {{ sql: string, args: string[] }}
 */
export function periodBarsCondition(period, column) {
  return { sql: `${column} >= ? AND ${column} < ?`, args: [period.from, period.until] };
}
/**
 * Is a date within the period? Always true without a period or for "all"; without a date only then.
 * @param {Period|null} period
 * @param {string|null|undefined} date YYYY-MM-DD...
 * @returns {boolean}
 */
export function periodContains(period, date) {
  if (!period || period.all) return true;
  return !!date && date >= period.from && date < period.until;
}
