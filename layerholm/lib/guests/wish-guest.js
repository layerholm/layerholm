// Shared building blocks of the print wishes: validate a wish's details (wishFields, quantity, further colors), photo from the request, text of the notices to the owner.
// Since M9 guests change their wishes only in the gateway; the app no longer keeps guest accounts for that.
import { readText } from '../core/input-values.js';
import { photoOutDataUrl } from './wish-photo.js';
import { purposeOut } from '../inventory/material-help.js';

/** States in which the guest may still change their wish (not yet accepted) */
export const GUEST_OPEN = ['new', 'changed', 'query'];
const MAX_QTY = 99;
const MAX_TITLE = 120;
const MAX_LINK = 500;
const MAX_NOTE = 1000;
export const MAX_COLOR = 60;
export const MAX_MATERIAL = 30;

/**
 * Validate a wish's details – the same on create and on edit. Without a title the model's name applies.
 * @param {Record<string, any>} body
 * @param {Record<string, any>|null|undefined} model model from the library (name)
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {{ link: string|null, title: string, color: string|null, color_hex: string|null, material: string|null, qty: number, note: string|null,
 *   purpose: string|null, more_colors: string|null }}
 */
export function wishFields(body, model, HttpError) {
  const link = readText(body.link, MAX_LINK);
  if (link && !/^https?:\/\//i.test(link)) throw new HttpError(400, 'Link mit https:// oder http:// angeben');
  const title = readText(body.title, MAX_TITLE) || (model ? model.name : null);
  if (!title) throw new HttpError(400, 'Titel, Link oder ein Modell aus der Bibliothek angeben');
  const hex = /^#[0-9a-f]{6}$/i.test(String(body.color_hex || '')) ? String(body.color_hex).toLowerCase() : null;
  const qty = countOut(body.qty, HttpError);
  return { link, title, color: readText(body.color, MAX_COLOR), color_hex: hex, material: readText(body.material, MAX_MATERIAL),
    qty, note: readText(body.note, MAX_NOTE), purpose: purposeOut(body.purpose), more_colors: furtherColorsText(body.more_colors) };
}

/** At most this many further colors per wish (with the first, four – as many as an AMS holds) */
export const MAX_FURTHER_COLORS = 3;
const HEX_RE = /^#[0-9a-f]{6}$/i;
/**
 * Read further colors of a multicolor print (wish of 2 Dec): list or stored JSON text; per color name and/or color code,
 * empty entries are dropped, at most MAX_FURTHER_COLORS.
 * @param {unknown} value input ([{ color, hex }]) or stored text
 * @returns {Array<{ color: string|null, hex: string|null }>}
 */
export function furtherColors(value) {
  let list = value;
  if (typeof value === 'string') { try { list = JSON.parse(value); } catch { return []; } }
  if (!Array.isArray(list)) return [];
  return list.map((f) => ({ color: readText(f && f.color, MAX_COLOR), hex: HEX_RE.test(String(f && f.hex || '')) ? String(f.hex).toLowerCase() : null }))
    .filter((f) => f.color || f.hex).slice(0, MAX_FURTHER_COLORS);
}
/** Further colors as text for the database (none = null). @param {unknown} value @returns {string|null} */
const furtherColorsText = (value) => { const l = furtherColors(value); return l.length ? JSON.stringify(l) : null; };

/**
 * Quantity of a wish: empty = 1; a number or a number with a piece word = that number; otherwise 400 instead of silently 1 (audit run 5, La-3).
 * @param {unknown} value
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {number} 1 to MAX_QTY
 */
function countOut(value, HttpError) {
  const text = String(value ?? '').trim();
  if (!text) return 1;
  // only a whole number, at most followed by a piece word or "x" – "1e3" silently became 1, "2.9" silently 2 (audit run 6, F6-4)
  const number = Number((/^(\d{1,6})\s*(?:stück|stk\.?|x|mal)?$/i.exec(text) || [])[1]);
  if (!number) throw new HttpError(400, 'Anzahl als ganze Zahl angeben, z. B. 2');
  return Math.min(MAX_QTY, number);
}

/**
 * Read the photo from the request (data: URL), cleaned; errors as 400.
 * @param {Record<string, any>} body
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {{ buf: Buffer, ext: string }|null}
 */
export function wishPhoto(body, HttpError) {
  try { return photoOutDataUrl(body.photo); } catch (e) { throw new HttpError(400, e.message); }
}

/**
 * Text of the notice to the owner – without names and content (notices go through third-party services).
 * @param {'answer'|'message'|'changed'|'withdrawn'|'withdrawn_new'|'appointment'|'appointment_conflict'} kind withdrawn: after the acceptance
 * @returns {{ title: string, text: string }}
 */
export const wishGuestMessage = (kind) => (kind === 'answer'
  ? { title: '💬 Antwort auf eine Rückfrage', text: 'Antwort auf eine Rückfrage zu einem Druckwunsch. Einzelheiten in der App' }
  : kind === 'message'
    ? { title: '💬 Nachricht zu einem Druckwunsch', text: 'Ein Gast hat zu einem Druckwunsch geschrieben. Einzelheiten in der App' }
  : kind === 'withdrawn_new'
    ? { title: '↩ Druckwunsch zurückgezogen', text: 'Ein Druckwunsch wurde zurückgezogen, bevor du ihn angenommen hast. Einzelheiten in der App' }
  : kind === 'appointment_conflict'
    ? { title: '📅 Abholtermin: anderer Vorschlag', text: 'Ein Gast hat einen anderen Abholtermin vorgeschlagen, deine Änderung wurde nicht übernommen. Einzelheiten in der App' }
  : kind === 'appointment'
    ? { title: '📅 Abholtermin', text: 'Ein Gast hat einen Abholtermin vorgeschlagen oder zugesagt. Einzelheiten in der App' }
  : kind === 'withdrawn'
    ? { title: '↩ Druckwunsch zurückgezogen', text: 'Ein schon angenommener Druckwunsch wurde zurückgezogen. Einzelheiten in der App' }
    : { title: '✏ Druckwunsch geändert', text: 'Ein Druckwunsch wurde geändert. Einzelheiten in der App' });

/**
 * Color details of a wish for the project note: material and all colors, for a multicolor print also the further ones
 * ("Farben: PLA Rot, Blau, #ffcc00"); null without color and material (audit run 9, F9d-01: before, only the first color).
 * @param {Record<string, any>} w wish
 * @returns {string|null}
 */
export function colorLine(w) {
  const colors = [w.color, ...furtherColors(w.more_colors).map((f) => f.color || f.hex)].filter(Boolean);
  if (!colors.length && !w.material) return null;
  return `${colors.length > 1 ? 'Farben' : 'Farbe'}: ${[w.material, colors.join(', ')].filter(Boolean).join(' ')}`;
}
