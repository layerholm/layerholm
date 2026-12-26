// Shared data access of the wish modules (M3): create a number, get an own wish (someone else's = unknown), guest view, events.
// Entry point: newRef, getOwn, guestVisibility, detailVisibility, messagesFrom, wishEvent, readOffer, jsonOr, WITH_COUNTERS. No wish text leaves the gateway here.
import crypto from 'node:crypto';
import { setting, functionOn, writeEvent } from './helpers.js';
import { imagesOfWish } from './images.js';
import { RequestError } from './sync.js';
import { pickupVisibility } from './wish-pickup.js';
import { CATALOG_DEFAULT, catalogCheck } from './material-choice.js';
import { refForm } from './wish-input.js';
import { mayGuestWrite, GUEST_CHANGEABLE, FINISHED, stateDisplay, tagFrom } from './wish-states.js';

const REF_LENGTH = 12;
const REF_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
/** A byte has 256 values, the alphabet 32: the low five bits give every position the same probability. */
const REF_MASK = REF_ALPHABET.length - 1;
const UNKNOWN = 'Wunsch nicht gefunden.';

/**
 * Wish with the counter of unread workshop messages and the last message (for "write"); the caller appends the WHERE clause. "Last" and "unread" go by
 * the message number, the order of arrival, not by the shown order (created_at): a message the guest wrote before a question reached the gateway is no
 * answer to it, even if it stands below the question.
 */
export const WITH_COUNTERS = `SELECT w.*,
  (SELECT COUNT(*) FROM messages n WHERE n.wish_ref = w.ref AND n.sender = 'workshop' AND n.id > w.guest_read_until) AS unread,
  (SELECT n.sender FROM messages n WHERE n.wish_ref = w.ref ORDER BY n.id DESC LIMIT 1) AS last_by,
  (SELECT n.created_at FROM messages n WHERE n.wish_ref = w.ref ORDER BY n.id DESC LIMIT 1) AS last_time,
  (SELECT n.kind FROM messages n WHERE n.wish_ref = w.ref ORDER BY n.id DESC LIMIT 1) AS last_kind,
  (SELECT substr(f.sha256, 1, 10) FROM wish_photos f WHERE f.wish_ref = w.ref) AS has_photo,
  (SELECT 1 FROM workshop_wishes ww WHERE ww.wish_ref = w.ref) AS workshop_entered
  FROM wishes w`;

/**
 * Time for a new message: now, but never before the newest message of the wish (the clock of the gateway may have been set back).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} ref
 * @param {number} now Seconds
 * @returns {number}
 */
export function newestTime(db, ref, now) {
  return Math.max(now, Number(db.prepare('SELECT MAX(created_at) AS t FROM messages WHERE wish_ref = ?').get(ref)?.t ?? 0));
}

/**
 * New wish number: twelve characters a-z and 2-7 from the random generator, never sequential and not guessable.
 * @returns {string}
 */
export function newRef() {
  return Array.from(crypto.randomBytes(REF_LENGTH), (b) => REF_ALPHABET[b & REF_MASK]).join('');
}

/**
 * Read JSON text; for unusable content the default (the gateway wrote the texts itself, a broken row must not lock a guest out).
 * @param {unknown} text
 * @param {any} defaults
 * @returns {any}
 */
export function jsonOr(text, defaults) {
  if (typeof text !== 'string') return defaults;
  try { return JSON.parse(text); } catch { return defaults; } // broken row: default instead of a crash
}

/**
 * Offer of the workshop (materials and colors) as the app set it; empty without an offer.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {{ materials: string[], colors: Array<{ name: string, hex: string|null }> }}
 */
export function readOffer(db) {
  const a = jsonOr(setting(db, 'offer', ''), {});
  return { materials: Array.isArray(a.materials) ? a.materials : [], colors: Array.isArray(a.colors) ? a.colors : [] };
}

/**
 * Question catalog of the workshop (setting "catalog", set by the app and checked once more here); without a valid catalog or with the
 * catalog editor switched off (function catalog) the default applies (version 1).
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {typeof CATALOG_DEFAULT}
 */
export function readCatalog(db) {
  const raw = functionOn(db, 'catalog') ? setting(db, 'catalog', '') : '';
  if (!raw) return CATALOG_DEFAULT;
  try { return catalogCheck(jsonOr(raw, null)); } catch { return CATALOG_DEFAULT; /* broken row: default instead of a guest without a catalog */ }
}

/**
 * Get an own wish. Someone else's and unknown numbers give the same answer (404), so what exists cannot be guessed.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} accountId
 * @param {unknown} ref
 * @returns {Record<string, any>} Row with the counters from WITH_COUNTERS
 * @throws {RequestError} 404
 */
export function getOwn(db, accountId, ref) {
  const z = refForm(ref) ? db.prepare(`${WITH_COUNTERS} WHERE w.ref = ? AND w.account_id = ?`).get(String(ref), accountId) : null;
  if (!z) throw new RequestError(404, UNKNOWN);
  return z;
}

/**
 * Wish for the guest: only what they may see (no times except the day they placed it, no printer names, no check values).
 * @param {Record<string, any>} z Row from WITH_COUNTERS
 * @param {number} now Seconds
 * @param {boolean} [pickupOn] Feature "pickup" of the app on (otherwise without hint, appointment and photo)
 * @returns {Record<string, any>}
 */
