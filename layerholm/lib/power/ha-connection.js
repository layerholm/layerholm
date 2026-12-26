// Connection to Home Assistant - one place for all modules (power, PV, smoke detector, humidity, sensors).
// A stored address and access key (Settings › Power › Access) take precedence. If Layerholm runs as a
// Home Assistant add-on and nothing is stored, it automatically takes the access via the Supervisor -
// then nobody has to create and type in a key.

/** Address of the Home Assistant API from the view of an add-on (Supervisor proxy) */
export const SUPERVISOR_CORE_URL = 'http://supervisor/core';

/** Hint when an address is stored but no access key */
const HA_TOKEN_MISSING = 'Home Assistant: Adresse eingetragen, aber kein Zugangsschlüssel. Schlüssel unter Strom › Zugänge eintragen '
  + '(im Add-on: Adresse leeren, dann geht es automatisch)';

/**
 * @typedef {object} HaConnection
 * @property {string} url base address without trailing slash (API under `${url}/api/...`)
 * @property {string} token access key (bearer)
 * @property {boolean} auto true = automatically via the add-on, nothing stored
 * @property {string} [hint] hint why no connection is possible (address without key)
 */

/** Address without trailing slashes. @param {unknown} url @returns {string} */
const cleanUrl = (url) => String(url || '').trim().replace(/(?<!\/)\/+$/, '');

/**
 * Determine the connection data to Home Assistant.
 * @param {Record<string, any>} settings settings (ha_url, ha_token)
 * @param {Record<string, string|undefined>} [env] environment (SUPERVISOR_TOKEN in the add-on)
 * @returns {HaConnection} url/token empty if neither stored nor add-on
 */
export function haConnection(settings, env = process.env) {
  const url = cleanUrl(settings && settings.ha_url);
  const token = String((settings && settings.ha_token) || '');
  if (url && token) return { url, token, auto: false };
  // Stored address without key: deliberately do NOT silently take the Supervisor - whoever stores an address means
  // that one; silently going elsewhere would let everything "work" although the stored access never works, and
  // the error would only show up on a move. Exception: the stored address IS the Supervisor address.
  if (env.SUPERVISOR_TOKEN && (!url || url === SUPERVISOR_CORE_URL)) return { url: SUPERVISOR_CORE_URL, token: String(env.SUPERVISOR_TOKEN), auto: true };
  return url ? { url, token: '', auto: false, hint: HA_TOKEN_MISSING } : { url, token, auto: false };
}

/**
 * Access key for a test with a self-entered address. The Supervisor key applies only to the
 * Supervisor address and NEVER goes to another one - otherwise a test could send it to a foreign server.
 * @param {string} url target address of the test
 * @param {unknown} typedToken key entered in the test (empty = none)
 * @param {Record<string, any>} settings stored settings (ha_token)
 * @param {Record<string, string|undefined>} [env] environment (SUPERVISOR_TOKEN in the add-on)
 * @returns {string} key or ''
 */
export function haTestToken(url, typedToken, settings, env = process.env) {
  if (typedToken) return String(typedToken);
  if (cleanUrl(url) === SUPERVISOR_CORE_URL) return String(env.SUPERVISOR_TOKEN || '');
  return String((settings && settings.ha_token) || '');
}

/** Is a connection to Home Assistant possible (stored or add-on)? @param {Record<string, any>} settings @returns {boolean} */
export const haReady = (settings) => { const connection = haConnection(settings); return !!(connection.url && connection.token); };
