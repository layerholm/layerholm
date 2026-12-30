// Gateway M8, pickup in the app (function "guest_gateway_pickup"): 'abholbereit' (ready for pickup) with hint, pickup appointment and the photo of the finished print.
// The app is authoritative: it sends hint, appointment and the state "ready for pickup" to the gateway (lib/gateway/gateway-wish-send.js) and accepts the appointment
// the guest proposes or confirms there (lib/gateway/gateway-wish-import.js). The photo goes out as its own request ('sendPhoto'), without metadata and with a checksum.
// Entry: PICKUP_COLUMNS, pickupExpected, stateWithPickup, pickupFromGateway, pickupAdopt, pickupInput, pickupTakeBack, createPhotoStorage.
import { writeWhole } from '../core/write-failure.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { foreignText } from './gateway-client.js';
import { nowIso } from '../core/input-values.js';
import { sentRead } from './gateway-sent.js';
import { FINISHED_PHOTO_RE as PHOTO_NAME, finishedPhotoName, finishedPhotoRemove } from '../guests/wish-photo.js';
import { cutText } from '../../shared/cut-text.js';

/** Columns on wishes (name, type); finished_photo = file name, finished_photo_sent = checksum of the last sent image. */
export const PICKUP_COLUMNS = [['ready_for_pickup', 'INTEGER NOT NULL DEFAULT 0'], ['pickup_hint', 'TEXT'], ['appointment_day', 'TEXT'], ['appointment_time', 'TEXT'],
  ['appointment_by', 'TEXT'], ['appointment_state', 'TEXT'], ['finished_photo', 'TEXT'], ['finished_photo_sent', 'TEXT']];
export const HINT_MAX = 200;
/**
 * Pieces of a finished wish are printed again: the workshop says anew when it can be picked up. Without the columns there is nothing to take back.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish its row
 * @returns {void}
 */
export function pickupTakeBack(db, wish) {
  if (Number(wish.ready_for_pickup)) db.prepare('UPDATE wishes SET ready_for_pickup = 0 WHERE id = ?').run(wish.id);
}
const TAG_FORM = /^\d{4}-\d{2}-\d{2}$/;
const TAG_LENGTH = 'JJJJ-MM-TT'.length;
const TIME_FORM = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const APPOINTMENT_FROM = ['guest', 'workshop'];
const APPOINTMENT_STATE = ['proposed', 'confirmed'];
/** Real date YYYY-MM-DD (not 31 February): like the gateway. @param {unknown} t @returns {boolean} */
export const realTag = (t) => {
  const d = typeof t === 'string' && TAG_FORM.test(t) ? new Date(`${t}T00:00:00Z`) : null;
  return d !== null && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, TAG_LENGTH) === t;
};
const PHOTO_MIME = { jpg: 'image/jpeg', png: 'image/png' };

/**
 * Fields of a wish's pickup for /sync/state (null deletes in the gateway).
 * @param {Record<string, any>} w row from wishes
 * @returns {{ pickup_hint: string|null, appointment_day: string|null, appointment_time: string|null, appointment_by: string|null, appointment_state: string|null }}
 */
export function pickupExpected(w) {
  const withValue = Boolean(realTag(w.appointment_day) && w.appointment_by && w.appointment_state);
  return { pickup_hint: w.pickup_hint || null, appointment_day: withValue ? w.appointment_day : null, appointment_time: withValue ? w.appointment_time || null : null,
    appointment_by: withValue ? w.appointment_by : null, appointment_state: withValue ? w.appointment_state : null };
}

/**
 * State for the gateway: a printed wish with the tick 'abholbereit' counts there as ready for pickup.
 * @param {Record<string, any>} w
 * @param {string} state state from stateToGateway
 * @returns {string}
 */
export const stateWithPickup = (w, state) => (state === 'finished' && Number(w.ready_for_pickup) === 1 ? 'ready_for_pickup' : state);

/**
 * Text from the gateway: cleaned and shortened; a non-text is an error.
 * @param {unknown} v
 * @returns {string|null}
 */
function hintText(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string') throw new Error('Feld abhol_hinweis ungültig');
  return foreignText(v, HINT_MAX) || null;
}

