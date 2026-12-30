// Raise3D Pro2 / Pro2 Plus (local "Remote Access API", port 10800), read only.
// Enable on the printer: Machine › Developer › "Enable Remote Access API"; the access password is under "Access password"
// (Raise3D RaiseTouch manual 1.5.1.9 / 6.1.7). The printer itself serves the interface description at http://<ip>:10800.
// Flow (assumption based on the description there and a cross-check against a free reimplementation, not yet verified on a real device):
//   Login       GET /v1/login?sign=<md5(sha1("password=<password>&timestamp=<ms>"))>&timestamp=<ms>  → { status: 1, data: { token } }
//               The password itself never goes over the wire, only this signature. The token is appended as ?token=… to the queries.
//   Queries     GET /v1/printer/runningstatus, /v1/printer/basic (bed), /v1/printer/nozzle1 (left), /v1/printer/nozzle2 (right),
//               /v1/job/currentjob (file, progress, layer, times), once /v1/printer/system (number of nozzles)
// READ ONLY: only GET requests on these paths exist here; no control, no upload, no camera credentials.
// The app does not fetch the print file for this type; it only knows the file name.
import { baseUrl, CUT_OFF, createPoller, readWithLimit, tempReading } from './common.js';
import { httpBelongs } from '../printer-listener.js';
import { PRINTER_TYPES, PRINTER_UNREACHABLE_HINT } from '../printer-types.js';
import crypto from 'node:crypto';
import { numberOrNull } from '../../util/util.js';

const TIMEOUT_MS = 8000;
const MAX_ANSWER_BYTES = 1024 * 1024;   // real responses are a few KB
const DONE_PERCENT = 99.5;               // from here on a finished print counts as having run all the way through
const S_PER_MIN = 60;
const PERCENT_FULL = 100;
const MS_PER_S = 1000;
/** Nozzle numbers of the app: 1 = left, 0 = right (like Bambu H2D); Raise3D: nozzle1 = left, nozzle2 = right */
const NOZZLES = [{ id: 1, path: '/v1/printer/nozzle1' }, { id: 0, path: '/v1/printer/nozzle2' }];
/** @type {Record<string, string>} */
const STATE = { idle: 'IDLE', running: 'RUNNING', paused: 'PAUSE', busy: 'PREPARE', completed: 'FINISH', error: 'IDLE' };

/** Login signature: md5 over the hex text of sha1("password=…&timestamp=…"). @param {string} password @param {number} time ms @returns {string} */
export const raise3dSignature = (password, time) => crypto.createHash('md5')
  .update(crypto.createHash('sha1').update(`password=${password}&timestamp=${time}`).digest('hex')).digest('hex');
/**
 * Understandable message for a network error (without credentials).
 * @param {any} e Error from fetch
 * @param {string} base Base URL
 * @returns {Error}
 */
function networkError(e, base) {
  const host = new URL(base).host, c = (e && e.cause && e.cause.code) || '';
  if (e.name === 'TimeoutError' || c === 'ETIMEDOUT') return new Error(`${host} antwortet nicht`);
  if (c === 'ECONNREFUSED') return new Error(`${host} lehnt die Verbindung ab (Remote Access API am Drucker eingeschaltet? Port 10800)`);
  if (CUT_OFF.has(c)) return new Error(`${host} hat die Verbindung beendet (Drucker startet gerade oder falscher Port?)`);
  return new Error(`${host} nicht erreichbar. ${PRINTER_UNREACHABLE_HINT}`);
}
/** Discard the response content so that the connection is freed. @param {Response} r @returns {Promise<void>} */
const discard = async (r) => { await r.body?.cancel().catch(() => {}); }; // abort errors do not matter: the response is not needed
/**
 * One GET request (never redirected, response limited, only JSON in the Raise3D format { status, data }).
 * @param {string} url full address
 * @param {string} base Base URL (for error messages)
 * @returns {Promise<any>} data part of the response
 * @throws {Error} with expired: true if the token/signature no longer applies
 */
