// Wishes of the guest gateway (M3): shape of the data between gateway and app. Everything from the gateway counts as untrustworthy: strict check for known fields,
// foreign text without control characters, fixed limits as in the gateway. Plus the conversion of states (gateway <-> app) and the offer (material, colors) of the app.
// Entry: checkWish, checkSyncLine, stateToGateway, colorsToApp, offerOutStock, WishInvalid.
import { foreignText } from './gateway-client.js';
import { pickupFromGateway } from './gateway-pickup.js';
import { hexFromColorName } from '../inventory/color-names.js';
import { cutText } from '../../shared/cut-text.js';

const TITLE_MAX = 120;
const LINK_MAX = 500;
const NOTE_MAX = 1000;
const COLORS_MAX = 4;
const COLOR_NAME_MAX = 60;
/** Wish date YYYY-MM-DD (j11-x1: its own limit instead of the one for color names) */
const WISH_UNTIL_MAX = 10;
const MATERIAL_MAX = 30;
const COUNT_MAX = 99;
const PARTS_MAX = 1000;
const OFFER_MATERIAL_MAX = 40;
const OFFER_COLORS_MAX = 60;
const HEX_FORM = /^#[0-9a-f]{6}$/i;
export const REF_FORM = /^[a-z2-7]{12}$/;
/** States of the gateway (gateway/lib/wish-states.js) */
const GATEWAY_STATES = ['received', 'query', 'accepted', 'partial', 'finished', 'ready_for_pickup', 'collected', 'rejected', 'withdrawn'];
/** App state -> gateway state (new and changed are "received" for the guest, printed is called "done" there) */
const TO_GATEWAY = { new: 'received', changed: 'received', query: 'query', accepted: 'accepted', printed: 'finished', collected: 'collected',
  rejected: 'rejected', withdrawn: 'withdrawn' };

/** The wish from the gateway has an unusable shape: it is reported and skipped, never retried. */
export class WishInvalid extends Error {}

/**
  * Convert the app state to the gateway state.
 * @param {string} state
 * @returns {string|null} null on an unknown state
 */
export const stateToGateway = (state) => /** @type {Record<string, string>} */ (TO_GATEWAY)[state] ?? null;

/**
  * Integer in range, or error.
 * @param {unknown} v
 * @param {number} min
 * @param {number} max
 * @param {string} name
 * @returns {number}
 */
function ganz(v, min, max, name) {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) throw new WishInvalid(`Feld ${name} ungültig`);
  return v;
}

/**
  * Text or null: cleaned, shortened; non-text (object, number) is an error, so nothing silently disappears.
 * @param {unknown} v
 * @param {number} max
 * @param {string} name
 * @param {boolean} [multiline] keep line breaks
 * @returns {string|null}
 */
function text(v, max, name, multiline = false) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string') throw new WishInvalid(`Feld ${name} ungültig`);
  return foreignText(v, max, multiline) || null;
}

/**
  * Validate colors from the gateway [{ name, hex }].
 * @param {unknown} f
 * @returns {Array<{ name: string|null, hex: string|null }>}
 */
function colors(f) {
  if (!Array.isArray(f) || f.length > COLORS_MAX) throw new WishInvalid('Feld farben ungültig');
  return f.map((x) => {
    if (!x || typeof x !== 'object') throw new WishInvalid('Feld farben ungültig');
    const hex = typeof x.hex === 'string' && HEX_FORM.test(x.hex) ? x.hex.toLowerCase() : null;
    return { name: text(x.name, COLOR_NAME_MAX, 'colors.name'), hex };
  });
}

/**
  * Advice from the gateway (suggestion and reason) as one sentence for the note; null without usable data.
 * @param {unknown} v
 * @returns {string|null}
 */
function advice(v) {
  if (!v || typeof v !== 'object') return null;
  const b = /** @type {Record<string, unknown>} */ (v);
  const suggestion = text(b.suggestion, MATERIAL_MAX, 'suggestion');
  const reason = text(b.justification, NOTE_MAX, 'justification');
  return suggestion ? `Beratung im Gast-Zugang: Vorschlag ${suggestion}${reason ? ` (${reason})` : ''}` : null;
}

/** Types of guest photos, as the gateway lets them through */
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const IMAGES_MAX = 40;
const IMAGE_EDGE_MAX = 100000;
const IMAGE_BYTES_MAX = 26 * 1024 * 1024;
/** Last second of the year 9999: a later write time of the gateway is unusable */
const LAST_SECOND = 253402300799;

