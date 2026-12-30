// Gateway M8, workshop routes for pickup under /api/gateway/wish/<number>/… (admin only, humans only; function "guest_gateway_pickup"):
//   PUT    …/pickup    { ready_for_pickup?, pickup_hint?, appointment?: { day, time }|null, confirm_appointment? }  tick, hint, propose/delete/confirm appointment
//   PUT    …/photo     { photo: "data:image/jpeg;base64,…" }                                          photo of the finished print (stored without metadata)
//   DELETE …/photo                                                                                    remove photo
//   GET    …/photo                                                                                    the photo as it goes to the gateway (preview)
// The change goes to the gateway on the next interval (20 seconds at most). Entry: createGatewayPickup(deps) → { handle }.
import { photoOutDataUrl } from '../guests/wish-photo.js';
import { pickupInput, createPhotoStorage, appointmentSeenCheck } from './gateway-pickup.js';
import { REJECTED } from './gateway-photo-send.js';
import { nowIso } from '../core/input-values.js';
import { messageSave, FROM_WORKSHOP } from '../guests/wish-history.js';

/**
 * What the guest reads when the workshop deletes a confirmed appointment. The guest page finds the sentence by its beginning
 * (gateway/public/guest-pickup.js GUEST_CANCELLED_START; tests/unit/pickup-cancel compares both).
 * @param {string} day YYYY-MM-DD
 * @param {string|null} time HH:MM
 * @returns {string}
 */
export const cancelledText = (day, time) => `Die Werkstatt hat den Termin vom ${day.split('-').reverse().join('.')}${time ? `, ${time} Uhr,` : ''} abgesagt.`;

/**
 * Pickup in the app.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: Function, readBody: Function, featOn: (k: string) => boolean,
 *   today: () => string, dataDir: string, connected?: () => boolean, refresh?: (ref: string) => Promise<void> }} deps connected: does the gateway answer at the moment;
 *   refresh: fetch the guest's newest state of one wish
 * @returns {{ handle: (req: any, res: any, parts: string[]) => Promise<boolean> }}
 */
export function createGatewayPickup({ db, HttpError, send, readBody, featOn, today, dataDir, connected = () => true, refresh = async () => {} }) {
  const storage = createPhotoStorage({ db, dataDir });
  /** Fetch the wish from the gateway. @param {number} id @returns {Record<string, any>} */
  function wish(id) {
    const w = db.prepare('SELECT * FROM wishes WHERE id = ?').get(id);
    if (!w) throw new HttpError(404, 'Wunsch nicht gefunden');
    if (!w.gateway_ref) throw new HttpError(400, 'Dieser Wunsch stammt nicht aus dem Gast-Zugang');
    return w;
  }
  /** View for the interface. @param {number} id @returns {object} */
  function view(id) {
    const w = wish(id);
    return { gateway_connected: connected(), ready_for_pickup: Number(w.ready_for_pickup) === 1, pickup_hint: w.pickup_hint, photo: Boolean(w.finished_photo),
      photo_rejected: String(w.finished_photo_sent || '').startsWith(REJECTED),
      appointment: w.appointment_day ? { day: w.appointment_day, time: w.appointment_time, by: w.appointment_by, state: w.appointment_state } : null };
  }
  /**
   * Appointment after the workshop's input: new proposal, delete, or confirm the guest's proposal.
   * @param {Record<string, any>} w
   * @param {ReturnType<typeof pickupInput>} e
   * @returns {Record<string, string|null>} changed columns
   */
  function appointmentChange(w, e) {
    if (e.appointment) return { appointment_day: e.appointment.day, appointment_time: e.appointment.time, appointment_by: 'workshop', appointment_state: 'proposed' };
    if (e.appointment === null) return { appointment_day: null, appointment_time: null, appointment_by: null, appointment_state: null };
    if (!e.confirm) return {};
    if (w.appointment_by !== 'guest' || w.appointment_state !== 'proposed') throw new HttpError(409, 'Es liegt kein Vorschlag des Gasts vor');
    return { appointment_state: 'confirmed' };
  }
  /** Change pickup. @param {number} id @param {any} body @returns {Promise<object>} */
  async function change(id, body) {
    const e = pickupInput(body && typeof body === 'object' ? body : {}, HttpError, today());
    // the guest may have changed the appointment since the last exchange: fetch before the decision
    if (e.appointment !== undefined || e.confirm) await refresh(String(wish(id).gateway_ref));
    const w = wish(id);
    const will = e.ready_for_pickup === 1 || e.appointment || e.confirm;
    if (will && w.status !== 'printed' && w.status !== 'collected') throw new HttpError(409, 'Erst nach „gedruckt“ geht abholbereit oder ein Termin');
    appointmentSeenCheck(w, e, HttpError);
    const columns = { ...(e.ready_for_pickup === undefined ? {} : { ready_for_pickup: e.ready_for_pickup }), ...(e.pickup_hint === undefined ? {} : { pickup_hint: e.pickup_hint }),
      ...appointmentChange(w, e) };
    const names = Object.keys(columns);
    if (names.length) db.prepare(`UPDATE wishes SET ${names.map((n) => `${n} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...Object.values(columns), nowIso(), id);
    // the message goes to the guest with the next exchange, stays in the history and survives a rebuild of the gateway
    if (e.appointment === null && w.appointment_state === 'confirmed') {
      messageSave(db, id, FROM_WORKSHOP, cancelledText(w.appointment_day, w.appointment_time), nowIso(), 'change');
    }
    return view(id);
  }
  /** Save photo. @param {number} id @param {any} body @returns {object} */
  function photoSet(id, body) {
    wish(id);
    let photo;
    try { photo = photoOutDataUrl(body && body.photo); } catch (err) { throw new HttpError(400, err instanceof Error ? err.message : 'Foto ungültig'); }
    if (!photo) throw new HttpError(400, 'Kein Foto angegeben');
    storage.save(id, photo);
    return view(id);
  }
  /** Send photo (preview). @param {any} res @param {number} id */
  function photoShow(res, id) {
    const w = wish(id);
    const buf = storage.read(w);
    if (!buf) throw new HttpError(404, 'Kein Foto');
    res.writeHead(200, { 'Content-Type': storage.mime(w), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(buf);
  }
  /** One request; false if the route does not belong here. */
  async function handle(/** @type {any} */ req, /** @type {any} */ res, /** @type {string[]} */ parts) {
    const [, what, a, sub] = parts, id = Number(a), m = req.method;
    if (what !== 'wish' || !Number.isInteger(id) || id < 1 || !['pickup', 'photo'].includes(sub)) return false;
    if (!featOn('guest_gateway_pickup')) throw new HttpError(404, 'Die Abholung beim Gast-Zugang ist unter Einstellungen › Funktionen ausgeschaltet');
    if (sub === 'pickup' && m === 'GET') send(res, 200, view(id));
    else if (sub === 'pickup' && m === 'PUT') send(res, 200, await change(id, await readBody(req)));
    else if (sub === 'photo' && m === 'GET') photoShow(res, id);
    else if (sub === 'photo' && m === 'PUT') send(res, 200, photoSet(id, await readBody(req)));
    else if (sub === 'photo' && m === 'DELETE') { wish(id); storage.removeItem(id); send(res, 200, view(id)); }
    else return false;
    return true;
  }
  return { handle };
}
