// Guest routes for wishes (M3): /api/wishes, /api/wishes/options, /api/wishes/advise, /api/wishes/<ref> and the actions withdraw, message, read.
// Entry: wishRoute(c, account, services, path, method) → true if the path belongs here and was answered. Called by guest-api.js after the session is checked.
// Writes go through readJson (JSON only, only from the own page). Guests see only their own wishes; foreign numbers are 404.
import { sendPhoto } from './photo-api.js';
import { readJson, sendJson } from './http-helpers.js';
import { guestBody } from './guest-names.js';

const PATH = /^\/api\/wishes(?:\/([a-z0-9]{1,40})(?:\/([a-z]{1,20}))?)?$/;
/** Fixed names under /api/wishes/ that are not a wish number. */
const FIXED = new Set(['options', 'advise']);

/**
 * Actions in table form: "METHOD name" → function (services, account, number, body). name: options, advise, list, wish, withdraw, message, read,
 * appointment, accept (and photo as an image, see photo-api.js).
 * Whoever writes gets the JSON body read (and checked) beforehand – see wishRoute.
 */
const ACTIONS = {
  'GET options': (/** @type {any} */ d) => d.wishes.options(),
  'POST advise': (/** @type {any} */ d, /** @type {any} */ _k, /** @type {any} */ _r, /** @type {any} */ b) => d.wishes.advise(b.answers),
  'GET list': (/** @type {any} */ d, /** @type {any} */ k) => d.wishes.list(k),
  'POST list': (/** @type {any} */ d, /** @type {any} */ k, /** @type {any} */ _r, /** @type {any} */ b) => d.wishes.createWish(k, b),
  'GET wish': (/** @type {any} */ d, /** @type {any} */ k, /** @type {any} */ r) => d.wishes.fetchOne(k, r),
  'PUT wish': (/** @type {any} */ d, /** @type {any} */ k, /** @type {any} */ r, /** @type {any} */ b) => d.wishes.update(k, r, b),
  'POST withdraw': (/** @type {any} */ d, /** @type {any} */ k, /** @type {any} */ r) => d.wishes.withdraw(k, r),
  'POST message': (/** @type {any} */ d, /** @type {any} */ k, /** @type {any} */ r, /** @type {any} */ b) => d.messages.post(k, r, b),
  'POST appointment': (/** @type {any} */ d, /** @type {any} */ k, /** @type {any} */ r, /** @type {any} */ b) => d.appointment.propose(k, r, b),
  'POST accept': (/** @type {any} */ d, /** @type {any} */ k, /** @type {any} */ r, /** @type {any} */ b) => d.appointment.accept(k, r, b),
  'POST read': (/** @type {any} */ d, /** @type {any} */ k, /** @type {any} */ r) => d.messages.markRead(k, r),
};

/**
 * Split the path into the name of the action and the wish number; null if the path does not fit.
 * @param {string} path
 * @returns {{ name: string, ref: string }|null}
 */
function split(path) {
  const m = PATH.exec(path);
  if (!m) return null;
  const [, first, second] = m;
  if (!first) return { name: 'list', ref: '' };
  if (FIXED.has(first)) return second ? null : { name: first, ref: '' };
  return { name: second || 'wish', ref: first };
}

/**
 * Handle a wish route.
 * @param {any} c context of the guest interface (req, res)
 * @param {any} account signed-in account (from the session)
 * @param {{ wishes: ReturnType<typeof import('./wishes.js').createWishes>, messages: ReturnType<typeof import('./wish-messages.js').createMessages>,
 *   appointment: ReturnType<typeof import('./wish-appointment.js').createAppointment> }} services
 * @param {string} path
 * @param {string} method
 * @returns {Promise<boolean>} false if path or method do not occur here
 * @throws {import('./sync.js').RequestError} 400/403/404/409/415/429
 */
export async function wishRoute(c, account, services, path, method) {
  const z = split(path);
  const key = z ? `${method} ${z.name}` : '';
  if (z && key === 'GET photo') { sendPhoto(c, account, z.ref); return true; }
  if (!z || !Object.hasOwn(ACTIONS, key)) return false;
  const body = method === 'GET' ? {} : guestBody(await readJson(c.req)); // the services read the inner names
  sendJson(c.res, 200, ACTIONS[/** @type {keyof typeof ACTIONS} */ (key)](services, account, z.ref, body));
  return true;
}
