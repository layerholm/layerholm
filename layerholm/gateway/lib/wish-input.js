// Check and clean wish input strictly (M3): texts, link, colors, quantity, date, offer of the workshop, reply ids.
// Entry: wishFields (guest form), messagesText, offerCheck (command from the app), refForm. Everything throws RequestError 400 with a short sentence.
// Rules: first the type, then the form; control characters and invisible format characters (also bidi) are dropped from every text; never details in the message.
import { RequestError } from './sync.js';
import { tagFrom } from './wish-states.js';
import { DAY_SEC } from './time.js';

/** Limits of the fields (also in GET /api/wishes/options, so that the page knows them). */
export const LIMITS = { title: 120, link: 500, note: 1000, colors: 4, color_name: 60, material: 30, quantity: 99, message: 1000, reject_reason: 500 };
/** Limits of the offer the app sets: material names and colors. */
export const OFFER_LIMITS = { materials: 40, colors: 60 };
const REF_FORM = /^[a-z2-7]{12}$/;
const HEX_FORM = /^#[0-9a-fA-F]{6}$/;
const DATE_FORM = /^\d{4}-\d{2}-\d{2}$/;
/** Length of the date text YYYY-MM-DD */
const DATE_LENGTH = 10;
const WISH_UNTIL_DAYS_MAX = 366;
/** Purposes of use as in the app (the purposes list in material-help.js). */
export const PURPOSES = ['decor', 'outdoor', 'sturdy', 'heat', 'soft', 'advice'];
const FIELDS = ['title', 'link', 'colors', 'material', 'quantity', 'note', 'purpose', 'answers', 'wanted_by', 'file_id', 'images', 'request_id'];
/** Identifier of a submitted form (random value of the interface, hex characters) */
const REQUEST_ID_FORM = /^[0-9a-f]{8,32}$/;
const FILE_ID_FORM = /^[0-9a-f]{16}$/;
const IMAGE_IDS_MAX = 20;

/**
 * Clean a text: Unicode-normalized (NFC), without control characters and without invisible format characters (bidi, zero width); line breaks
 * stay only in multi-line texts (as \n), otherwise they become spaces.
 * @param {string} text
 * @param {boolean} multiline
 * @returns {string}
 */
export function clean(text, multiline) {
  const wrap = text.normalize('NFC').replace(/\r\n?|[\u2028\u2029\u0085]/g, '\n');
  const without = wrap.replace(/[\p{Cc}\p{Cf}]/gu, (z) => (z === '\n' && multiline ? '\n' : z === '\n' || z === '\t' ? ' ' : ''));
  return (multiline ? without.replace(/\n{3,}/g, '\n\n') : without.replace(/ {2,}/g, ' ')).trim();
}

/**
 * Read a text field: must be a text (otherwise 400, never "undefined" as text), cleaned, at most "max" characters.
 * @param {unknown} v
 * @param {string} name Name for the message (readable for the guest)
 * @param {number} max
 * @param {{ required?: boolean, multiline?: boolean }} [opt] required: not empty
 * @returns {string|null} null if nothing is given
 * @throws {RequestError} 400
 */
export function textField(v, name, max, opt = {}) {
  if (v === undefined || v === null || v === '') {
    if (opt.required) throw new RequestError(400, `${name}: Eingabe fehlt.`);
    return null;
  }
  if (typeof v !== 'string') throw new RequestError(400, `${name}: ungültige Eingabe.`);
  const t = clean(v, Boolean(opt.multiline));
  if (!t && opt.required) throw new RequestError(400, `${name}: Eingabe fehlt.`);
  if (t.length > max) throw new RequestError(400, `${name}: höchstens ${max} Zeichen.`);
  return t || null;
}

/**
 * Read a link: only http or https, without credentials and whitespace, at most 500 characters.
 * @param {unknown} v
 * @returns {string|null}
 * @throws {RequestError} 400
 */
function linkField(v) {
  const t = textField(v, 'Link', LIMITS.link);
  if (t === null) return null;
  let url;
  try { url = new URL(t); } catch { url = null; } // not a valid link: rejected below with a clear sentence
  if (!url || !/^https?:$/.test(url.protocol) || /\s/.test(t) || url.username || url.password) throw new RequestError(400, 'Link: mit https:// oder http:// beginnen.');
  return t;
}

/**
 * Read a color { name, hex }; hex is empty or #rrggbb (made lower case).
 * @param {unknown} f
 * @returns {{ name: string, hex: string|null }}
 * @throws {RequestError} 400
 */
