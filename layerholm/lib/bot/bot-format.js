// Small formatters and search helpers for the Telegram bot's replies.
// Replies are Telegram HTML: everything that comes from the data goes through escHtml.
import { formatEuro, spoolLabel } from '../util/util.js';
import { DE_COLOR_WORDS } from '../inventory/word-tables.js';
import { materialKey } from '../inventory/ams-slot.js';

/**
 * Amount as "12,30 €"; if the amount is missing, a dash.
 * @param {number|null|undefined} value amount
 * @returns {string}
 */
export const euroOrDash = (value) => (value === null || value === undefined ? '–' : formatEuro(value));

/**
 * Weight as "1.250 g".
 * @param {number} value grams
 * @returns {string}
 */
export { formatGramsText as grams } from '../util/util.js';

/** Search key: lowercase, umlauts spelled out as vowel plus e – so a search with or without umlauts matches. @param {unknown} s @returns {string} */
export const normalizeText = (s) => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');

/**
 * Does the text contain all search words (ignoring case and umlauts)?
 * @param {string} haystack text being searched
 * @param {string} query search words, separated by spaces
 * @returns {boolean}
 */
export const matches = (haystack, query) => {
  const text = normalizeText(haystack);
  return normalizeText(query).split(/\s+/).filter(Boolean).every((w) => text.includes(w));
};

/** German and English colour words, spelled like normalizeText does. */
const COLOUR_WORDS = new Set([...Object.keys(DE_COLOR_WORDS), ...Object.values(DE_COLOR_WORDS).flat()].map(normalizeText));

/**
 * Does the message name filament, such as "petg blau"? Every word is a material or a colour and one is a material.
 * @param {string} query search words, separated by spaces
 * @returns {boolean}
 */
export const namesStock = (query) => {
  const words = query.split(/\s+/).filter(Boolean);
  return words.some((w) => materialKey(w)) && words.every((w) => materialKey(w) || COLOUR_WORDS.has(normalizeText(w)));
};

/**
 * Duration such as "2 h 05" or "45 min" ('' without a duration).
 * @param {number} seconds seconds
 * @returns {string}
 */
export const formatDuration = (seconds) => {
  if (!seconds) return '';
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${Math.floor(seconds / 3600)} h ${String(Math.round((seconds % 3600) / 60)).padStart(2, '0')}`;
};

/**
 * Number with a decimal comma, at most `digits` decimal places and without trailing zeros.
 * @param {number|null|undefined} value number
 * @param {number} [digits] decimal places
 * @returns {string|null} null without a value
 */
export const formatNumber = (value, digits = 3) => (value == null ? null : String(Number(Number(value).toFixed(digits))).replace('.', ','));

// Label of a spool (manufacturer material color): lives in lib/util/util.js, passed on here because the bot modules import it from here
export { spoolLabel };

/**
 * Name of a shopping list entry (spool or other article).
 * @param {Record<string, any>} item entry
 * @returns {string}
 */
export const itemName = (item) => (item.kind === 'spool' ? spoolLabel(item) : item.description);

/** Year-month such as "2026-11" for a date. @param {Date} date @returns {string} */
export const yearMonth = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
