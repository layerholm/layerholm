// Data for "rebuild gateway" (M7): how accounts from the capsules, wishes and their numbers look for the gateway (routes POST /sync/rebuild-accounts and
// /sync/rebuild-wishes). Belongs to lib/gateway/gateway-rebuild.js. The app is the source of truth: payloads are built from its tables; only the small
// lookup table gateway_wish_ref (wish -> gateway number) is changed here, so a second run reuses the same numbers and nothing is created twice.
// Entry: refTable, refReserve, refFor, guestEntry, wishPayloadsFor, pieces, shortenBytes.
import crypto from 'node:crypto';
import { jsonOr } from '../util/util.js';
import { timeMs } from '../guests/guest-data.js';
import { stateToGateway } from './gateway-wish-form.js';
import { noteVersion, partsFrom } from './gateway-wish-send.js';
import { TAG_SEC } from './gateway-time.js';
import { purposeOut } from '../inventory/material-help.js';
import { cutText } from '../../shared/cut-text.js';

const MS_PER_SEC = 1000;
const TAG_MS = TAG_SEC * MS_PER_SEC;
const ISO_DATE = 10; // length of "YYYY-MM-DD"
/** Completed wishes older than this stay in the app (the gateway removes them after that many days anyway, E9) */
const FINISHED_DAYS = 30;
const FINISHED = new Set(['collected', 'rejected', 'withdrawn']);
const REF_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
const REF_LENGTH = 12;
const REF_MASK = 31;
const MESSAGES_MAX = 40;
const TEXT_MAX = 1000; // bytes (not characters): umlauts and emojis must not push a package over the gateway's 64 KB
/** The gateway accepts no more than this many accounts or wishes per request (gateway/lib/rebuild.js) */
export const ACCOUNTS_PER_PACKAGE = 100;
export const WISHES_PER_PACKAGE = 20;
const TITLE_MAX = 120;
const COLORS_MAX = 4;
const COLOR_NAME_MAX = 60;
const MATERIAL_MAX = 30;
const COUNT_MAX = 99;
const HEX_FORM = /^#[0-9a-f]{6}$/i;
const DATE_FORM = /^\d{4}-\d{2}-\d{2}$/;
/** Size of a package in bytes (the gateway accepts at most 64 KB per request) */
export { TAG_SEC };
export const PACKAGE_MAX_BYTES = 40000;

/**
 * Create the lookup table of the wish numbers (once).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function refTable(db) {
  db.exec('CREATE TABLE IF NOT EXISTS gateway_wish_ref (wish_id INTEGER PRIMARY KEY, ref TEXT NOT NULL UNIQUE)');
}

/**
  * Reserve a number for a wish the gateway no longer knows: the wish loses its link but keeps its number, so
  * "rebuild gateway" sends it back under the same number (links and open guest pages stay valid).
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @param {string} ref
 * @returns {void}
 */
export function refReserve(db, wishId, ref) {
  refTable(db);
  db.prepare('INSERT OR REPLACE INTO gateway_wish_ref (wish_id, ref) VALUES (?, ?)').run(wishId, ref);
}

/**
  * New wish number as in the gateway: twelve characters a-z and 2-7 from the random generator.
 * @returns {string}
 */
export function newRef() {
  return Array.from(crypto.randomBytes(REF_LENGTH), (b) => REF_ALPHABET[b & REF_MASK]).join('');
}

/**
  * Number for the wish in the gateway: once assigned it stays (a second run creates nothing twice in the gateway).
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {string}
 */
export function refFor(db, wishId) {
  const z = db.prepare('SELECT ref FROM gateway_wish_ref WHERE wish_id = ?').get(wishId);
  if (z) return String(z.ref);
  const ref = newRef();
  db.prepare('INSERT INTO gateway_wish_ref (wish_id, ref) VALUES (?, ?)').run(wishId, ref);
  return ref;
}

/**
  * Entry in gateway_guests for a guest the gateway knows (added from the capsule): this way the "Guests" page shows all guests, and blocking, extending and deleting
  * work for them the same way as for any other. An existing entry keeps its other fields.
 * @param {import('../core/types.js').Db} db
 * @param {{ id: number }} u guest (number of the shadow account)
  * @param {Record<string, any>} payload account in the gateway form (capsule payload)
 * @param {number} nowMs
 * @returns {void}
 */
export function guestEntry(db, u, payload, nowMs) {
  db.prepare(`INSERT INTO gateway_guests (user_id, status, invitation_until, expires_at, permanent, account_created_at) VALUES (?, ?, 0, ?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET status = excluded.status, expires_at = excluded.expires_at, permanent = excluded.permanent`)
    .run(u.id, payload.status === 'blocked' ? 'blocked' : 'active', payload.expires_at ?? null, payload.permanent ? 1 : 0, new Date(nowMs).toISOString());
}

/**
  * Colors of the app wish as a list { name, hex } (at most four, only with names: the gateway requires one).
 * @param {Record<string, any>} w
 * @returns {Array<{ name: string, hex: string|null }>}
 */
function colorsList(w) {
  const more = jsonOr(w.more_colors || '[]', []);
  const raw = [{ color: w.color, hex: w.color_hex }, ...(Array.isArray(more) ? more : [])];
  return raw.filter((f) => f && typeof f.color === 'string' && f.color.trim())
    .map((f) => ({ name: cutText(f.color.trim(), COLOR_NAME_MAX), hex: typeof f.hex === 'string' && HEX_FORM.test(f.hex) ? f.hex.toLowerCase() : null })).slice(0, COLORS_MAX);
}

