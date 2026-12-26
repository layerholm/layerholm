// Old-name clients for the rollback tests: they speak the German field names of the versions before B3 and B4 to an old server or app. The old German
// names are data here, so this file lives in a legacy folder (tools/german-all.mjs does not count it).
import { reportOut } from '../../layerholm/lib/gateway/gateway-names.js';

/** @typedef {ReturnType<typeof import('../helpers.mjs').client>} Client */

/** Request field of the encryption routes in English -> German name that the version before B3 (NAMES_VERSION 10, fdfdebb8) reads. */
const BEFORE_B3_REQUEST = { password: 'passwort', confirmed: 'bestaetigt', new_password: 'neu', old_password: 'alt' };
/** Answer field of the encryption status in the version before B3 -> English name (what the version since B3 sends). */
const BEFORE_B3_ANSWER = { zustand: 'state', seit: 'since', min_length: 'min_length', hat_code: 'has_code', warning: 'warning' };
/** State words of the encryption in the old versions -> the English words (the names stored since the K1 key module). */
const OLD_STATE_WORDS = new Map([['aktiv', 'active'], ['aus', 'off'], ['offen', 'open'], ['defekt', 'broken']]);
/** @param {any} body answer @returns {any} */
const stateWords = (body) => (body && typeof body.state === 'string' && OLD_STATE_WORDS.has(body.state) ? { ...body, state: OLD_STATE_WORDS.get(body.state) } : body);
/**
 * Top-level keys of an object renamed by a table.
 * @param {any} object object (anything else is returned as it is)
 * @param {Record<string, string>} table old key -> new key
 * @returns {any}
 */
function renameKeys(object, table) {
  if (!object || typeof object !== 'object' || Array.isArray(object)) return object;
  return Object.fromEntries(Object.entries(object).map(([k, v]) => [table[k] || k, v]));
}
/**
 * Client for a server of the version before B3: the test writes the English names of the encryption routes, this wrapper translates request
 * and answer for the old server (which speaks `passwort`, `bestaetigt`, `zustand` …).
 * @param {Client} call client of the old server
 * @returns {Client}
 */
export function clientBeforeB3(call) {
  /** Call that translates the encryption routes for the old server. @param {any[]} a arguments of the call @returns {Promise<any>} */
  const wrapped = async (...a) => {
    const route = String(a[1]);
    const old = route.startsWith('backup-plan/encryption') || /^backups\/[^/]+\/restore$/.test(route) || route === 'backups/check';
    if (!old) return call(...a);
    const answer = await call(a[0], a[1], renameKeys(a[2], BEFORE_B3_REQUEST), ...a.slice(3));
    if (answer && typeof answer === 'object') answer.body = stateWords(renameKeys(answer.body, BEFORE_B3_ANSWER));
    return answer;
  };
  return /** @type {any} */ (Object.assign(wrapped, call));
}

/** Request fields of the gateway routes in English -> the German names that the version before B4 reads (route pattern, table). */
const BEFORE_B4_REQUEST = [
  [/^gateway\/guests$/, { link_days: 'link_tage', account_days: 'konto_tage', permanent: 'dauerhaft' }],
  [/^gateway\/guests\/[^/]+\/link$/, { link_days: 'link_tage' }],
  [/^gateway\/guests\/[^/]+$/, { action: 'aktion', days: 'tage' }],
  [/^gateway\/access$/, { choice: 'wahl', confirmed: 'bestaetigt' }],
  [/^gateway\/emergency$/, { locked: 'an', confirmed: 'bestaetigt' }],
  [/^gateway\/rebuild$/, { confirmed: 'bestaetigt' }],
  [/^gateway\/wish\/[^/]+\/pickup$/, { ready_for_pickup: 'abholbereit', pickup_hint: 'hinweis', appointment: 'termin', confirm_appointment: 'termin_bestaetigen' }],
  [/^gateway\/wish\/[^/]+\/photo$/, { photo: 'foto' }],
];
/** Answer fields of the version before B4 -> English names of the gateway routes (route pattern, table). */
const GUEST_LINE_OLD = { zustand: 'state', einladung_bis: 'invitation_until', laeuft_ab_am: 'expires_at', dauerhaft: 'permanent', angelegt_am: 'account_created_at',
  sperre_ausstehend: 'block_pending' };
