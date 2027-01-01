// Values in shop export files: amounts, days, currencies. Pure functions, no database.
import { TZ, isRealDate, currencyCode, round2, wholeEuros, MAX_AMOUNT } from './util.js';

/** Currency words and signs that may stand beside an amount ("EUR 12,50", "US $4.00"). */
const MONEY_WORDS = /US ?\$|AU ?\$|C ?\$|\b(EUR|USD|GBP|CHF|AUD|CAD|PLN|SEK|DKK|NOK|CZK|HUF|JPY)\b|[€$£¥\s]/gi;
/** digits of a group of thousands */
const GROUP = 3;

/** An amount without currency words; "" for an empty cell. @param {unknown} text @returns {string} */
const bare = (text) => wholeEuros(String(text ?? '').replace(MONEY_WORDS, ''));

/** Are the parts before the decimals proper groups of thousands? @param {string} whole @param {string} sep @returns {boolean} */
function grouped(whole, sep) {
  const parts = whole.split(sep);
  return parts.length === 1 || (parts[0].length <= GROUP && parts.slice(1).every((p) => p.length === GROUP));
}

/**
 * Which character can only be the decimal separator in this amount? "" if the amount does not tell.
 * @param {unknown} text
 * @returns {''|','|'.'}
 */
export function decimalEvidence(text) {
  const s = bare(text), last = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  if (last < 0) return '';
  const sep = /** @type {','|'.'} */ (s[last]), after = s.length - last - 1;
  const other = sep === ',' ? '.' : ',';
  if (s.includes(other)) return sep;
  if (s.indexOf(sep) !== last) return other; // the same sign twice: it groups thousands
  return after !== GROUP ? sep : '';
}

/** Digits with one known decimal separator → number, NaN if the groups are wrong. @param {string} s @param {string} decimal @returns {number} */
function numberWith(s, decimal) {
  const thousands = decimal === ',' ? '.' : ',';
  const [whole, fraction = '', more] = s.split(decimal);
  if (more !== undefined || fraction.includes(thousands) || !grouped(whole.replace(/^-/, ''), thousands)) return NaN;
  const n = Number(`${whole.split(thousands).join('')}.${fraction || '0'}`);
  return Math.abs(n) <= MAX_AMOUNT ? round2(n) : NaN;
}

/**
 * Amount of a cell. null = empty, NaN = unreadable, undefined = "1.234" that could be either and no decimal separator is known.
 * @param {unknown} text
 * @param {string} decimal ',' or '.' as known for the file, '' if unknown
 * @returns {number|null|undefined}
 */
export function readAmount(text, decimal) {
  const s = bare(text);
  if (!s) return null;
  if (!/^-?\d[\d.,]*$/.test(s)) return NaN;
  const own = decimalEvidence(s);
  if (own) return numberWith(s, own);
  if (!/[.,]/.test(s)) return numberWith(s, ',');
  if (/^-?0[.,]/.test(s)) return numberWith(s, s.includes(',') ? ',' : '.');
  return decimal ? numberWith(s, decimal) : undefined;
}

/** First three letters of the month names, English and German */
const MONTHS = ['jan', 'feb', 'mar|mär|mrz', 'apr', 'may|mai', 'jun', 'jul', 'aug', 'sep', 'oct|okt', 'nov', 'dec|dez'].map((m) => m.split('|'));
/** A year written with two digits belongs to this century. */
const CENTURY = 2000, SHORT_YEARS = 100;
const MONTH_CHARS = 3;
/** "2026-03-05" from numbers; a year with two digits is in this century; "" if there is no such day. */
function ymd(/** @type {number} */ y, /** @type {number} */ m, /** @type {number} */ d) {
  const s = `${y < SHORT_YEARS ? CENTURY + y : y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isRealDate(s) ? s : '';
}
/** Day in the time zone of the app for a time that names its offset. @param {string} stamp @returns {string} */
function dayInZone(stamp) {
  const at = new Date(stamp);
  return Number.isNaN(at.getTime()) ? '' : new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }).format(at);
}
/** A day with the month as a word: "05-Mär-26" or "Mar-05-26". @param {string} s @returns {string} */
function wordDay(s) {
  const m = /^(\d{1,2}|\p{L}{3,})\.?[- ](\d{1,2}|\p{L}{3,})\.?[- ,]+(\d{2,4})/u.exec(s);
  if (!m) return '';
  const [, first, second, year] = m, wordFirst = /^\p{L}/u.test(first);
  const word = (wordFirst ? first : second).slice(0, MONTH_CHARS).toLowerCase();
  const month = MONTHS.findIndex((names) => names.includes(word)) + 1;
  return month ? ymd(Number(year), month, Number(wordFirst ? second : first)) : '';
}

/** A day written with slashes in the order of the file, else with a month word. @param {string} s @param {'mdy'|'dmy'} slashes @returns {string} */
function slashedDay(s, slashes) {
  const slashed = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s);
  if (!slashed) return wordDay(s);
  const [, a, b, year] = slashed.map(Number);
  return slashes === 'dmy' ? ymd(year, b, a) : ymd(year, a, b);
}

/**
 * Day of a date cell as YYYY-MM-DD, "" if it cannot be read.
 * @param {unknown} text
 * @param {'mdy'|'dmy'} slashes order of "03/05/26"
 * @returns {string}
 */
export function readDay(text, slashes) {
  const s = String(text ?? '').trim();
  const zoned = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)? ?(Z|[+-]\d{2}:?\d{2})$/.exec(s);
  if (zoned) {
    const [, day, time, offset] = zoned;
    return dayInZone(`${day}T${time}${offset.replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')}`);
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) {
    const [, y, m, d] = iso.map(Number);
    return ymd(y, m, d);
  }
  const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/.exec(s);
  if (dotted) {
    const [, d, m, y] = dotted.map(Number);
    return ymd(y, m, d);
  }
  return slashedDay(s, slashes);
}

/** Order of slashed dates in a file: day first as soon as one date can only be read that way. @param {string[]} dates @returns {'mdy'|'dmy'} */
export const slashOrder = (dates) => (dates.some((d) => Number(/^(\d{1,2})\//.exec(d)?.[1]) > MONTHS.length) ? 'dmy' : 'mdy');

/** Currency signs inside amount cells. */
const SIGNS = [[/€|\bEUR\b/i, 'EUR'], [/£|\bGBP\b/i, 'GBP'], [/\bCHF\b/i, 'CHF'], [/\bAUD\b|AU ?\$/i, 'AUD'], [/\bCAD\b|C ?\$/i, 'CAD'],
  [/\$|\bUSD\b/i, 'USD']];
/**
 * Currencies a file names: from its currency column, else from the signs beside the amounts.
 * @param {string[]} column cells of the currency column
 * @param {string[]} amounts amount cells
 * @returns {string[]} distinct codes
 */
export function currenciesOf(column, amounts) {
  const named = column.map((c) => currencyCode(c)).filter(Boolean);
  const found = named.length ? named : amounts.map((a) => SIGNS.find(([re]) => /** @type {RegExp} */ (re).test(a))?.[1]).filter(Boolean);
  return [...new Set(/** @type {string[]} */ (found))];
}
