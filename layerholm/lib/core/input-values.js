// Read inputs from forms (JSON body of the request): numbers with a comma, truncated texts, text for HTML/SVG.
// Shared by the workbench modules (print wishes, calibration, small parts, humidity, label sheet).
import { parseAmount, round2 } from '../util/util.js';
import { HttpError } from '../http/http-error.js';
import { cutText } from '../../shared/cut-text.js';

/**
 * Read a number from the input (comma allowed as decimal separator) and limit it to [min, max].
 * @param {unknown} value input
 * @param {number} [min] smallest allowed value
 * @param {number} [max] largest allowed value
 * @returns {number|null} null for empty or unreadable input
 */
export function readNumber(value, min = -Infinity, max = Infinity) {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(String(value).replace(',', '.'));
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : null;
}

/**
 * Read a money amount from the input as everywhere else (parseAmount: „1.234,56“ = 1234,56, „1.234“ = 1234) and limit it to
 * [min, max]. readNumber does not suit amounts: it replaces only the first comma („1.234,56“ → unreadable,
 * „1.234“ → 1,234) (audit run 9, J9-04). Grams, pieces and metres read the same way (readQuantity); for dimensions and ids readNumber stays.
 * @param {unknown} value input
 * @param {number} [min] smallest allowed amount
 * @param {number} [max] largest allowed amount
 * @returns {number|null} null for empty or unreadable input
 */
export function readAmount(value, min = -Infinity, max = Infinity) {
  if (value === '' || value === null || value === undefined) return null;
  const amount = parseAmount(value);
  return Number.isFinite(amount) ? Math.min(max, Math.max(min, amount)) : null;
}

/** A money amount as it is stored: whole cents, empty stays empty. @param {number|null} amount @returns {number|null} */
export const toCents = (amount) => (amount === null ? null : round2(amount));

/** This many characters of a refused input are repeated in the message */
const REFUSED_SHOW = 20;

/**
 * Read an optional number strictly: empty stays empty, anything unreadable or out of range is refused and never replaced.
 * Reads like readAmount („1.000“ = 1000, „1,5“ = 1.5).
 * @param {unknown} value input
 * @param {string} label German name of the field, for the message
 * @param {{ min?: number, max?: number, whole?: boolean }} [rule] allowed range; whole = no fractions
 * @returns {number|null} null for empty input
 * @throws {HttpError} 400 on anything else
 */
export function strictNumber(value, label, { min = -Infinity, max = Infinity, whole = false } = {}) {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return null;
  const number = typeof value === 'number' || typeof value === 'string' ? parseAmount(value) : NaN;
  if (!Number.isFinite(number)) throw new HttpError(400, `${label}: „${cutText(String(value), REFUSED_SHOW)}“ ist keine Zahl`);
  if (whole && !Number.isInteger(number)) throw new HttpError(400, `${label}: nur ganze Zahlen`);
  if (number < min || number > max) throw new HttpError(400, `${label}: ${rangeWords(min, max)}`);
  return number;
}

/**
 * One of the allowed words. An unknown word is refused: replaced by the usual one, the entry would say something nobody chose.
 * @param {unknown} value input
 * @param {string[]} allowed
 * @param {string} label German name of the field, for the message
 * @returns {string} '' for empty input
 * @throws {HttpError} 400 on any other word
 */
export function strictChoice(value, allowed, label) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string' && allowed.includes(value)) return value;
  throw new HttpError(400, `${label}: „${cutText(String(value), REFUSED_SHOW)}“ gibt es nicht`);
}

/** The allowed range in words. @param {number} min @param {number} max @returns {string} */
function rangeWords(min, max) {
  /** Number as written in German. @param {number} n @returns {string} */
  const german = (n) => n.toLocaleString('de-DE');
  if (max === Infinity) return `mindestens ${german(min)}`;
  return min === -Infinity ? `höchstens ${german(max)}` : `von ${german(min)} bis ${german(max)}`;
}

/** Grams, pieces or metres as typed: „1.000“ = 1000, „1.5“ = „1,5“ = 1.5 (same rules as amounts of money). */
export const readQuantity = readAmount;

/**
 * Text without leading and trailing spaces, truncated to a maximum length.
 * @param {unknown} value input
 * @param {number} [maxLength] maximum length in characters
 * @returns {string|null} null for empty text or if an object/list came instead of text
 */
export const readText = (value, maxLength = 200) => (value !== null && typeof value === 'object' ? null // object/list is not text (never „[object Object]“)
  : cutText(String(value ?? '').trim(), maxLength) || null);

/**
 * Escape text for HTML/SVG, quotes too, because it ends up in attributes (fill="…").
 * escHtml from util.js leaves " alone and therefore does not fit here.
 * @param {unknown} text
 * @returns {string}
 */
export const escapeAttribute = (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Now as an ISO timestamp (this is how times are stored in the database). @returns {string} */
export const nowIso = () => new Date().toISOString();