const BEFORE_B4_ANSWER = [
  [/^gateway\/status$/, { an: 'enabled', configured: 'configured', verbunden: 'connected', adresse: 'address', zuletzt: 'last_sync', letzter_fehler: 'last_error',
    version_abweichung: 'version_mismatch', selbsttest: 'self_test', pforte_dateien: 'gateway_files', gast_adresse: 'guest_address', stand_abgelehnt: 'state_rejected',
    loeschung_offen: 'deletions_open' }],
  [/^gateway\/guests$/, { 'pfad': 'path', gast: 'guest', link_tage: 'link_days', gaeste: 'guests', ...GUEST_LINE_OLD }],
  [/^gateway\/guests\/[^/]+(\/link)?$/, { 'pfad': 'path', gast: 'guest', link_tage: 'link_days', ...GUEST_LINE_OLD }],
  [/^gateway\/emergency$/, { an: 'locked', offen: 'unlock_pending', pforte: 'gateway', seit: 'since', bestaetigt: 'confirmed', hinweis: 'hint' }],
  [/^gateway\/access$/, { wahl: 'choice', pforte: 'gateway', uebernommen: 'adopted', abgelehnt: 'rejected', hinweis: 'hint' }],
  [/^gateway\/wish\/[^/]+\/pickup$/, { abholbereit: 'ready_for_pickup', hinweis: 'pickup_hint', foto: 'photo', foto_abgelehnt: 'photo_rejected', termin: 'appointment' }],
];
const SELF_TEST_OLD = { rechtesystem: 'permission_system', trennung: 'separation', geprueft_am: 'checked_at' };
const APPOINTMENT_OLD = { tag: 'day', zeit: 'time', von: 'by', stand: 'state' };
/**
 * Rename the inner objects of an answer of the version before B4: guest lines, self-test, appointment, rebuild report, deletion log.
 * @param {string} route route without a query
 * @param {any} body answer, already renamed on the first level
 * @returns {any}
 */
function innerBeforeB4(route, body) {
  if (!body || typeof body !== 'object') return body;
  if (route === 'gateway/status' && body.self_test) body.self_test = renameKeys(body.self_test, SELF_TEST_OLD);
  if (route === 'gateway/guests' && Array.isArray(body.guests)) body.guests = body.guests.map((/** @type {any} */ g) => renameKeys(g, GUEST_LINE_OLD));
  if (route === 'gateway/guests' && body.guest) body.guest = renameKeys(body.guest, GUEST_LINE_OLD);
  if (/^gateway\/wish\/[^/]+\/pickup$/.test(route) && body.appointment) body.appointment = renameKeys(body.appointment, APPOINTMENT_OLD);
  return body;
}
/**
 * Client for an app of the version before B4: the test writes the English names of the gateway routes, this wrapper translates request and answer for the old app.
 * @param {Client} call client of the app
 * @param {() => boolean} isOld true while the app is a version before B4 (the wrapper then translates; otherwise it passes everything through)
 * @returns {Client}
 */
export function clientBeforeB4(call, isOld) {
  /** Call that translates the gateway routes for the old app. @param {any[]} a arguments of the call @returns {Promise<any>} */
  const wrapped = async (...a) => {
    const route = String(a[1]).split('?')[0];
    if (!isOld() || !route.startsWith('gateway/')) return call(...a);
    let body = a[2];
    const request = BEFORE_B4_REQUEST.find(([re]) => re.test(route));
    if (request) {
      body = renameKeys(body, request[1]);
      if (body && body.termin && typeof body.termin === 'object') body.termin = renameKeys(body.termin, { day: 'tag', time: 'zeit' });
    }
    const answer = await call(a[0], a[1], body, ...a.slice(3));
    const table = BEFORE_B4_ANSWER.find(([re]) => re.test(route));
    if (answer && typeof answer === 'object' && table) answer.body = innerBeforeB4(route, renameKeys(answer.body, table[1]));
    if (answer && answer.body && route === 'gateway/rebuild') answer.body = reportOut(answer.body);
    return answer;
  };
  return /** @type {any} */ (Object.assign(wrapped, call));
}
