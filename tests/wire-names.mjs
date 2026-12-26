// Names of the guest interfaces for tests in camelCase spelling: the tests around resetting write and read camelCase keys,
// this file translates them into the snake_case keys that the app and the gateway speak (protocol 11) and back. Only names that differ are listed.
// The old German names live in layerholm/shared/legacy/wire9.tsv and layerholm/legacy/aliases-p*.tsv, not here.

/** Test name -> key of the interface (only the names that differ; `key` is read by the tests directly) */
export const WIRE = {
  key: 'key', accountEnds: 'account_expires_at', validUntil: 'valid_until', signedIn: 'signed_in', secondFactorRequired: 'second_factor_required',
  secondFactorOutside: 'second_factor_outside',
  stopAll: 'stopServers', method: 'httpMethod', requestBody: 'payload', commandId: 'command_id', images: 'guest_images', wishState: 'state' };

// `state` means the state of a guest line as well as of a wish: answers keep `state` and get `wishState` as a copy
const COPY = { state: 'wishState' };
const BACK = Object.fromEntries(Object.entries(WIRE).filter(([test]) => test !== 'wishState').map(([test, wire]) => [wire, test]));

/**
 * Rename the keys of an object (deep, functions are kept).
 * @param {any} value
 * @param {Record<string, string>} map old key -> new key
 * @param {Record<string, string>} [copy] key -> second name that gets the same value
 * @returns {any}
 */
function rename(value, map, copy = {}) {
  if (Array.isArray(value)) return value.map((v) => rename(v, map, copy));
  if (!value || typeof value !== 'object' || Buffer.isBuffer(value)) return value;
  const pairs = Object.entries(value).flatMap(([k, v]) => {
    const inner = rename(v, map, copy);
    return copy[k] ? [[map[k] ?? k, inner], [copy[k], inner]] : [[map[k] ?? k, inner]];
  });
  return Object.fromEntries(pairs);
}

/** English keys -> German (for requests). @param {any} value @returns {any} */
export const toWire = (value) => rename(value, WIRE);

/** German keys -> English (for answers). @param {any} value @returns {any} */
export const fromWire = (value) => rename(value, BACK, COPY);

/**
 * Request function of the app with English keys in request and answer.
 * @param {Function} raw Request function of the app (client from helpers.mjs)
 * @returns {Function}
 */
export function wrapCall(raw) {
  return async (method, path, body, who) => {
    const r = await raw(method, path, body === undefined ? undefined : toWire(body), who);
    return { ...r, body: fromWire(r.body) };
  };
}

/**
 * Request function of the app for paths on which it speaks English: request unchanged, answer with English keys.
 * @param {Function} raw Request function of the app
 * @returns {Function}
 */
export function plainCall(raw) {
  return async (method, path, body, who) => {
    const r = await raw(method, path, body, who);
    return { ...r, body: fromWire(r.body) };
  };
}

/**
 * Request function of the guest port with English keys in request and answer.
 * @param {Function} raw Request function (guestRequest from gateway-helpers.mjs)
 * @returns {Function}
 */
export function wrapGuest(raw) {
  return async (method, path, body, cookie) => fromWire(await raw(method, path, body === undefined ? undefined : toWire(body), cookie));
}
