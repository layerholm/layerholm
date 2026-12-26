// Pickup on a wish (M8): workshop hint, time "ready for pickup" and pickup appointment (day, time, who proposed it, state proposed or confirmed).
// The app sets everything via POST /sync/state (pickupInput, pickupNew); the guest proposes an appointment or agrees (wish-appointment.js).
// Rules: An appointment exists only while the print is finished or ready for pickup. A confirmed appointment is changed only by the workshop. The guest sees the day, never a
// time of day of the "ready for pickup" moment. Entry point: PICKUP_FIELDS, pickupInput, pickupNew, pickupSame, appointmentFields, pickupVisibility.
import { RequestError } from './sync.js';
import { textField } from './wish-input.js';
import { tagFrom } from './wish-states.js';
import { DAY_SEC } from './time.js';

/** Fields of the pickup in /sync/state (not given = unchanged, null = delete). */
export const PICKUP_FIELDS = ['pickup_hint', 'appointment_day', 'appointment_time', 'appointment_by', 'appointment_state'];
/** Column of each pickup field in the table wishes */
const PICKUP_COLUMNS = /** @type {Record<string, string>} */ ({ pickup_hint: 'pickup_note', appointment_day: 'appointment_day', appointment_time: 'appointment_time',
  appointment_by: 'appointment_by', appointment_state: 'appointment_state' });
const TAG_FORM = /^\d{4}-\d{2}-\d{2}$/;
const TIME_FORM = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const HINT_MAX = 200;
/** How far ahead a guest may propose a pickup appointment (days). */
export const SUGGESTION_DAYS_MAX = 60;
/** This many appointment proposals per account and 24 hours. */
export const SUGGESTIONS_PER_DAY = 10;
export const APPOINTMENT_STATES = ['finished', 'ready_for_pickup'];

/**
 * Check a real date YYYY-MM-DD.
 * @param {unknown} v
 * @returns {string}
 * @throws {RequestError} 400
 */
function realTag(v) {
  const t = typeof v === 'string' && TAG_FORM.test(v) ? new Date(`${v}T00:00:00Z`) : null;
  if (!t || Number.isNaN(t.getTime()) || t.toISOString().slice(0, /** @type {string} */ (v).length) !== v) throw new RequestError(400, 'Gib ein gültiges Datum an.');
  return /** @type {string} */ (v);
}

/**
 * Read a time HH:MM (empty = none).
 * @param {unknown} v
 * @returns {string|null}
 * @throws {RequestError} 400
 */
function timeField(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !TIME_FORM.test(v)) throw new RequestError(400, 'Gib eine Uhrzeit wie 16:30 an.');
  return v;
}

/**
 * Day YYYY-MM-DD as DD.MM.YYYY (how the guest sees it, l11-a15).
 * @param {string} tag
 * @returns {string}
 */
function deDate(tag) {
  return tag.split('-').reverse().join('.');
}

/**
 * Appointment from the guest's day and time: a real day, not before today, at most 60 days ahead.
 * @param {unknown} tag
 * @param {unknown} time
 * @param {number} now Seconds
 * @returns {{ day: string, time: string|null }}
 * @throws {RequestError} 400
 */
export function appointmentFields(tag, time, now) {
  const t = realTag(tag);
  if (t < tagFrom(now) || t > tagFrom(now + SUGGESTION_DAYS_MAX * DAY_SEC)) {
    const until = tagFrom(now + SUGGESTION_DAYS_MAX * DAY_SEC);
    throw new RequestError(400, `Der Termin muss zwischen dem ${deDate(tagFrom(now))} und dem ${deDate(until)} liegen (Tag.Monat.Jahr).`);
  }
  return { day: t, time: timeField(time) };
}

/**
 * Check the pickup fields from a request of the app; only given fields appear in the result.
 * @param {Record<string, unknown>} o
 * @returns {Record<string, string|null>}
 * @throws {RequestError} 400
 */
export function pickupInput(o) {
  /** @type {Record<string, string|null>} */
  const e = {};
  if (o.pickup_hint !== undefined) e.pickup_hint = textField(o.pickup_hint, 'Hinweis', HINT_MAX);
  if (o.appointment_day !== undefined) e.appointment_day = o.appointment_day === null ? null : realTag(o.appointment_day);
  if (o.appointment_time !== undefined) e.appointment_time = timeField(o.appointment_time);
  const by = o.appointment_by;
  if (by !== undefined && by !== null && by !== 'guest' && by !== 'workshop') throw new RequestError(400, 'Feld termin_von ungültig.');
  if (o.appointment_state !== undefined && o.appointment_state !== null && !['proposed', 'confirmed'].includes(/** @type {string} */ (o.appointment_state))) {
    throw new RequestError(400, 'Feld termin_stand ungültig.');
  }
  if (o.appointment_by !== undefined) e.appointment_by = /** @type {string|null} */ (o.appointment_by);
  if (o.appointment_state !== undefined) e.appointment_state = /** @type {string|null} */ (o.appointment_state);
  return e;
}

/**
 * Values of the pickup after the change: database row, on top the app's data; an appointment is either complete or absent.
 * @param {Record<string, any>} w Row from wishes
 * @param {Record<string, string|null>} e Input from the app
 * @returns {Record<string, string|null>}
 * @throws {RequestError} 400
 */
export function pickupNew(w, e) {
  const fresh = Object.fromEntries(PICKUP_FIELDS.map((f) => [f, f in e ? e[f] : (w[PICKUP_COLUMNS[f]] ?? null)]));
  const all = [fresh.appointment_day, fresh.appointment_by, fresh.appointment_state];
  if (all.some((v) => v === null) && (all.some((v) => v !== null) || fresh.appointment_time !== null)) {
    throw new RequestError(400, 'Ein Termin braucht Tag, termin_von und termin_stand zusammen.');
  }
  return fresh;
}

/**
 * Is nothing different from the row?
 * @param {Record<string, any>} w
 * @param {Record<string, string|null>} fresh
 * @returns {boolean}
 */
export function pickupSame(w, fresh) {
  return PICKUP_FIELDS.every((f) => (w[PICKUP_COLUMNS[f]] ?? null) === fresh[f]);
}

/**
 * What the guest sees of the pickup: hint, day of "ready for pickup", appointment with word and whether they may propose one, whether a photo is there.
 * @param {Record<string, any>} z Row with the pickup fields
 * @param {boolean} [enabled] feature “pickup” of the app on; off: nothing of it visible, no appointment possible
 * @returns {Record<string, any>}
 */
export function pickupVisibility(z, enabled = true) {
  if (!enabled) return { pickup_note: null, ready_day: null, appointment: null, appointment_possible: false, photo: false, photo_v: null };
  // once picked up, the appointment is history and would read like one still to come
  const present = z.appointment_day !== null && z.appointment_day !== undefined && z.state !== 'collected';
  const fixed = z.appointment_state === 'confirmed';
  return { pickup_note: z.pickup_note ?? null, ready_day: z.ready_at ? tagFrom(Number(z.ready_at)) : null,
    appointment: present ? { day: z.appointment_day, time: z.appointment_time ?? null, sender: z.appointment_by, state: z.appointment_state,
      text: fixed ? 'Termin steht fest' : z.appointment_by === 'workshop' ? 'Die Werkstatt schlägt diesen Termin vor' : 'Dein Vorschlag, die Werkstatt antwortet noch' } : null,
    appointment_possible: APPOINTMENT_STATES.includes(z.state) && !fixed, photo: Boolean(z.has_photo), photo_v: z.has_photo ? String(z.has_photo) : null };
}