/**
 * Photo list of a wish (extension photo attachments): only well-formed entries; a broken entry is skipped, it must not hold back the wish.
 * @param {unknown} list
 * @returns {Array<{ id: string, messageId: number|null, type: string, width: number|null, height: number|null, size: number, sha256: string }>}
 */
function images(list) {
  if (!Array.isArray(list)) return [];
  /** Image edge in pixels or null. @param {unknown} v @returns {number|null} */
  const dim = (v) => (Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= IMAGE_EDGE_MAX ? Number(v) : null);
  /** Number of the message or null. @param {any} i @returns {number|null} */
  const messageOf = (i) => (Number.isSafeInteger(i.message_id) && i.message_id > 0 ? Number(i.message_id) : null);
  return list.slice(0, IMAGES_MAX).filter((i) => i && typeof i === 'object' && /^[0-9a-f]{16}$/.test(i.id) && IMAGE_TYPES.includes(i.type)
    && /^[0-9a-f]{64}$/.test(i.sha256) && Number.isSafeInteger(i.size) && i.size > 0 && i.size <= IMAGE_BYTES_MAX)
    .map((i) => ({ id: String(i.id), messageId: messageOf(i),
    type: String(i.type), width: dim(i.width), height: dim(i.height), size: Number(i.size), sha256: String(i.sha256) }));
}

/**
  * Validate the messages of a wish (only those of the guest are taken over). The write time (seconds of the gateway) and the app's number of a
  * workshop message only serve the order in the history: missing or unusable values are dropped, the message stays.
 * @param {unknown} list
 * @returns {Array<{ id: number, sender: string, text: string, at: number|null, appId: number|null }>}
 */
function messages(list) {
  if (!Array.isArray(list)) throw new WishInvalid('Feld nachrichten ungültig');
  /** Positive integer up to max, else null. @param {unknown} v @param {number} max @returns {number|null} */
  const optional = (v, max) => (Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= max ? Number(v) : null);
  return list.map((n) => ({ id: ganz(n && n.id, 1, Number.MAX_SAFE_INTEGER, 'messages.id'), sender: n.sender === 'guest' ? 'guest' : 'workshop',
    text: text(n.text, NOTE_MAX, 'messages.text', true) || '', at: optional(n.created_at, LAST_SECOND), appId: optional(n.app_msg_id, Number.MAX_SAFE_INTEGER) }));
}

/**
  * Validate the response of GET /sync/wish and reduce it to the fields the app needs.
 * @param {any} raw
 * @param {string} ref expected number
 * @returns {{ ref: string, extId: number, name: string, title: string, link: string|null, colors: ReturnType<typeof colors>, material: string|null, quantity: number,
 *   note: string|null, purpose: string|null, advice: string|null, wantedBy: string|null, state: string, rev: number, appRev: number, partsDone: number,
 *   partsTotal: number, messages: ReturnType<typeof messages>, images: ReturnType<typeof images>, pickup: ReturnType<typeof pickupFromGateway>,
 *   enteredByWorkshop: boolean }}
 */