export function guestVisibility(z, now, pickupOn = false) {
  const last = z.last_by ? { sender: String(z.last_by), time: Number(z.last_time) } : null;
  return { ref: z.ref, title: z.title, link: z.link, colors: jsonOr(z.colors, []), material: z.material, quantity: Number(z.quantity), note: z.note,
    ...stateDisplay(/** @type {any} */ (z)), ...answeredDisplay(z, last), parts_done: Number(z.parts_done), parts_total: Number(z.parts_total),
    ...pickupVisibility(z, pickupOn), unread: Number(z.unread), ...(z.state === 'rejected' ? { reject_reason: z.reject_reason ?? null } : {}),
    changeable: GUEST_CHANGEABLE.includes(z.state), can_write: mayGuestWrite(z.state, last, now), day: tagFrom(Number(z.created_at)),
    answer_expected: answerExpected(z, last), ...(z.workshop_entered ? { entered_by_workshop: true } : {}) };
}

/**
 * The workshop asked and the guest has answered (a message or a changed wish the workshop has not fetched): the status says so at once,
 * not only after the app has reacted.
 * @param {Record<string, any>} z row from WITH_COUNTERS
 * @param {{ sender: string }|null} last
 * @returns {{ state_text?: string, answered?: true }}
 */
function answeredDisplay(z, last) {
  if (z.state !== 'query' || (last?.sender !== 'guest' && !(Number(z.rev) > Number(z.app_rev)))) return {};
  return { state_text: 'Antwort gesendet', answered: true };
}

/**
 * Does the workshop wait for an answer? Its last message is a question (art 'frage', only sent after the acceptance) and the wish is not finished.
 * @param {Record<string, any>} z row from WITH_COUNTERS
 * @param {{ sender: string }|null} last
 * @returns {boolean}
 */
function answerExpected(z, last) {
  return Boolean(last) && last?.sender === 'workshop' && z.last_kind === 'question' && !FINISHED.includes(String(z.state));
}

/**
 * Messages of a wish for the guest (without times); "unread" are workshop messages they have not read yet. A workshop change of
 * material/color carries kind "change" and the day (YYYY-MM-DD), otherwise both fields are missing.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} ref
 * @param {number} readUntil highest read message number
 * @param {ReturnType<typeof imagesOfWish>} [images] images of the wish: those of a message go into that message (field images)
 * @returns {Array<{ id: number, sender: string, text: string, unread: boolean, kind?: string, day?: string, images?: object[] }>}
 */
export function messagesFrom(db, ref, readUntil, images = []) {
  return db.prepare('SELECT id, sender, text, kind, created_at FROM messages WHERE wish_ref = ? ORDER BY created_at, id').all(ref)
    .map((n) => ({ id: Number(n.id), sender: String(n.sender), text: String(n.text), unread: n.sender === 'workshop' && Number(n.id) > readUntil,
      ...(n.kind === 'change' ? { kind: 'change', day: tagFrom(Number(n.created_at)) } : {}), ...(n.kind === 'question' ? { kind: 'question' } : {}),
      ...imagesOn(images, Number(n.id)) }));
}

/**
 * Images of one message (or of the wish itself with null) as the guest sees them; no field when there are none.
 * @param {ReturnType<typeof imagesOfWish>} images
 * @param {number|null} messageId
 * @returns {{ images?: Array<{ id: string, type: string, width: number, height: number }> }}
 */
function imagesOn(images, messageId) {
  const own = images.filter((i) => i.message_id === messageId).map((i) => ({ id: i.id, type: i.type, width: i.width, height: i.height }));
  return own.length ? { images: own } : {};
}

/**
 * Detail view for the guest: the list view plus purpose, desired date, answers of the question catalog, advice and messages.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Record<string, any>} z Row from WITH_COUNTERS
 * @param {number} now Seconds
 * @returns {Record<string, any>}
 */
export function detailVisibility(db, z, now) {
  const v = jsonOr(z.proposal, null);
  const images = imagesOfWish(db, String(z.ref));
  const advice = v ? { follow_up: Boolean(v.follow_up), suggestion: v.suggestion, alternatives: v.alternatives, justification: v.justification } : null;
  // parts: the list of the workshop (quantity, material, colour, printed), only when the app sent one
  return { ...guestVisibility(z, now, functionOn(db, 'pickup')), ...(z.parts ? { parts: jsonOr(z.parts, []) } : {}), purpose: z.purpose, wanted_by: z.wish_until,
    answers: jsonOr(z.catalog_answers, null), advice,
    ...imagesOn(images, null), messages: messagesFrom(db, z.ref, Number(z.guest_read_until), images) };
}

/**
 * Write an event about a wish for the app: account_id, ext_id and ref are always in the payload (and in the columns), plus "extra" (rev, message_row_id).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} kind wish_new, wish_changed, wish_withdrawn or message_new
 * @param {string} accountId
 * @param {string} ref
 * @param {Record<string, number>} extra
 * @param {number} now Seconds
 * @returns {void}
 */
export function wishEvent(db, kind, accountId, ref, extra, now) {
  const k = db.prepare('SELECT ext_id FROM accounts WHERE id = ?').get(accountId);
  writeEvent(db, kind, { account_id: accountId, ext_id: k ? k.ext_id : null, ref, ...extra }, now);
}
