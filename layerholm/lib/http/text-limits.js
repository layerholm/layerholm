// Text fields: remove control characters and limit lengths (a1c-02). Pure functions without state.
// Short fields (names, manufacturers ...) at most 200 characters, long ones (notes, descriptions, address) at most 2000.
import { HttpError } from './http-error.js';
import { fieldLabel } from '../util/field-labels.js';

/** Upper limit for short text fields (characters) */
export const TEXT_SHORT_MAX = 200;
/** Upper limit for long text fields (characters) */
export const TEXT_LONG_MAX = 2000;
/** Fields with the longer limit (all other text fields count as short) */
const LONG_FIELDS = new Set(['notes', 'note', 'description', 'address', 'handover', 'quote_basis', 'materials']);

// NUL and other control characters (except tab, line break), writing-direction switches (U+202A-202E, U+2066-2069),
// invisible width/direction marks (U+200B-200F, U+2028/2029, U+FEFF) and lone surrogates
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_ASCII = '\\u0000-\\u0008\\u000B-\\u000C\\u000E-\\u001F\\u007F-\\u009F';
const CONTROL_CHARS_UNICODE = '\\u200B-\\u200F\\u2028-\\u2029\\u202A-\\u202E\\u2066-\\u2069\\uFEFF';
const CONTROL_CHARS = '[' + CONTROL_CHARS_ASCII + CONTROL_CHARS_UNICODE + ']';
const SINGLE_SURROGATE = '[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])|(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]';
const CONTROL_CHARS_RE = new RegExp(CONTROL_CHARS + '|' + SINGLE_SURROGATE, 'g');

/**
 * Text without control characters and without characters that reverse the writing direction.
 * @param {string} text input
 * @returns {string} cleaned text
 */
export function withoutControlChars(text) {
  return text.replace(CONTROL_CHARS_RE, '');
}

/**
 * Maximum length for a text field by its name.
 * @param {string} field field name
 * @returns {number} characters
 */
export function textMax(field) {
  return LONG_FIELDS.has(field) ? TEXT_LONG_MAX : TEXT_SHORT_MAX;
}

/**
 * Clean a text field and check the length.
 * @param {unknown} value input value (null/undefined = empty)
 * @param {string} field field name for the message
 * @param {number} [max] maximum length (default: by field name)
 * @returns {string} trimmed, cleaned text ('' if empty)
 * @throws {HttpError} 400 if the text is too long
 */
export function checkText(value, field, max = textMax(field)) {
  if (value === null || value === undefined) return '';
  const text = withoutControlChars(String(value)).trim();
  if (text.length > max) throw new HttpError(400, `Feld „${fieldLabel(field)}“ ist zu lang (höchstens ${max} Zeichen, eingegeben ${text.length})`);
  return text;
}