/**
 * Check the pickup from the reply of GET /sync/wish (foreign data): all or nothing for the appointment.
 * @param {Record<string, any>} w the wish from the gateway
 * @returns {{ notice: string|null, day: string|null, time: string|null, sender: string|null, state: string|null }}
 */
export function pickupFromGateway(w) {
  const day = realTag(w.appointment_day) ? w.appointment_day : null;
  const time = typeof w.appointment_time === 'string' && TIME_FORM.test(w.appointment_time) ? w.appointment_time : null;
  const from = APPOINTMENT_FROM.includes(w.appointment_by) ? w.appointment_by : null;
  const state = APPOINTMENT_STATE.includes(w.appointment_state) ? w.appointment_state : null;
  const ganz = Boolean(day && from && state);
  return { notice: hintText(w.pickup_hint), day: ganz ? day : null, time: ganz ? time : null, sender: ganz ? from : null, state: ganz ? state : null };
}

/**
 * Take over the guest's appointment if it changed (not the hint: that belongs to the workshop).
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} old row from wishes
 * @param {ReturnType<typeof pickupFromGateway>} a
 * @returns {boolean|'conflict'} false: nothing changed; true: taken over; 'conflict': taken over although the owner had changed the appointment before (not yet sent)
 */
export function pickupAdopt(db, old, a) {
  const fresh = [a.day, a.time, a.sender, a.state];
  const before = [old.appointment_day, old.appointment_time, old.appointment_by, old.appointment_state].map((v) => v || null);
  if (fresh.every((v, i) => v === before[i])) return false;
  const conflict = ownChangeOpen(old);
  db.prepare('UPDATE wishes SET appointment_day = ?, appointment_time = ?, appointment_by = ?, appointment_state = ?, seen = 0, updated_at = ? WHERE id = ?')
    .run(a.day, a.time, a.sender, a.state, nowIso(), old.id);
  return conflict ? 'conflict' : true;
}

/**
 * Did the owner change the appointment without it already being in the gateway (comparison with the last sent state)?
 * @param {Record<string, any>} w row from wishes
 * @returns {boolean}
 */
function ownChangeOpen(w) {
  const shouldSend = /** @type {Record<string, any>} */ (pickupExpected(w));
  const sent = sentRead(w.gateway_sent);
  return ['appointment_day', 'appointment_time', 'appointment_by', 'appointment_state'].some((k) => (sent[k] ?? null) !== (shouldSend[k] ?? null));
}

/**
 * Check the admin's pickup input (tick, hint, appointment).
 * @param {any} b request body: { ready_for_pickup?, pickup_hint?, appointment?: { day, time }|null, confirm_appointment?: boolean, appointment_seen? }
 * @param {{ new (status: number, text: string): Error }} HttpError
 * @param {string} today JJJJ-MM-TT
 * @returns {{ ready_for_pickup?: number, pickup_hint?: string|null, appointment?: { day: string, time: string|null }|null, confirm?: boolean,
 *   seen?: { day?: unknown, time?: unknown, state?: unknown }|null }} seen: the appointment the window showed (null: none)
 */
export function pickupInput(b, HttpError, today) {
  const out = /** @type {ReturnType<typeof pickupInput>} */ ({});
  if (b.ready_for_pickup !== undefined) out.ready_for_pickup = b.ready_for_pickup ? 1 : 0;
  if (b.pickup_hint !== undefined) {
    if (b.pickup_hint !== null && typeof b.pickup_hint !== 'string') throw new HttpError(400, 'Hinweis ungültig');
    out.pickup_hint = cutText(foreignText(String(b.pickup_hint ?? '')), HINT_MAX) || null;
  }
  if (b.appointment !== undefined) out.appointment = b.appointment === null ? null : appointmentInput(b.appointment, HttpError, today);
  if (b.confirm_appointment) out.confirm = true;
  if (b.appointment_seen !== undefined) out.seen = b.appointment_seen;
  return out;
}

/**
 * A decision on the appointment counts for what the window showed. Confirming needs day and time of that; proposing and deleting are checked when
 * the window names it (a page loaded before the update does not).
 * @param {Record<string, any>} w row from wishes
 * @param {ReturnType<typeof pickupInput>} e
 * @param {{ new (status: number, text: string): Error }} HttpError
 * @returns {void}
 */