/**
  * History of the wish: the latest messages (the rest stays in the app), workshop messages with their number as app_msg_id and their kind.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {Array<{ sender: string, text: string, created_at: number, app_msg_id: number|null, kind?: string }>}
 */
function messagesList(db, wishId) {
  const lines = db.prepare('SELECT id, sender, text, created_at, kind FROM wish_messages WHERE wish_id = ? ORDER BY created_at DESC, id DESC LIMIT ?').all(wishId, MESSAGES_MAX);
  return lines.reverse().filter((n) => String(n.text || '').trim())
    .map((n) => ({ sender: n.sender === 'guest' ? 'guest' : 'workshop', text: shortenBytes(String(n.text), TEXT_MAX), created_at: Math.floor(timeMs(n.created_at) / MS_PER_SEC),
      app_msg_id: n.sender === 'guest' ? null : Number(n.id), ...(n.sender !== 'guest' && n.kind ? { kind: String(n.kind) } : {}) }));
}

/**
  * Wish date only if it is today or later (the gateway rejects past dates).
 * @param {unknown} value
 * @param {number} nowMs
 * @returns {string|null}
 */
function appointmentOk(value, nowMs) {
  const t = typeof value === 'string' && DATE_FORM.test(value) ? value : null;
  return t && t >= new Date(nowMs - TAG_MS).toISOString().slice(0, ISO_DATE) ? t : null;
}

/**
 * The guest's note: without the advice line of the app, within the bytes of a package.
 * @param {unknown} note
 * @returns {string|null}
 */
function noteForGuest(note) {
  const own = noteVersion(note);
  return own ? shortenBytes(own, TEXT_MAX) : null;
}

/**
  * Wish from the app in the gateway form.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} w row from wishes
 * @param {number} nowMs
 * @returns {Record<string, unknown>}
 */
function wishPayload(db, w, nowMs) {
  const t = partsFrom(db, Number(w.id));
  const link = typeof w.link === 'string' && /^https?:\/\/\S+$/i.test(w.link.trim()) ? w.link.trim() : null;
  return { app_id: w.id, ref: refFor(db, Number(w.id)), ext_id: w.user_id, title: cutText(String(w.title || '').trim(), TITLE_MAX) || 'Wunsch', link,
    colors: colorsList(w), material: w.material ? cutText(String(w.material), MATERIAL_MAX) : null, quantity: Math.max(1, Math.min(COUNT_MAX, Number(w.qty) || 1)),
    note: noteForGuest(w.note), purpose: purposeOut(w.purpose), wanted_by: appointmentOk(w.wanted_by, nowMs),
    state: stateToGateway(w.status) || 'received', parts_done: Math.min(t.done, t.total), parts_total: t.total,
    created_at: Math.floor(timeMs(w.created_at) / MS_PER_SEC), messages: messagesList(db, Number(w.id)) };
}

/**
  * Highest number of a workshop message of the wish (0 if there is none).
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {number}
 */
export function highestWorkshopMessage(db, wishId) {
  return Number(db.prepare("SELECT COALESCE(MAX(id), 0) AS n FROM wish_messages WHERE wish_id = ? AND sender <> 'guest'").get(wishId)?.n) || 0;
}

/**
  * Wishes with the given numbers in the gateway form (rebuild, M7): the gateway number stays the same via gateway_wish_ref,
  * completed wishes older than 30 days are not carried over.
 * @param {import('../core/types.js').Db} db
 * @param {number[]} wishIds
 * @param {number} nowMs
  * @param {number} [days] period for completed wishes (the gateway's deletion period; what it deleted on time does not come back)
 * @returns {{ list: Array<{ payload: Record<string, any>, msgUntil: number }>, skipped: number }}
 */
export function wishPayloadsFor(db, wishIds, nowMs, days = FINISHED_DAYS) {
  if (!wishIds.length) return { list: [], skipped: 0 };
  const all = db.prepare(`SELECT * FROM wishes WHERE id IN (${wishIds.map(() => '?').join(', ')}) ORDER BY id`).all(...wishIds);
  const limit = nowMs - days * TAG_MS;
  const good = all.filter((w) => !(FINISHED.has(w.status) && timeMs(w.updated_at) < limit));
  return { list: good.map((w) => ({ payload: wishPayload(db, w, nowMs), msgUntil: highestWorkshopMessage(db, Number(w.id)) })), skipped: all.length - good.length };
}

/**
  * Shorten text to at most this many bytes (UTF-8, as JSON writes it) without splitting a character.
 * @param {string} text
 * @param {number} maxBytes
 * @returns {string}
 */
export function shortenBytes(text, maxBytes) {
  let out = '';
  let n = 0;
  for (const chars of text) {
    n += Buffer.byteLength(JSON.stringify(chars)) - 2; // size of the character in the package (a quotation mark, e.g., takes two bytes)
    if (n > maxBytes) break;
    out += chars;
  }
  return out;
}

/**
  * Split payloads into packages that are neither larger than maxBytes nor longer than the maximum count (a single entry always gets its own package).
 * @param {object[]} list
 * @param {number} maxCount what the gateway accepts per request
 * @param {number} [maxBytes]
 * @returns {object[][]}
 */
export function pieces(list, maxCount, maxBytes = PACKAGE_MAX_BYTES) {
  /** @type {object[][]} */
  const packages = [];
  let batch = /** @type {object[]} */ ([]);
  let size = 0;
  for (const e of list) {
    const n = Buffer.byteLength(JSON.stringify(e));
    if (batch.length && (size + n > maxBytes || batch.length >= maxCount)) { packages.push(batch); batch = []; size = 0; }
    batch.push(e);
    size += n;
  }
  if (batch.length) packages.push(batch);
  return packages;
}
