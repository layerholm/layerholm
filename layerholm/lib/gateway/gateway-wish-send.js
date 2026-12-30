// Send state, parts and workshop messages to the guest gateway (M3). Belongs to lib/gateway/gateway-wishes.js. The app is authoritative, but never blindly:
//  - every call names the last known revision ('rev_erwartet'); if the guest has changed something in the meantime, the gateway answers 409, the app first
//    fetches the guest's state (for example a withdrawal) and then sends again;
//  - a rejected row (400) does not hold up the others: it is logged and not retried every tick;
//  - a network error is passed on after the other wishes, then the tick comes again.
// Entry: createWishSend({ db, client, retrieve, log }) → { dispatch, shouldSend }.
import { MAX_MESSAGE } from '../guests/wish-history.js';
import { stateToGateway } from './gateway-wish-form.js';
import { purposeOut } from '../inventory/material-help.js';
import { pickupExpected, stateWithPickup } from './gateway-pickup.js';
import { sentRead, sentText } from './gateway-sent.js';
import { DELETED_NAME } from './gateway-guest-delete.js';
import { MS_PER_SECOND } from '../util/time-units.js';
import { PROTOCOL_LATEST } from '../../shared/protocol.js';
import { refReserve } from './gateway-rebuild-data.js';
import { LIST_STATES, partsLoad, partsProgress } from '../guests/wish-parts.js';
import { cutText } from '../../shared/cut-text.js';

/**
 * Two optional texts are the same when both are empty or equal.
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
function same(a, b) {
  return (a || null) === (b || null);
}

/**
 * Pieces of a wish for the guest: from the acceptance on the sum of the rows of the parts list (finished: what is printed), before that the entries in the queue
 * as before (lib/guests/wish-parts.js partsProgress). After the first of three pieces the guest sees "1 von 3" (f11-3).
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {{ total: number, done: number }}
 */
export const partsFrom = (db, wishId) => partsProgress(db, wishId);

/** States in which the guest still changes their wish themselves; after that the workshop version applies (f11-5, D12) */
const GUEST_OPEN = ['new', 'changed', 'query'];
const TITLE_MAX = 120;
const MATERIAL_MAX = 30;
const LINK_MAX = 500;
const COUNT_MAX = 99;
const NOTE_MAX = 1000;
const COLORS_MAX = 4;
const COLOR_NAME_MAX = 60;
/** Line with which the app appends the gateway advice to the note (gateway-wish-form.js, advice); the guest does not see it as their note */
/** Gateway state in words for the log (the value itself is English). */
const STATE_WORD = { received: 'Eingegangen', query: 'Rückfrage', accepted: 'Angenommen', partial: 'Teilweise', finished: 'Fertig',
  ready_for_pickup: 'Abholbereit', collected: 'Abgeholt', rejected: 'Abgelehnt', withdrawn: 'Zurückgezogen' };
const ADVICE_LINES = ['Beratung im Gast-Zugang:', 'Beratung in der Pforte:']; // the second one: notes stored before
const DATE_FORM = /^\d{4}-\d{2}-\d{2}$/;
const HEX_FORM = /^#[0-9a-f]{6}$/i;

/**
  * App note for the guest: without the line with the gateway advice.
 * @param {unknown} note
 * @returns {string|null}
 */
export const noteVersion = (note) => cutText(String(note ?? '').split('\n').filter((z) => !ADVICE_LINES.some((a) => z.startsWith(a))).join('\n').trim(), NOTE_MAX) || null;

/**
  * Colors of the wish as a gateway list: the first color, then the others (more_colors); without names the color code counts as the name.
 * @param {Record<string, any>} w
 * @returns {Array<{ name: string, hex: string|null }>}
 */