export function appointmentSeenCheck(w, e, HttpError) {
  if (e.appointment === undefined && !e.confirm) return;
  if (e.seen === undefined) {
    if (e.confirm) throw new HttpError(409, 'Diese Seite ist veraltet. Lade sie neu und bestätige den Termin dann.');
    return;
  }
  const shown = e.seen || {};
  const same = (w.appointment_day || null) === (shown.day || null) && (w.appointment_time || null) === (shown.time || null)
    && (shown.state === undefined || (w.appointment_state || null) === (shown.state || null));
  if (same) return;
  const proposed = w.appointment_by === 'guest' && w.appointment_state === 'proposed';
  throw new HttpError(409, proposed ? 'Der Gast hat inzwischen einen anderen Termin vorgeschlagen. Nichts wurde festgelegt. Lies den neuen Vorschlag am Wunsch.'
    : 'Der Termin hat sich inzwischen geändert. Nichts wurde geändert. Lies den neuen Stand am Wunsch.');
}

/**
 * Workshop appointment: day (not before today) and optional time.
 * @param {any} t
 * @param {{ new (status: number, text: string): Error }} HttpError
 * @param {string} today
 * @returns {{ day: string, time: string|null }}
 */
function appointmentInput(t, HttpError, today) {
  const day = t && realTag(t.day) ? t.day : null;
  if (!day || day < today) throw new HttpError(400, 'Termin: Tag ab heute angeben (JJJJ-MM-TT)');
  const time = t.time === undefined || t.time === null || t.time === '' ? null : t.time;
  if (time !== null && !(typeof time === 'string' && TIME_FORM.test(time))) throw new HttpError(400, 'Termin: Uhrzeit als HH:MM');
  return { day, time };
}

/**
 * Storage of the photo of the finished print: file <number>-done.jpg|png in the folder wish-photos (like the guest's photo; deleted with the wish),
 * file name and checksum of the sent image on the wish.
 * @param {{ db: import('../core/types.js').Db, dataDir: string }} deps
 * @returns {{ save: (id: number, foto: { buf: Buffer, ext: string }) => void, removeItem: (id: number) => void, read: (w: Record<string, any>) => Buffer|null,
 *   mime: (w: Record<string, any>) => string|null }}
 */
export function createPhotoStorage({ db, dataDir }) {
  const folder = path.join(dataDir || '.', 'wish-photos');
  /** Path of the file on the wish, only for a clean name. @param {Record<string, any>} w @returns {string|null} */
  const filePath = (w) => (w.finished_photo && PHOTO_NAME.test(w.finished_photo) ? path.join(folder, w.finished_photo) : null);
  /** Delete the files of a wish. @param {number} id */
  const way = (id) => finishedPhotoRemove(folder, id);
  return {
    /** Store the photo (replaces an earlier one) and note it on the wish. @param {number} id @param {{ buf: Buffer, ext: string }} photo @returns {void} */
    save(id, photo) {
      fs.mkdirSync(folder, { recursive: true });
      const fresh = path.join(folder, `.${Number(id)}.new`);
      writeWhole(fresh, photo.buf); // the earlier photo goes only once the new one is written
      way(id);
      fs.renameSync(fresh, path.join(folder, finishedPhotoName(id, photo.ext)));
      db.prepare('UPDATE wishes SET finished_photo = ? WHERE id = ?').run(finishedPhotoName(id, photo.ext), id);
    },
    /** Delete the photo and remove it from the wish. @param {number} id @returns {void} */
    removeItem(id) { way(id); db.prepare('UPDATE wishes SET finished_photo = NULL WHERE id = ?').run(id); },
    /** Bytes of the photo on the wish (null without photo). @param {Record<string, any>} w @returns {Buffer|null} */
    read(w) { const p = filePath(w); return p && fs.existsSync(p) ? fs.readFileSync(p) : null; },
    /** Content type of the photo of the wish. @param {Record<string, any>} w @returns {string|null} */
    mime(w) { return w.finished_photo && PHOTO_NAME.test(w.finished_photo) ? PHOTO_MIME[/** @type {'jpg'|'png'} */ (w.finished_photo.split('.')[1])] : null; },
  };
}

/**
 * Checksum of an image (SHA-256, hex).
 * @param {Buffer} buf
 * @returns {string}
 */
export const photoChecksum = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