async function getJson(url, base) {
  /** @type {Response} */ let r;
  /** @type {RequestInit} */
  const options = { method: 'GET', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' };
  try { r = await fetch(url, options); } catch (e) { throw networkError(e, base); }
  if (r.status === 401 || r.status === 403) { await discard(r); throw Object.assign(new Error('Anmeldung abgelehnt'), { expired: true }); }
  if (!r.ok) { await discard(r); throw new Error(`Der Drucker meldet einen Fehler (HTTP ${r.status})`); }
  /** @type {any} */ let answer;
  try { answer = JSON.parse((await readWithLimit(r, MAX_ANSWER_BYTES, 'Antwort des Druckers')).toString('utf8')); } catch (e) {
    throw new Error(/zu groß|vollständig/.test(e.message) ? e.message : 'Antwort ist kein JSON. Richtige Schnittstelle gewählt?');
  }
  if (!answer || answer.status !== 1) throw Object.assign(new Error('Drucker lehnt die Abfrage ab'), { expired: true });
  return answer.data ?? null;
}
/**
 * State from the individual responses of the printer (pure conversion, without network).
 * @param {{ run: any, bed: any, temps: Array<{ id: number, cur: number|null, tgt: number|null }>, job: any }} a Responses
 * @returns {import('./common.js').PrinterState}
 */
export function raise3dState({ run, bed, temps, job }) {
  const rs = String((run && run.running_status) || '').toLowerCase();
  let state = STATE[rs] || 'IDLE';
  if (state === 'PREPARE' && !job) state = 'IDLE';
  const active = state !== 'IDLE';
  const pct = job ? numberOrNull(job.print_progress) : null;
  const printed = job ? numberOrNull(job.printed_time) : null, total = job ? numberOrNull(job.total_time) : null;
  const rest = job ? (numberOrNull(job.remaining_time) ?? (total !== null && printed !== null ? Math.max(0, total - printed) : null)) : null;
  const links = temps.find((t) => t.id === 1) || temps[0];
  return {
    state, percent: state === 'FINISH' ? PERCENT_FULL : pct, remaining_min: rest !== null && state !== 'FINISH' ? rest / S_PER_MIN : null,
    file: active && job ? String(job.file_name || '') : '', job_id: active && job && job.job_id != null && job.job_id !== '' ? `r${job.job_id}` : null,
    started_s: active && printed ? Date.now() / MS_PER_S - printed : null,
    layer: job ? numberOrNull(job.printed_layer) : null, total_layers: job ? numberOrNull(job.total_layer) : null,
    done: pct !== null ? pct >= DONE_PERCENT : undefined,
    nozzle: links ? tempReading(links.cur, links.tgt) : null, nozzles: temps.length > 1 ? temps : undefined,
    bed: tempReading(bed && bed.heatbed_cur_temp, bed && bed.heatbed_tar_temp),
    error: rs === 'error' ? 'Drucker meldet einen Fehler (Display ansehen)' : null,
  };
}

/**
 * Raise3D connection (read only) with polling loop.
 * @param {{ getConfig: () => object, onReport?: Function, getSpool?: Function, feat?: (k: string) => boolean, log?: Console }} deps
 * @returns {object} Connection (start, stop, restart, live, raw, fetchFile, snapshot)
 */
export function createRaise3D({ getConfig, onReport, getSpool, feat, log = console }) {
  /** Settings; when the feature "raise3d" is switched off the connection stays off. @returns {Record<string, any>} */
  function cfgRead() {
    const c = /** @type {Record<string, any>} */ (getConfig());
    return feat && !feat('raise3d') ? { ...c, enabled: false } : c;
  }
  /** Base URL of the printer. @returns {string|null} */
  function base() { return baseUrl(cfgRead().ip, PRINTER_TYPES.raise3d.port); }
  /** @type {string|null} */ let token = null;
  /** @type {typeof NOZZLES|null} */ let nozzles = null;

  /**
   * Read query with token. The path (without token) goes to the listener of the diagnostics.
   * @param {string} path
   * @returns {Promise<any>} data part
   */
  async function get(path) {
    const b = base();
    if (!b) throw new Error('Adresse fehlt');
    const data = await getJson(`${b}${path}?token=${encodeURIComponent(token || '')}`, b);
    return httpBelongs(b, path, data);
  }
  /** Log in: fetch the token. Only the signature is sent, never the password; wrong password = auth error (hourly retry). @returns {Promise<void>} */
  async function login() {
    token = null;
    const b = base(), time = Date.now();
    if (!b) throw new Error('Adresse fehlt');
    /** @type {any} */ let d;
    try { d = await getJson(`${b}/v1/login?sign=${raise3dSignature(String(cfgRead().code || ''), time)}&timestamp=${time}`, b); } catch (e) {
      if (e.expired) throw Object.assign(new Error('Anmeldung abgelehnt (Zugriffspasswort prüfen: Machine › Developer › Access password)'), { auth: true });
      throw e;
    }
    if (!d || typeof d.token !== 'string' || !d.token) throw Object.assign(new Error('Anmeldung abgelehnt (kein Token erhalten)'), { auth: true });
    token = d.token;
  }
  /** Query with a single new login if the token no longer applies. @param {string} path @returns {Promise<any>} */
  async function query(path) {
    if (!token) await login();
    try { return await get(path); } catch (e) {
      if (!e.expired) throw e;
      await login();
      return get(path);
    }
  }
  /** Extra query: if it is missing the value stays empty; only login errors pass on. @param {string} path @returns {Promise<any>} */
  async function extra(path) {
    try { return await query(path); } catch (e) {
      if (e.auth) throw e;
      return null; // extra value missing: state arrives anyway
    }
  }
  /** Number of nozzles once from /v1/printer/system; if the value is missing, two apply (Pro2). @returns {Promise<typeof NOZZLES>} */
  async function nozzlesList() {
    if (nozzles === null) {
      const n = numberOrNull(((await extra('/v1/printer/system')) || {}).nozzies_num); // that is the field name in the description (sic)
      nozzles = n === 1 ? [NOZZLES[0]] : NOZZLES;
    }
    return nozzles;
  }
  /** Current state for the polling loop. @returns {Promise<object>} */
  async function poll() {
    if (feat && !feat('raise3d')) throw new Error('Funktion „Raise3D“ ist unter Einstellungen › Funktionen abgeschaltet');
    const run = await query('/v1/printer/runningstatus');
    const bed = await extra('/v1/printer/basic');
    const temps = [];
    for (const d of await nozzlesList()) {
      const z = await extra(d.path);
      temps.push({ id: d.id, cur: numberOrNull(z && z.nozzle_cur_temp), tgt: numberOrNull(z && z.nozzle_tar_temp) });
    }
    const rs = String((run && run.running_status) || '').toLowerCase();
    const job = (STATE[rs] || 'IDLE') === 'IDLE' && rs !== 'error' ? null : await extra('/v1/job/currentjob');
    return raise3dState({ run, bed, temps, job });
  }

  const poller = createPoller({ iface: 'raise3d', getConfig: cfgRead, configured: isConfigured, poll, onReport, log, getSpool: () => getSpool?.() || null });
  return {
    ...poller,
    /** Stop polling and forget the token. @returns {void} */
    stop() { poller.stop(); token = null; },
    /** Reconnect (new login, read the nozzle count again). @returns {void} */
    restart() { token = null; nozzles = null; poller.restart(); },
    /** The app fetches no print file for this type (read only). @param {{ name?: string }} job @returns {Promise<string>} */
    async fetchFile(job) { throw new Error(`Druckdatei „${job && job.name}“: bei Raise3D nicht abrufbar (Layerholm liest nur den Dateinamen)`); },
    /** Camera: the app does not read the Raise3D camera credentials, so never an image here. @returns {Promise<Buffer>} */
    async snapshot() { throw new Error('Keine Kamera über die Raise3D-Anbindung (Zusatzkamera mit Einzelbild-Adresse eintragen)'); },
  };
}
/**
 * Returns true if address and access password are entered.
 * @param {{ ip?: string, code?: string }} c Printer settings
 * @returns {boolean}
 */
export const isConfigured = (c) => !!(String(c.ip || '').trim() && c.code);
