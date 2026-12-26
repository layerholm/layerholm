// Pickup appointment of the guest (M8, routes appointment and accept): the guest proposes a day (and optionally a time) or accepts a proposal of the workshop.
// Both raise rev and write the event appointment_guest; the app takes over the appointment at the next fetch. Entry: createAppointment({ db, nowSec }).
import { functionOn, inTransaction } from './helpers.js';
import { RequestError } from './sync.js';
import { APPOINTMENT_STATES, SUGGESTIONS_PER_DAY, appointmentFields } from './wish-pickup.js';
import { DAY_SEC } from './time.js';
import { getOwn, wishEvent } from './wish-data.js';

/**
 * Appointment proposal and acceptance by the guest.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number }} ctx
 * @returns {{ propose: (account: any, ref: unknown, body: any) => { ref: string }, accept: (account: any, ref: unknown, body?: any) => { ref: string } }}
 */
export function createAppointment({ db, nowSec }) {
  /** Own wish in the right state, otherwise 409; without the app's "pickup" feature the route does not exist (404). */
  const check = (/** @type {any} */ account, /** @type {unknown} */ ref) => {
    if (!functionOn(db, 'pickup')) throw new RequestError(404, 'Nicht gefunden.');
    const w = getOwn(db, account.kid, ref);
    if (!APPOINTMENT_STATES.includes(w.state)) throw new RequestError(409, 'Einen Abholtermin gibt es erst, wenn dein Druck fertig ist.');
    if (w.appointment_state === 'confirmed') throw new RequestError(409, 'Der Termin steht schon fest. Schreib der Werkstatt, wenn er dir nicht passt.');
    return w;
  };
  /** Set appointment and revision, write the event for the app. */
  const set = (/** @type {any} */ account, /** @type {Record<string, any>} */ w, /** @type {Array<string|null>} */ values, /** @type {number} */ now) => {
    db.prepare('UPDATE wishes SET appointment_day = ?, appointment_time = ?, appointment_by = ?, appointment_state = ?, rev = rev + 1, updated_at = ? '
      + 'WHERE ref = ?').run(...values, now, w.ref);
    wishEvent(db, 'appointment_guest', account.kid, w.ref, { rev: Number(w.rev) + 1 }, now);
    return { ref: String(w.ref) };
  };
  /** No more than 10 proposals per account and 24 hours (the events count too). */
  const throttle = (/** @type {any} */ account, /** @type {number} */ now) => {
    const n = db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'appointment_guest' AND account_id = ? AND created_at > ?").get(account.kid, now - DAY_SEC);
    if (Number(n?.n) >= SUGGESTIONS_PER_DAY) throw new RequestError(429, 'Du hast heute schon sehr oft einen Termin vorgeschlagen. Versuche es morgen wieder.');
  };
  /** The acceptance names the proposal it was given for; a page from before the update names none and has to be loaded anew. */
  const shownCheck = (/** @type {Record<string, any>} */ w, /** @type {any} */ body) => {
    if (!body?.day) throw new RequestError(409, 'Diese Seite ist veraltet. Lade sie neu und sage dann noch einmal zu.');
    if (body.day === w.appointment_day && (body.time || null) === (w.appointment_time || null)) return;
    throw new RequestError(409, 'Die Werkstatt hat inzwischen einen anderen Termin vorgeschlagen. Nichts wurde festgelegt. Prüfe den neuen Vorschlag.');
  };
  return {
    /** The guest proposes a day (and optionally a time); the workshop confirms in the app. */
    propose(account, ref, body) {
      if (!functionOn(db, 'pickup')) throw new RequestError(404, 'Nicht gefunden.');
      const now = nowSec();
      const t = appointmentFields(body?.day, body?.time, now);
      return inTransaction(db, () => {
        throttle(account, now);
        return set(account, check(account, ref), [t.day, t.time, 'guest', 'proposed'], now);
      });
    },
    /** The guest accepts the proposal of the workshop the page showed: it names day and time, another proposal is not confirmed. */
    accept(account, ref, body) {
      return inTransaction(db, () => {
        const w = check(account, ref);
        if (w.appointment_state !== 'proposed' || w.appointment_by !== 'workshop') throw new RequestError(409, 'Es gibt keinen Vorschlag der Werkstatt, dem du zusagen kannst.');
        shownCheck(w, body);
        return set(account, w, [w.appointment_day, w.appointment_time, 'workshop', 'confirmed'], nowSec());
      });
    },
  };
}