function color(f) {
  const o = /** @type {Record<string, unknown>} */ (f);
  if (!f || typeof f !== 'object' || Array.isArray(f) || Object.keys(o).some((k) => k !== 'name' && k !== 'hex')) throw new RequestError(400, 'Farben: ungültige Eingabe.');
  const name = textField(o.name, 'Farbname', LIMITS.color_name, { required: true });
  const hexGiven = o.hex !== undefined && o.hex !== null && o.hex !== '';
  if (hexGiven && (typeof o.hex !== 'string' || !HEX_FORM.test(o.hex))) throw new RequestError(400, 'Farben: Farbcode als #rrggbb angeben.');
  return { name: /** @type {string} */ (name), hex: typeof o.hex === 'string' && o.hex ? o.hex.toLowerCase() : null };
}

/**
 * Read a color list (at most four).
 * @param {unknown} v
 * @returns {Array<{ name: string, hex: string|null }>}
 * @throws {RequestError} 400
 */
export function colorsField(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new RequestError(400, 'Farben: ungültige Eingabe.');
  if (v.length > LIMITS.colors) throw new RequestError(400, `Farben: höchstens ${LIMITS.colors}.`);
  return v.map(color);
}

/** Most rows in the parts list of a wish and the largest total (same limits as the app) */
const PARTS_ROWS_MAX = 10;

/**
 * One row of the parts list: quantity (1 to 99), material, colour, colour code (empty or #rrggbb) and how many are printed (0 up to the quantity).
 * @param {unknown} r
 * @returns {{ qty: number, material: string|null, color: string|null, color_hex: string|null, done_qty: number }}
 * @throws {RequestError} 400
 */
function partRow(r) {
  const o = /** @type {Record<string, unknown>} */ (r);
  const keys = ['qty', 'material', 'color', 'color_hex', 'done_qty'];
  if (!r || typeof r !== 'object' || Array.isArray(r) || Object.keys(o).some((k) => !keys.includes(k))) throw new RequestError(400, 'Teile: ungültige Eingabe.');
  const qty = o.qty, done = o.done_qty;
  if (typeof qty !== 'number' || !Number.isSafeInteger(qty) || qty < 1 || qty > LIMITS.quantity) throw new RequestError(400, 'Teile: Anzahl ungültig.');
  if (typeof done !== 'number' || !Number.isSafeInteger(done) || done < 0 || done > qty) throw new RequestError(400, 'Teile: gedruckte Anzahl ungültig.');
  const hex = o.color_hex;
  if (hex !== undefined && hex !== null && hex !== '' && (typeof hex !== 'string' || !HEX_FORM.test(hex))) throw new RequestError(400, 'Teile: Farbcode als #rrggbb angeben.');
  return { qty, material: textField(o.material, 'Material', LIMITS.material), color: textField(o.color, 'Farbe', LIMITS.color_name),
    color_hex: typeof hex === 'string' && hex ? hex.toLowerCase() : null, done_qty: done };
}

/**
 * Parts list of the workshop: undefined = not given (the gateway keeps what it has), null = drop the list, otherwise 1 to 10 rows with a total of at most 99.
 * @param {unknown} v
 * @returns {ReturnType<typeof partRow>[]|null|undefined}
 * @throws {RequestError} 400
 */
export function partsField(v) {
  if (v === undefined || v === null) return /** @type {null|undefined} */ (v);
  if (!Array.isArray(v) || !v.length || v.length > PARTS_ROWS_MAX) throw new RequestError(400, 'Teile: ungültige Eingabe.');
  const rows = v.map(partRow);
  if (rows.reduce((sum, r) => sum + r.qty, 0) > LIMITS.quantity) throw new RequestError(400, `Teile: zusammen höchstens ${LIMITS.quantity}.`);
  return rows;
}

/**
 * Read a quantity: integer from 1 to 99 (no texts, no decimals); not given = 1.
 * @param {unknown} v
 * @returns {number}
 * @throws {RequestError} 400
 */
function countField(v) {
  if (v === undefined || v === null) return 1;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > LIMITS.quantity) throw new RequestError(400, `Anzahl: eine ganze Zahl von 1 bis ${LIMITS.quantity}.`);
  return v;
}

/**
 * Real calendar date YYYY-MM-DD? 2026-02-30 and 2026-13-01 do not exist (the latter would make toISOString throw).
 * @param {unknown} v
 * @returns {v is string}
 */
export function isDay(v) {
  if (typeof v !== 'string' || !DATE_FORM.test(v)) return false;
  const day = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, DATE_LENGTH) === v;
}

/**
 * Read a wish date: real date YYYY-MM-DD, not before yesterday (time zone) and at most three years ahead.
 * @param {unknown} v
 * @param {number} now seconds
 * @returns {string|null}
 * @throws {RequestError} 400
 */
export function dateField(v, now) {
  if (v === undefined || v === null || v === '') return null;
  const wrong = new RequestError(400, 'Wunschtermin: Gib ein gültiges Datum an.');
  if (!isDay(v)) throw wrong;
  if (v < tagFrom(now - DAY_SEC) || v > tagFrom(now + WISH_UNTIL_DAYS_MAX * DAY_SEC)) throw wrong;
  return v;
}

