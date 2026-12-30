// State of the own HTTPS (lib/http/https-server.js sets it, the status page reads it), in memory only.
// Entry points: httpsStateSet(state), httpsStatusRow(now), httpsLogger(db, logEvent).

/**
 * port; problem = HTTPS did not start; notAfter = end of the loaded certificate (ms); stale = renewed files could not be read
 * @typedef {{ port: number, problem?: string, notAfter?: number, stale?: string }} HttpsState
 */

const DAY_MS = 86400000;
/** the same warning goes into the event log once in this time */
const LOG_AGAIN_MS = DAY_MS;
/** so many days before the end the status page warns */
const WARN_DAYS = 14;

/** @type {HttpsState|null} */
let state = null;

/** Set by the start and by every reload. @param {HttpsState|null} next null = not set up @returns {void} */
export function httpsStateSet(next) { state = next; }

/** @param {number} ms @returns {string} */
const day = (ms) => new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

/**
 * Line of the status page.
 * @param {number} [now]
 * @returns {['ok'|'warn'|'error', string]|null} null = HTTPS is not set up
 */
export function httpsStatusRow(now = Date.now()) {
  if (!state) return null;
  const { port, problem, notAfter = 0, stale } = state;
  // a file name comes last: the status of everyone but admins cuts it off together with what follows (ui-texts.js)
  if (problem) return ['error', `nicht gestartet, die App läuft über http weiter. ${problem}`];
  if (notAfter < now) return ['error', `Zertifikat seit ${day(notAfter)} abgelaufen, der Browser warnt. Über http geht die App weiter.`];
  if (stale) return ['warn', `Port ${port}: Das alte Zertifikat gilt bis ${day(notAfter)}, das neue ist nicht lesbar. ${stale}`];
  return [notAfter - now < WARN_DAYS * DAY_MS ? 'warn' : 'ok', `Port ${port}, Zertifikat gültig bis ${day(notAfter)}`];
}

/**
 * Writes the warnings of HTTPS into the event log, the same one at most once a day, also across restarts (the log itself is the memory).
 * @param {{ prepare: (sql: string) => { get: (...args: any[]) => unknown } }} db database with the event log (app_log)
 * @param {(level: string, area: string, text: string) => void} logEvent
 * @returns {(text: string) => void}
 */
export function httpsLogger(db, logEvent) {
  return (text) => {
    const since = new Date(Date.now() - LOG_AGAIN_MS).toISOString();
    if (!db.prepare("SELECT 1 FROM app_log WHERE area = 'HTTPS' AND text = ? AND ts > ?").get(text, since)) logEvent('warn', 'HTTPS', text);
  };
}