export function checkWish(raw, ref) {
  const w = raw && raw.wish;
  if (!w || typeof w !== 'object' || w.ref !== ref) throw new WishInvalid('Wunsch des Gast-Zugangs ungültig (ref)');
  const title = text(w.title, TITLE_MAX, 'title');
  const state = typeof w.state === 'string' && GATEWAY_STATES.includes(w.state) ? w.state : '';
  if (!title || !state) throw new WishInvalid('Wunsch des Gast-Zugangs ungültig (titel/stand)');
  const link = text(w.link, LINK_MAX, 'link');
  if (link && !/^https?:\/\//i.test(link)) throw new WishInvalid('Feld link ungültig');
  return { ref, extId: ganz(w.ext_id, 0, Number.MAX_SAFE_INTEGER, 'ext_id'), name: text(w.name, COLOR_NAME_MAX, 'name') || 'Gast', title, link, colors: colors(w.colors),
    material: text(w.material, MATERIAL_MAX, 'material'), quantity: ganz(w.quantity, 1, COUNT_MAX, 'quantity'), note: text(w.note, NOTE_MAX, 'note', true),
    purpose: text(w.purpose, MATERIAL_MAX, 'purpose'), advice: advice(w.suggestion), wantedBy: text(w.wanted_by, WISH_UNTIL_MAX, 'wanted_by'), state,
    rev: ganz(w.rev, 0, Number.MAX_SAFE_INTEGER, 'rev'), appRev: ganz(w.app_rev, 0, Number.MAX_SAFE_INTEGER, 'app_rev'),
    partsDone: ganz(w.parts_done, 0, PARTS_MAX, 'parts_done'), partsTotal: ganz(w.parts_total, 0, PARTS_MAX, 'parts_total'), messages: messages(raw.messages),
    images: images(raw.images), pickup: pickup(w), enteredByWorkshop: w.entered_by_workshop === true };
}

/**
  * Pickup (notice, appointment) from the gateway wish; an error is called the same as the other shape errors.
 * @param {Record<string, any>} w
 * @returns {ReturnType<typeof pickupFromGateway>}
 */
function pickup(w) {
  try { return pickupFromGateway(w); } catch (e) { throw new WishInvalid(e instanceof Error ? e.message : 'Abholung ungültig'); }
}

/**
  * Validate one row from GET /sync/reconcile (numbers and states only).
 * @param {any} z
 * @returns {{ ref: string, extId: number, rev: number, appRev: number, state: string, partsDone: number, partsTotal: number, guestMessages: number, appMessages: number,
 *   enteredByWorkshop: boolean }}
 */
export function checkSyncLine(z) {
  if (!z || typeof z.ref !== 'string' || !REF_FORM.test(z.ref) || !GATEWAY_STATES.includes(z.state)) throw new WishInvalid('Abgleichzeile des Gast-Zugangs ungültig');
  const max = Number.MAX_SAFE_INTEGER;
  return { ref: z.ref, extId: ganz(z.ext_id, 0, max, 'ext_id'), rev: ganz(z.rev, 0, max, 'rev'), appRev: ganz(z.app_rev, 0, max, 'app_rev'), state: z.state,
    partsDone: ganz(z.parts_done, 0, PARTS_MAX, 'parts_done'), partsTotal: ganz(z.parts_total, 0, PARTS_MAX, 'parts_total'),
    guestMessages: ganz(z.guest_messages, 0, max, 'guest_messages'), appMessages: ganz(z.workshop_messages_app, 0, max, 'workshop_messages_app'),
    enteredByWorkshop: z.entered_by_workshop === true };
}

/**
  * Gateway colors into the app fields: the first in color/color_hex, the others as further colors (JSON text like wishes.more_colors).
 * @param {Array<{ name: string|null, hex: string|null }>} list
 * @returns {{ color: string|null, color_hex: string|null, more_colors: string|null }}
 */
export function colorsToApp(list) {
  const [first, ...rest] = list;
  const more = rest.map((f) => ({ color: f.name, hex: f.hex })).filter((f) => f.color || f.hex);
  return { color: first ? first.name : null, color_hex: first ? first.hex : null, more_colors: more.length ? JSON.stringify(more) : null };
}

/**
  * Clean a name for the offer like the gateway (gateway/lib/wish-input.js clean): NFC, no control and format characters (also zero-width), whitespace collapsed.
 * @param {unknown} text
 * @returns {string}
 */
const offerName = (text) => String(text ?? '').normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, (z) => (z === '\n' || z === '\t' ? ' ' : '')).replace(/ {2,}/g, ' ').trim();

/**
  * What the app offers guests: materials and colors of the rolls in stock (no empty rolls, no patterns), limited to the gateway limits.
  * No quantities, no prices.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} [lentOn] function "lent": lent spools are not offered
 * @returns {{ materials: string[], colors: Array<{ name: string, hex: string|null }> }}
 */
export function offerOutStock(db, lentOn = false) {
  const lines = db.prepare(`SELECT material, color, MAX(color_hex) AS hex FROM spools WHERE status <> 'empty' AND IFNULL(is_sample, 0) = 0
    AND material IS NOT NULL AND material <> '' AND NOT (? AND COALESCE(lent_to, '') <> '') GROUP BY namekey(material), namekey(color)
    ORDER BY sortkey(material), sortkey(color)`).all(Number(lentOn));
  const names = lines.map((z) => cutText(offerName(z.material), MATERIAL_MAX)).filter(Boolean);
  const materials = [...new Map(names.map((m) => [m.toLowerCase(), m])).values()].slice(0, OFFER_MATERIAL_MAX);
  const seen = new Set();
  const colorsList = [];
  for (const z of lines) {
    const name = cutText(offerName(z.color), COLOR_NAME_MAX);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    colorsList.push({ name, hex: HEX_FORM.test(String(z.hex || '')) ? String(z.hex).toLowerCase() : hexFromColorName(name) });
  }
  return { materials, colors: colorsList.slice(0, OFFER_COLORS_MAX) };
}
