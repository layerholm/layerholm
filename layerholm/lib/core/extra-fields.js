// Own extra fields for spools and types (feature „custom_fields“).
// Defined under 'Einstellungen › Lager' (admin only), stored in settings.custom_fields:
//   [{ key, label, type: text|number|select|check|date, options: ['…'], on: 'spool'|'sort' }], at most 20
// Values are stored per spool in spools.extra or per type in sorts.extra as JSON { key: value }, defined fields only,
// values checked and truncated. A deleted field stays in old entries but is no longer shown.
import { isPlausibleDate, dateProblem } from '../util/util.js';
import { cutText } from '../../shared/cut-text.js';

export const XF_TYPES = { text: 'Text', number: 'Zahl', select: 'Auswahl', check: 'Ja/Nein', date: 'Datum' };

/**
 * @typedef {object} FieldDef
 * @property {string} key
 * @property {string} label
 * @property {'text'|'number'|'select'|'check'|'date'} type
 * @property {'spool'|'sort'} on
 * @property {string[]} [options]  only for „select“
 */

/**
 * Read the defined extra fields from the settings.
 * @param {import('./types.js').Db} db
 * @returns {FieldDef[]} empty if nothing or something unreadable is stored
 */
export function readDefs(db) {
  try {
    const r = db.prepare("SELECT value FROM settings WHERE key = 'custom_fields'").get();
    const v = r ? JSON.parse(r.value) : [];
    return Array.isArray(v) ? v : [];
  } catch { return []; } // broken entry: better no extra fields than an error on every page
}

/** longest field key (characters). Matches the check /^[a-z0-9_]{1,30}$/ in cleanDefs */
const MAX_KEY_LENGTH = 30;
/** Length of the suffix „_N“ that keeps room in the key when making keys unique */
const KEY_SUFFIX_ROOM = 3;

/**
 * Key from the field name (lower case, umlauts spelled out, at most 30 characters).
 * @param {string} s Feldname
 * @returns {string} key from a–z, 0–9 and _
 */
const slug = (s) => String(s || '').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, MAX_KEY_LENGTH);

/** at most this many extra fields in total */
const MAX_FIELDS = 20;
/** at most this many options per selection field */
const MAX_OPTIONS = 30;
/** longest field name or longest option (characters); also truncation in error messages */
const MAX_LABEL_LENGTH = 40;

/** A comma separates options unless it is a decimal comma (digits on both sides: „0,4 mm“). */
const OPTION_SEPARATOR = /[;\n]|(?<!\d),|,(?!\d)/;
/** Options as a list (from a list or text with , ; line break), without duplicates. @param {string[] | string | undefined} raw @returns {string[]} */
const selectOptions = (raw) => {
  const list = Array.isArray(raw) ? raw : String(raw || '').split(OPTION_SEPARATOR);
  return [...new Set(list.map((o) => cutText(String(o).trim(), MAX_LABEL_LENGTH)).filter(Boolean))].slice(0, MAX_OPTIONS);
};

/**
 * Check the definition (when saving in the settings).
 * @param {any[]} list input from the browser
 * @returns {FieldDef[]}
 * @throws {Error} with an understandable text if something does not fit
 */
export function cleanDefs(list) {
  if (!Array.isArray(list)) throw new Error('Liste erwartet');
  if (list.length > MAX_FIELDS) throw new Error('Höchstens 20 Zusatzfelder');
  const seen = new Set();
  return list.map((d, i) => {
    const label = cutText(String(d.label || '').trim(), MAX_LABEL_LENGTH);
    if (!label) throw new Error(`Feld ${i + 1}: Name fehlt`);
    const type = Object.hasOwn(XF_TYPES, d.type) ? d.type : 'text';
    const on = d.on === 'sort' ? 'sort' : 'spool';
    let key = /^[a-z0-9_]{1,30}$/.test(d.key || '') ? d.key : slug(label) || `feld_${i + 1}`;
    while (seen.has(`${on}:${key}`)) key = `${key.slice(0, MAX_KEY_LENGTH - KEY_SUFFIX_ROOM)}_${i + 1}`;
    seen.add(`${on}:${key}`);
    const options = type === 'select' ? selectOptions(d.options) : [];
    if (type === 'select' && !options.length) throw new Error(`„${label}“: Auswahl braucht mindestens eine Möglichkeit`);
    return { key, label, type, on, ...(options.length ? { options } : {}) };
  });
}

/** Inputs that count as „Ja“ for a yes/no field */
const CHECK_TRUE = [true, 1, '1', 'on', 'true'];
/** longest text in a text field (characters) */
const MAX_TEXT_LENGTH = 500;
const NOT_SET = Symbol('nicht gesetzt'); // tick off: the field is not saved at all

/**
 * Check and convert a value per field type.
 * @param {FieldDef} d field
 * @param {unknown} raw input (not empty)
 * @returns {string | number | true | typeof NOT_SET}
 * @throws {Error} with an understandable text if the value does not fit
 */
function cleanExtraValue(d, raw) {
  if (d.type === 'number') {
    const n = Number(String(raw).replace(',', '.'));
    if (!Number.isFinite(n)) throw new Error(`„${d.label}“: Zahl eingeben`);
    return n;
  }
  if (d.type === 'check') return CHECK_TRUE.includes(/** @type {string|number|boolean} */ (raw)) ? true : NOT_SET; // includes only compares, every value is permitted
  if (d.type === 'date') {
    const s = String(raw).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`„${d.label}“: Datum als JJJJ-MM-TT`);
    if (!isPlausibleDate(s)) throw new Error(dateProblem(s, d.label));
    return s;
  }
  if (d.type === 'select') {
    const s = String(raw).trim();
    if (!(d.options || []).includes(s)) throw new Error(`„${d.label}“: „${cutText(s, MAX_LABEL_LENGTH)}“ steht nicht in der Auswahl`);
    return s;
  }
  return cutText(String(raw).trim(), MAX_TEXT_LENGTH);
}

/**
 * Check the values of a spool/type. Unknown keys are dropped.
 * @param {FieldDef[]} defs defined fields
 * @param {'spool'|'sort'} on
 * @param {object | string | null | undefined} v values as object or JSON text
 * @returns {string | null} JSON text or null (nothing set)
 * @throws {Error} on an invalid entry or an unfitting value
 */
export function cleanExtra(defs, on, v) {
  if (v === null || v === undefined || v === '') return null;
  let obj = v;
  if (typeof v === 'string') { try { obj = JSON.parse(v); } catch { throw new Error('Zusatzfelder: ungültige Angabe'); } }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('Zusatzfelder: ungültige Angabe');
  const out = {};
  for (const d of defs.filter((x) => x.on === on)) {
    if (!(d.key in obj)) continue;
    const raw = obj[d.key];
    if (raw === null || raw === undefined || raw === '') continue;
    const value = cleanExtraValue(d, raw);
    if (value !== NOT_SET) out[d.key] = value;
  }
  return Object.keys(out).length ? JSON.stringify(out) : null;
}