/**
 * Read a purpose of use (one of the known keys).
 * @param {unknown} v
 * @returns {string|null}
 * @throws {RequestError} 400
 */
export function purposeField(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !PURPOSES.includes(v)) throw new RequestError(400, 'Einsatzzweck: unbekannte Angabe.');
  return v;
}

/**
 * Check the details of a wish from the guest form (the same on create and on change). Unknown fields are rejected.
 * This module returns the answers to the question catalog unchanged; the catalog checks them.
 * @param {unknown} body
 * @param {number} now Seconds (for the wish date)
 * @returns {{ title: string, link: string|null, colors: Array<{ name: string, hex: string|null }>, material: string|null, quantity: number,
 *   note: string|null, purpose: string|null, wanted_by: string|null, answers: unknown, file_id: string|null, images: string[], request_id: string|null }}
 * @throws {RequestError} 400
 */
export function wishFields(body, now) {
  const b = /** @type {Record<string, unknown>} */ (body);
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(b).some((k) => !FIELDS.includes(k))) throw new RequestError(400, 'Ungültige Anfrage.');
  return { title: /** @type {string} */ (textField(b.title, 'Titel', LIMITS.title, { required: true })), link: linkField(b.link), colors: colorsField(b.colors),
    material: textField(b.material, 'Material', LIMITS.material), quantity: countField(b.quantity), note: textField(b.note, 'Notiz', LIMITS.note, { multiline: true }),
    purpose: purposeField(b.purpose), wanted_by: dateField(b.wanted_by, now), answers: b.answers, file_id: fileIdField(b.file_id), images: imageIdsField(b.images),
    request_id: typeof b.request_id === 'string' && REQUEST_ID_FORM.test(b.request_id) ? b.request_id : null };
}

/**
 * Ids of uploaded images (a list of 16 hex characters, at most 20); missing means none. Whether they belong to the guest, the gateway checks when it attaches them.
 * @param {unknown} v
 * @returns {string[]}
 * @throws {RequestError} 400
 */
export function imageIdsField(v) {
  if (v === undefined || v === null) return [];
  const bad = !Array.isArray(v) || v.length > IMAGE_IDS_MAX || v.some((x) => typeof x !== 'string' || !FILE_ID_FORM.test(x));
  if (bad) throw new RequestError(400, 'Ein Foto gehört nicht (mehr) zu dir. Lade es neu hoch.');
  return /** @type {string[]} */ (v);
}

/**
 * Id of an uploaded file (16 hex characters) or empty.
 * @param {unknown} v
 * @returns {string|null}
 * @throws {RequestError} 400
 */
function fileIdField(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !FILE_ID_FORM.test(v)) throw new RequestError(400, 'Die Datei gehört nicht (mehr) zu dir. Lade sie neu hoch.');
  return v;
}

/**
 * Read a message text (required, multi-line, at most 1000 characters).
 * @param {unknown} v
 * @returns {string}
 * @throws {RequestError} 400
 */
export function messagesText(v) {
  return /** @type {string} */ (textField(v, 'Nachricht', LIMITS.message, { required: true, multiline: true }));
}

/**
 * Does the text fit the form of a wish number (12 characters a–z, 2–7)? The type first, so that "undefined" does not get through.
 * @param {unknown} ref
 * @returns {boolean}
 */
export function refForm(ref) {
  return typeof ref === 'string' && REF_FORM.test(ref);
}

/**
 * Check the workshop's offer (command offer_set): up to 40 material names (at most 30 characters each) and up to 60 colors (name at most 60,
 * color code #rrggbb or empty). Duplicate material names (ignoring case) count once. Unknown fields are an error.
 * @param {unknown} b command
 * @returns {{ materials: string[], colors: Array<{ name: string, hex: string|null }> }}
 * @throws {RequestError} 400
 */
export function offerCheck(b) {
  const o = /** @type {Record<string, any>} */ (b);
  if (!Array.isArray(o.materials) || o.materials.length > OFFER_LIMITS.materials) throw new RequestError(400, 'Feld materialien ungültig (Liste, höchstens 40).');
  if (!Array.isArray(o.colors) || o.colors.length > OFFER_LIMITS.colors) throw new RequestError(400, 'Feld farben ungültig (Liste, höchstens 60).');
  const seen = new Set();
  const materials = o.materials.map((m) => textField(m, 'Material', LIMITS.material, { required: true })).filter((m) => {
    const k = /** @type {string} */ (m).toLowerCase();
    return !seen.has(k) && seen.add(k);
  });
  return { materials: /** @type {string[]} */ (materials), colors: o.colors.map(color) };
}
