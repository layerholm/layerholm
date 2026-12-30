// Enter a print wish for a guest of the guest gateway (switch guest_gateway_wish_for). Belongs to lib/gateway/gateway-guests.js.
// In the 'Druckwunsch' dialog the admin picks an active guest. The app does not create the wish itself: it sends it to the gateway with the wish_for_guest command,
// which creates it as a wish of the guest account (with the mark "entered by the workshop") and returns its number. Then the app fetches the wish via the
// normal route (lib/gateway/gateway-wishes.js: event wish_new, reconciliation): one row per wish, found via the gateway number, never a duplicate.
// A photo first goes to the gateway as a "loose" image of the guest (PUT /sync/wish-image) and the command attaches it to the wish in the same transaction.
// An older gateway knows neither command nor path: the app reports that clearly and creates nothing, not even for the admin.
// Entry: createWishForGuest({ db, HttpError, log, featOn, list, emergency, needGateway, fetchWish }) → { guests, create, matches, run }.
import crypto from 'node:crypto';
import { wishFields, wishPhoto } from '../guests/wish-guest.js';
import { appointmentRead } from '../guests/wish-appointment.js';
import { zonedNow } from '../util/local-time.js';
import { colorsVersion } from './gateway-wish-send.js';
import { purposeOut } from '../inventory/material-help.js';

const OLD_GATEWAY = 'Der Gast-Zugang ist zu alt für diese Funktion, bitte aktualisieren.';
const OFF_TEXT = 'Druckwünsche für Gäste sind unter Einstellungen › Funktionen ausgeschaltet';
const REQUEST_ID_FORM = /^[0-9a-f]{8,32}$/;
const REQUEST_ID_BYTES = 8;
const HTTP_NOT_FOUND = 404; // for comparisons; the switch check spells out 404 (tests/unit/access-rights.test.mjs reads it that way)
const HTTP_TOO_MANY = 429;
const HTTP = { ok: 200, created: 201, bad: 400, conflict: 409, tooLarge: 413, badGateway: 502, unavailable: 503 };

/** State of a guest in the page list (the key there is German). @param {Record<string, any>} g @returns {string} */
const stateOf = (g) => String(g.state);
/** Result of a command from the gateway response. @param {any} answer @returns {Record<string, any>|undefined} */
const resultOf = (answer) => answer?.['result'];

/**
  * Why the gateway rejects a wish, as a sentence for the admin (without the connection prefix).
 * @param {unknown} e
 * @returns {string}
 */
function reasonOf(e) {
  return String(e instanceof Error ? e.message : e).replace(/^Gast-Zugang antwortet mit \d+:?\s*/, '');
}

/**
  * Is it the response of an older gateway? It does not know the command ("Unbekannter Befehl") or the path for the photo (404 "nicht gefunden", the new gateway
  * never answers 404 on this path).
 * @param {unknown} e
 * @returns {boolean}
 */
function isOldGateway(e) {
  const text = e instanceof Error ? e.message : '';
  return /Unbekannter Befehl/.test(text) || (/** @type {any} */ (e)?.status === HTTP_NOT_FOUND && /nicht gefunden/i.test(text));
}

/**
  * Reason why a guest in this state gets no wish (text for the admin), or null if allowed.
  * @param {string} state state of the guest in the list (invited, active, blocked, expired, deletion_pending)
 * @returns {string|null}
 */
function refusal(state) {
  const reasons = {
    invited: 'Dieser Gast hat noch kein Konto. Er braucht erst seinen Einladungslink',
    blocked: 'Dieser Gast ist gesperrt. Gib ihn erst frei',
    expired: 'Das Konto dieses Gasts ist abgelaufen. Verlängere es erst',
    deletion_pending: 'Die Löschung dieses Gasts steht aus' };
  return state === 'active' ? null : (/** @type {Record<string, string>} */ (reasons))[String(state)] || 'Dieser Gast kann gerade keinen Wunsch bekommen';
}