export function colorsVersion(w) {
  /** @type {Array<{ color?: unknown, hex?: unknown }>} */
  let more = [];
  try { const j = JSON.parse(String(w.more_colors || '[]')); if (Array.isArray(j)) more = j; } catch { /* broken text: no further colours */ }
  /** @type {Array<{ name: string, hex: string|null }>} */
  const list = [];
  for (const f of [{ color: w.color, hex: w.color_hex }, ...more]) {
    const hex = typeof f?.hex === 'string' && HEX_FORM.test(f.hex) ? f.hex.toLowerCase() : null;
    const name = cutText(String(f?.color ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim(), COLOR_NAME_MAX) || hex;
    if (name) list.push({ name, hex });
  }
  return list.slice(0, COLORS_MAX);
}

/**
  * App version for the gateway: from acceptance on, the guest sees what is in the workshop, no longer their own version (all fields they can change,
  * f2-2). Valid values only; the link only with http(s).
 * @param {Record<string, any>} w wish of the app
 * @returns {{ edition?: { title: string, link: string|null, material: string|null, quantity: number, colors: Array<{ name: string, hex: string|null }>,
 *   note: string|null, purpose: string|null, wanted_by: string|null } }}
 */
export function versionFrom(w) {
  const title = cutText(String(w.title ?? '').trim(), TITLE_MAX);
  if (GUEST_OPEN.includes(w.status) || !title) return {};
  const link = String(w.link ?? '').trim();
  const until = String(w.wanted_by ?? '');
  return { edition: { title, link: /^https?:\/\/\S+$/i.test(link) && link.length <= LINK_MAX ? link : null,
    material: cutText(String(w.material ?? '').trim(), MATERIAL_MAX) || null, quantity: Math.min(COUNT_MAX, Math.max(1, Number(w.qty) || 1)),
    colors: colorsVersion(w), note: noteVersion(w.note), purpose: purposeOut(w.purpose), wanted_by: DATE_FORM.test(until) ? until : null } };
}

/**
 * Parts list for the guest: only with a list of several rows or a row that differs from the wish itself (then the message of a plain wish stays byte-identical);
 * a list that went back to one row after the gateway had one is sent as null so the gateway drops it. Row: quantity, material, colour, colour code, printed.
 * @param {Record<string, any>} w wish of the app
 * @param {import('../core/types.js').Db} db
 * @returns {{ parts?: Array<{ qty: number, material: string|null, color: string|null, color_hex: string|null, done_qty: number }>|null }}
 */
export function partsOut(w, db) {
  const sentBefore = Array.isArray(sentRead(w.gateway_sent).parts);
  if (!LIST_STATES.includes(w.status)) return sentBefore ? { parts: null } : {};
  const rows = partsLoad(db, w);
  const one = rows.length === 1 && rows[0].qty === Math.max(1, Number(w.qty) || 1) && same(rows[0].material, w.material) && same(rows[0].color, w.color);
  if (one) return sentBefore ? { parts: null } : {};
  return { parts: rows.map((r) => ({ qty: r.qty, material: r.material, color: r.color, color_hex: r.color_hex, done_qty: Math.min(r.qty, r.done_qty) })) };
}

/** Longest reason for the guest (same limit as in the wish route, lib/printing/print-wishes.js) */
const REJECT_REASON_MAX = 500;

/**
 * Reason for the guest of a declined wish; only a declined wish with a reason carries the field (the gateway drops it when the state leaves 'abgelehnt').
 * @param {Record<string, any>} w wish of the app
 * @returns {{ reject_reason?: string }}
 */
export function reasonFrom(w) {
  const reason = cutText(String(w.reject_reason ?? '').trim(), REJECT_REASON_MAX);
  return w.status === 'rejected' && reason ? { reject_reason: reason } : {};
}

/**
  * Did the gateway reject the request as invalid (400)? That does not change on retry.
 * @param {unknown} err
 * @returns {boolean}
 */
const rejection = (err) => /** @type {any} */ (err)?.status === 400;

/**
  * Where a workshop message belongs in the gateway's history: when it was written, on the clock of the gateway, and the newest guest message the
  * app had then.
 * @param {import('../core/types.js').Db} db
 * @param {number} offset seconds the clock of the gateway is ahead of the app's
 * @param {Record<string, any>} n row of wish_messages
 * @returns {{ written_at?: number, after_id?: number }}
 */
function placeFields(db, offset, n) {
  const written = Math.floor(Date.parse(n.created_at) / MS_PER_SECOND) + offset;
  let known = 0;
  try {
    known = Number(db.prepare("SELECT MAX(gateway_id) AS n FROM wish_messages WHERE wish_id = ? AND sender = 'guest' AND id < ?").get(n.wish_id, n.id)?.n) || 0;
  } catch { /* partial database without the column: no guest message to stay below */ }
  return { ...(written > 0 ? { written_at: written } : {}), ...(known ? { after_id: known } : {}) };
}

/**
  * The forms of one workshop message, the fullest first. kind goes along only for a change entry or a question after the acceptance. An older
  * gateway rejects unknown fields (400): the message then goes without the place fields, a question also without kind, so nothing is lost.
 * @param {Record<string, any>} n row of wish_messages
 * @param {ReturnType<typeof placeFields>} place
 * @returns {Array<Record<string, unknown>>}
 */
function messageForms(n, place) {
  const plain = { text: cutText(String(n.text), MAX_MESSAGE), app_msg_id: Number(n.id) };
  const known = { ...plain, ...(n.kind ? { kind: String(n.kind) } : {}) };
  return [...(Object.keys(place).length ? [{ ...known, ...place }] : []), known, ...(n.kind === 'question' ? [plain] : [])];
}

/**
  * Sending state and messages.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {() => ReturnType<typeof import('./gateway-client.js').createGatewayClient>} deps.client
 * @param {(ref: string) => Promise<void>} deps.retrieve fetches the wish from the gateway and takes it over (state of the guest)
 * @param {(m: string) => void} deps.log
 * @param {(m: string) => void} [deps.info] a sent state (level info, without names; default: log)
 * @param {() => boolean} [deps.pickupOn] function "guest_gateway_pickup" (M8): notice, appointment and "ready for pickup" go out with the state
 * @param {ReturnType<typeof import('./gateway-photo-send.js').createPhotoSend>|null} [deps.foto] sends the photo of the finished print (only with pickupOn)
 * @returns {{ dispatch: () => Promise<number>, shouldSend: (w: Record<string, any>) => Record<string, any>, rejected: () => string[] }}
 */
export function createWishSend({ db, client, retrieve, log, info = log, pickupOn: pickupAn = () => false, foto: photo = null }) {
  /** Wishes whose state the gateway rejected (number -> time); the guest keeps seeing the old state there (j11-13). @type {Map<string, string>} */
  const rejected = new Map();
  /**
    * Desired state of an app wish for the gateway.
   * @param {Record<string, any>} w
   * @returns {Record<string, any>} state, parts_done, parts_total; with the function "guest_gateway_pickup" also notice and appointment
   */
  function shouldSend(w) {
    const t = partsFrom(db, w.id);
    const base = { state: stateToGateway(w.status) || 'received', parts_done: Math.min(t.done, t.total), parts_total: t.total, ...versionFrom(w),
      ...reasonFrom(w), ...partsOut(w, db) };
    return pickupAn() ? { ...base, state: stateWithPickup(w, base.state), ...pickupExpected(w) } : base;
  }
  /** Is there a photo to send or delete? @param {Record<string, any>} w @returns {boolean} */
  const photoOpen = (w) => Boolean(photo && pickupAn() && photo.open(w));
  /**
    * A request to /sync/state with the expected revision; a rejection (400) is logged and counts as done.
   * @param {string} ref
   * @param {number} rev last known revision
   * @param {Record<string, any>} fields
   * @param {string} what name for the log
   * @param {boolean} [quiet] do not log a rejection (the caller tries again differently)
   * @returns {Promise<number>} new revision
   */
  async function send(ref, rev, fields, what, quiet = false) {
    try {
      const a = await client().state({ ref, expected_rev: rev, ...fields });
      rejected.delete(ref);
      const fresh = a && Number.isSafeInteger(a.rev) ? a.rev : rev;
      info(`Gast-Zugang: ${what} zu Wunsch ${ref} gesendet (Stand ${/** @type {Record<string, string>} */ (STATE_WORD)[fields.state] ?? fields.state ?? '-'}, Revision ${fresh})`);
      return fresh;
    } catch (err) {
      if (!rejection(err)) throw err;
      if (!rejected.has(ref)) rejected.set(ref, new Date().toISOString());
      if (!quiet) {
        log(`Gast-Zugang: ${what} zu Wunsch ${ref} abgelehnt (${/** @type {Error} */ (err).message}). Der Gast sieht dort weiter den alten Stand, `
          + 'bis sich der Soll-Stand ändert');
      }
      return rev; // rejected: the same request would be rejected again, the revision stays
    }
  }
  /**
    * Record the progress of a wish (also after an error: what arrived is not sent twice).
   * @param {number} id
   * @param {{ sent: string|null, msgUntil: number, rev: number }} st
   * @returns {void}
   */
  function save(id, st) {
    db.prepare('UPDATE wishes SET gateway_sent = ?, gateway_msg_until = ?, gateway_rev = ? WHERE id = ?').run(st.sent, st.msgUntil, st.rev, id);
  }
  /**
    * Error when sending a wish: 404 dissolves the link, 409 fetches the guest's state (sending happens next time), everything else carries on.
   * @param {Record<string, any>} w
   * @param {{ sent: string|null, msgUntil: number, rev: number }} st
   * @param {unknown} err
   * @returns {Promise<boolean>} false (not everything was sent)
   */
  async function errorAtSend(w, st, err) {
    const status = /** @type {any} */ (err)?.status;
    if (status === 404) {
      log(`Gast-Zugang: Er kennt Wunsch ${w.gateway_ref} nicht mehr. Die Verbindung des Wunschs wird gelöst`);
      refReserve(db, Number(w.id), String(w.gateway_ref));
      db.prepare('UPDATE wishes SET gateway_ref = NULL WHERE id = ?').run(w.id);
      return false;
    }
    save(w.id, st);
    if (status !== 409) throw err;
    await retrieve(String(w.gateway_ref));
    return false;
  }
  /**
   * One message of the workshop, in the fullest form the gateway accepts.
   * @param {string} ref
   * @param {number} rev last known revision
   * @param {Record<string, any>} n row of wish_messages
   * @returns {Promise<number>} new revision
   */
  async function sendMessage(ref, rev, n) {
    const old = (client().protocol?.() ?? PROTOCOL_LATEST) < PROTOCOL_LATEST; // such a gateway would refuse the place fields every time
    const forms = messageForms(n, old ? {} : placeFields(db, client().clockOffset?.() ?? 0, n));
    let fresh = rev;
    for (const [i, message] of forms.entries()) {
      fresh = await send(ref, rev, { message }, `Nachricht ${n.id}`, i < forms.length - 1);
      if (!rejected.has(ref)) break;
    }
    return fresh;
  }
  /**
    * Send the state and new workshop messages of a wish (only what is new).
   * @param {Record<string, any>} w
   * @returns {Promise<boolean>} true if everything was sent
   */
  async function sendWish(w) {
    const wanted = shouldSend(w), target = sentText(wanted), ref = String(w.gateway_ref);
    const messages = db.prepare("SELECT * FROM wish_messages WHERE wish_id = ? AND sender = 'workshop' AND id > ? ORDER BY id").all(w.id, w.gateway_msg_until);
    const st = { sent: w.gateway_sent, msgUntil: Number(w.gateway_msg_until), rev: Number(w.gateway_rev) };
    if (st.sent === target && !messages.length && !photoOpen(w)) return false;
    await photoSend(w);
    try {
      if (st.sent !== target) { st.rev = await send(ref, st.rev, JSON.parse(JSON.stringify(wanted)), 'Stand'); st.sent = target; }
      for (const n of messages) {
        st.rev = await sendMessage(ref, st.rev, n);
        st.msgUntil = Number(n.id);
      }
    } catch (err) { return errorAtSend(w, st, err); } // 404 and 409 are expected, everything else is rethrown by errorAtSend
    save(w.id, st);
    return true;
  }
  /**
    * Send the photo of the finished print; an error here (network, 5xx) does not hold up state and messages, it is logged and the photo comes again at the next tick.
   * @param {Record<string, any>} w
   * @returns {Promise<void>}
   */
  async function photoSend(w) {
    if (!photo || !pickupAn()) return;
    try { await photo.dispatch(w); } catch (err) {
      log(`Gast-Zugang: Foto zu Wunsch ${w.gateway_ref} nicht gesendet (${/** @type {Error} */ (err).message}). Nächster Versuch beim nächsten Takt`);
    }
  }
  /**
    * Send all wishes linked to the gateway, as far as something has changed. An error does not hold up the others; the first is passed on afterwards.
   * @returns {Promise<number>} number of wishes sent
   */
  async function sendWishes() {
    let n = 0;
    const error = /** @type {unknown[]} */ ([]);
    /** Send one wish; an error is remembered and passed on after the others. @param {Record<string, any>} w @returns {Promise<boolean>} */
    async function attempts(w) {
      let sent = false;
      try { sent = await sendWish(w); } catch (err) { error.push(err); }
      return sent;
    }
    // a72: wishes of a deleted guest (accepted, "deleted guest") no longer go to the gateway; the account with its wishes is already gone there
    for (const w of db.prepare('SELECT * FROM wishes WHERE gateway_ref IS NOT NULL AND user_name IS NOT ? ORDER BY id').all(DELETED_NAME)) {
      if (await attempts(w)) n += 1;
    }
    if (error.length) throw error[0];
    return n;
  }
  return { dispatch: sendWishes, shouldSend, rejected: () => [...rejected.keys()] };
}