/**
  * Wish for a guest.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, log: (m: string) => void, featOn: (k: string) => boolean,
 *   list: () => Record<string, any>[],
 *   emergency: { assertOpen: () => void }, needGateway: () => any,
 *   fetchWish?: (ref: string, extId: number) => Promise<void> }} deps needGateway throws if the gateway is unreachable; fetchWish fetches the wish from the gateway
 * @returns {{ guests: () => Array<{ id: number, name: string }>, create: (id: number, body: Record<string, any>, who: string) => Promise<Record<string, any>>,
 *   matches: (what: string, a: string|undefined, sub: string|undefined, m: string) => boolean,
 *   run: (m: string, id: number, req: any, readBody: Function, who: string) => Promise<[number, Record<string, any>]> }}
 */
export function createWishForGuest({ db, HttpError, log, featOn, list, emergency, needGateway, fetchWish }) {
  /** Switch and print wishes on? */
  const gate = () => {
    if (!featOn('guest_gateway')) throw new HttpError(404, 'Der Gast-Zugang ist unter Einstellungen › Funktionen ausgeschaltet');
    if (!featOn('guest_gateway_wish_for')) throw new HttpError(404, OFF_TEXT);
    if (!featOn('wishes')) throw new HttpError(404, 'Druckwünsche sind unter Einstellungen › Funktionen ausgeschaltet');
  };
  /** The guest with this number, if they may get a wish. */
  const checked = (/** @type {number} */ id) => {
    const g = list().find((row) => Number(row.user_id) === id);
    if (!g) throw new HttpError(HTTP_NOT_FOUND, 'Gast nicht gefunden');
    const no = refusal(stateOf(g));
    if (no) throw new HttpError(HTTP.conflict, no);
    return g;
  };
  /** Translate a gateway error into an error for the admin (nothing was created). */
  const fail = (/** @type {unknown} */ e) => {
    if (e instanceof HttpError) return e;
    if (isOldGateway(e)) return new HttpError(HTTP.conflict, OLD_GATEWAY);
    const status = Number(/** @type {any} */ (e)?.status);
    if (status === HTTP_TOO_MANY) {
      return new HttpError(HTTP_TOO_MANY, 'Für diesen Gast gibt es schon viele Wünsche: Der Gast-Zugang erlaubt 10 neue in 24 Stunden und 30 offene. ' +
        'Versuche es später noch einmal');
    }
    if ([HTTP.bad, HTTP.conflict, HTTP.tooLarge, HTTP.unavailable].includes(status)) return new HttpError(status, reasonOf(e));
    return new HttpError(HTTP.badGateway, `Der Gast-Zugang hat den Wunsch nicht angenommen: ${reasonOf(e)}`);
  };
  /** Validate the dialog input (same rules as for the admin's wish) and convert it to the gateway form. */
  const fieldsOf = (/** @type {Record<string, any>} */ body) => {
    const f = wishFields(body, null, HttpError);
    const more = featOn('wish_multicolor') ? f.more_colors : null;
    const until = featOn('wish_dates') ? appointmentRead(body.wanted_by, zonedNow().ymd, HttpError, 'Wunschtermin') : null;
    return { title: f.title, link: f.link, material: f.material, quantity: f.qty, note: f.note, purpose: purposeOut(f.purpose), wanted_by: until,
      colors: colorsVersion({ color: f.color, color_hex: f.color_hex, more_colors: more }) };
  };
  /** Form ID: the same ID twice gives the same wish in the gateway (retry after a network error). */
  const requestId = (/** @type {unknown} */ v) => {
    if (v === undefined || v === null || v === '') return crypto.randomBytes(REQUEST_ID_BYTES).toString('hex');
    if (typeof v !== 'string' || !REQUEST_ID_FORM.test(v)) throw new HttpError(HTTP.bad, 'Kennung des Formulars ungültig');
    return v;
  };
  /** Number of the wish in the app (null if not yet taken over). */
  const wishIdOf = (/** @type {string} */ ref) => {
    const w = db.prepare('SELECT id FROM wishes WHERE gateway_ref = ?').get(ref);
    return w ? Number(w.id) : null;
  };
  /** Photo as a loose image of the guest to the gateway; returns the image number (null without a photo). */
  const sendImage = async (/** @type {any} */ p, /** @type {number} */ id, /** @type {Record<string, any>} */ body) => {
    const photo = wishPhoto(body, HttpError);
    if (!photo) return null;
    if (!featOn('guest_gateway_photos')) {
      throw new HttpError(HTTP.conflict, 'Fotos für Gäste sind ausgeschaltet (Einstellungen › Funktionen › Gast-Zugang: Fotos der Gäste). '
        + 'Lass das Foto weg oder schalte die Funktion ein');
    }
    const { client } = p['connection'];
    const r = await client.wishImage(id, photo.buf);
    if (!r || !r.image || typeof r.image.id !== 'string') throw new Error('Antwort des Gast-Zugangs ungültig (Foto)');
    return String(r.image.id);
  };
  /** Fetch the wish without an error here undoing the entry: it is in the gateway and arrives at the next pickup. */
  const adoptSoft = async (/** @type {string} */ ref, /** @type {number} */ id) => {
    try { if (fetchWish) await fetchWish(ref, id); } catch (e) { log(`Gast-Zugang: Wunsch ${ref} ist angelegt, die App holt ihn später (${reasonOf(e)})`); }
  };
  /** Is it a route of this function? */
  const matches = (/** @type {string} */ what, /** @type {string|undefined} */ a, /** @type {string|undefined} */ sub, /** @type {string} */ m) =>
    (what === 'wish-guests' && !a && m === 'GET') || (what === 'guests' && sub === 'wish' && m === 'POST');
  return {
    /** Is it a route of this function (GET gateway/wish-guests, POST gateway/guests/<id>/wish)? */
    matches,
    /** Run the route; returns status and response. */
    async run(/** @type {string} */ m, /** @type {number} */ id, /** @type {any} */ req, /** @type {Function} */ readBody, /** @type {string} */ who) {
      return m === 'GET' ? [HTTP.ok, { guests: this.guests() }] : [HTTP.created, await this.create(id, await readBody(req), who)];
    },
    /** Active guests for the selection in the dialog (if the function is off, the route does not exist: 404). */
    guests() {
      gate();
      return list().filter((g) => refusal(stateOf(g)) === null)
        .map((g) => ({ id: Number(g.user_id), name: String(g.name) })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    },
    /** Enter a wish for the guest with this number; creates it in the gateway and takes it over. */
    async create(id, body, who) {
      gate();
      const { 'assertOpen': assertOpen } = emergency;
      assertOpen();
      const p = needGateway();
      const g = checked(id);
      const fields = fieldsOf(body);
      const form = requestId(body.request_id);
      let ref = '';
      try {
        const imageId = await sendImage(p, id, body);
        const { 'commands': commands } = p['connection'];
        const r = await commands.wishForGuest({ extId: id, requestId: form, createdBy: who, imageIds: imageId ? [imageId] : [], ...fields });
        ref = String(resultOf(r)?.ref ?? '');
      } catch (e) { throw fail(e); }
      if (!/^[a-z2-7]{12}$/.test(ref)) throw new HttpError(HTTP.badGateway, 'Antwort des Gast-Zugangs ungültig (Nummer des Wunschs)');
      log(`Gast-Zugang: Wunsch ${ref} für Gast ${id} eingetragen${who ? ` durch ${who}` : ''}`);
      await adoptSoft(ref, id);
      // the app keeps the mark, so that a rebuild of the gateway can put it back (the import sets it too, when the gateway tells it)
      db.prepare('UPDATE wishes SET entered_by_workshop = 1 WHERE gateway_ref = ?').run(ref);
      return { ref, wish_id: wishIdOf(ref), guest: { id, name: String(g.name) } };
    },
  };
}
