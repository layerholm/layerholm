// Diagnosis recording (feature „diagnostics“, admin only, not via API keys): records for 60 s, 2 or 5 min what a
// printer sends to the app anyway (Bambu MQTT, answers from Moonraker/OctoPrint/PrusaLink, Creality WebSocket), with
// timestamps, makes secrets and names unrecognizable (lib/core/diagnosis-redact.js) and provides the result as a
// JSON file for download. With it, a tester with another model (e.g. Creality K2) can send real data to the developer.
// For evaluation see docs/architecture.md §11 ('Diagnose-Aufzeichnung').
// READ ONLY: The recording registers with lib/printers/printer-listener.js and listens there. It sends nothing to the
// printer, opens no connection and asks for nothing extra; without an existing connection there is a message.
// Nothing is sent anywhere automatically: The file lives only in memory (30 min) and goes only to the browser.
//
// Routes (lib/http/routes-table.js, area diagnosis; lock via lib/core/feature-lock.js, rights lib/auth/auth.js):
//   GET  /api/diagnosis/<printer>            State: none | running (remaining time) | done
//   POST /api/diagnosis/<printer>/start      { seconds? } 60 | 120 | 300 (default 60, otherwise 400); 409 if one is already running / not connected
//   POST /api/diagnosis/<printer>/cancel  cancel a running recording or discard a finished one
//   GET  /api/diagnosis/<printer>/file      the finished, redacted file (JSON)
import { monoMs } from '../util/clock.js';
import { environment } from './environment.js';
import { printerType, printerTypesWith } from '../printers/printer-types.js';
import { baseUrl } from '../printers/adapters/common.js';
import { subscribe, keyHttp, keyPrinter } from '../printers/printer-listener.js';
import { createRedactor, SERIAL_KIND } from './diagnosis-redact.js';
import { TZ } from '../util/util.js';
import { multicolorText } from './terms.js';
import { printerStatusText } from '../printers/printer-status-text.js';

const STANDARD_SECONDS = 60;
/** selectable durations (seconds). The server accepts only these */
export const DIAGNOSIS_LAST = [60, 120, 300];
// For the tests only (tests/diagnosis-test.mjs sets the variable on its own test server): short recordings of 3–10 s additionally
const TEST_SHORT = environment('DIAGNOSIS_SHORT') === '1';
const TEST_MIN_SECONDS = 3, TEST_MAX_SECONDS = 10;
const ENTRIES_PER_MINUTE = 3000;          // Bambu sends up to several messages per second
const MAX_ENTRIES = 12000;               // cap, also at 5 min
const BYTES_PER_MINUTE = 5 * 1024 * 1024;   // size of the file (approximate, measured on the JSON of the entries) per minute
const MAX_BYTES = 16 * 1024 * 1024;        // cap, also at 5 min (the file lives in memory and goes to the browser)
const APP_VALUES_INTERVAL_MS = 5000;            // how often to record the values the app has read, for comparison (from memory only)
const APP_VALUES_SURCHARGE = 2;              // start and end
const S_PER_MINUTE = 60;
const UNDO_MS = 30 * 60 * 1000;  // keep a finished recording available for download this long
const MAX_FUNDE = 12;
const MAX_FUND_DEPTH = 12;
const MS_PER_S = 1000;
const FORMAT_VERSION = 2; // 2: English keys; the German keys of version 1 are gone
/** Connections via HTTP (printers/adapters/common.js, lib/printers/printer-types.js): listener at the key of the base URL, otherwise at the printer ID. */
const HTTP_IFACES = new Set(printerTypesWith((t) => t.http));
const FIRMWARE_KEY = /^(sw_?ver|firmware(_?ver(sion)?)?|fw_?ver(sion)?|software_?version|model_?version|version)$/i;
const MODEL_KEY = /^(model|model_?name|printer_?model|printer_?type|machine_?type|machine_?model|device_?model|product_?name)$/i;

/** @typedef {ReturnType<typeof import('./diagnosis-redact.js').createRedactor>} Blackener Redactor of a recording */
/**
 * One recording per printer.
 * @typedef {object} SessionRecord
 * @property {number} pid
 * @property {Record<string, any>} cfg printer settings (with secrets, only here in the server)
 * @property {number} started ms since 1970
 * @property {number} startedMono monoMs() at the start, for the time left
 * @property {number} durationMs
 * @property {number|null} ende
 * @property {'running'|'done'} state
 * @property {object[]} entries
 * @property {number} bytes
 * @property {number} discarded messages over the limit
 * @property {{ entries: number, bytes: number, app_values: number }} limit limits of this recording (grow with the duration, capped)
 * @property {object[]} appValues
 * @property {any} rawStart
 * @property {any} rawEnd
 * @property {object|null} [fileSearch] folders of the last search for a print file
 * @property {Blackener} redactor
 * @property {() => void} unsubscribe
 * @property {any} timer
 * @property {any} poller
 * @property {Record<string, any>|null} file finished file
 */

/**
 * Seconds of the recording from the input: empty = 60, otherwise only 60, 120 or 300 (in the tests also 3–10).
 * @param {unknown} v
 * @param {boolean} [shortAllowed] allow short test durations
 * @returns {number|null} null = invalid
 */
export function secondsOut(v, shortAllowed = TEST_SHORT) {
  if (v === undefined || v === null || v === '') return STANDARD_SECONDS;
  const n = Number(v);
  if (DIAGNOSIS_LAST.includes(n)) return n;
  return shortAllowed && Number.isInteger(n) && n >= TEST_MIN_SECONDS && n <= TEST_MAX_SECONDS ? n : null;
}

/**
 * Limits of a recording: entries and bytes grow with the duration (per started minute) but are capped.
 * @param {number} seconds
 * @returns {{ entries: number, bytes: number, app_values: number }}
 */
export function diagnosisLimits(seconds) {
  const minuten = Math.max(1, Math.ceil(seconds / S_PER_MINUTE));
  return { entries: Math.min(MAX_ENTRIES, ENTRIES_PER_MINUTE * minuten), bytes: Math.min(MAX_BYTES, BYTES_PER_MINUTE * minuten),
    app_values: Math.ceil((seconds * MS_PER_S) / APP_VALUES_INTERVAL_MS) + APP_VALUES_SURCHARGE };
}

/**
 * Kind of a secret in the field 'code' per connection (lib/printers/printer-types.js 'geheimnis'; with user, e.g. PrusaLink: password).
 * @param {Record<string, any>} cfg
 * @returns {string}
 */
const codeKind = (cfg) => { const t = printerType(cfg.iface); return !t ? 'API_KEY' : t.fields.user && cfg.login ? 'PASSWORT' : t.secret; };

/**
 * File name of the diagnosis file: layerholm-diagnosis-<type>-<model>-YYYY-MM-DD.json.
 * @param {Record<string, any>} cfg
 * @param {number} time ms
 * @returns {string}
 */
export function diagnosisFileName(cfg, time) {
  const part = (s) => String(s || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unknown';
  const date = new Date(time).toLocaleDateString('sv-SE', { timeZone: TZ });
  return `layerholm-diagnosis-${part(cfg.iface)}-${part(cfg.model)}-${date}.json`;
}

/**
 * Prepare received data for the file (read JSON text, do not record files/images) and make it unrecognizable.
 * @param {Blackener} redactor
 * @param {unknown} data
 * @returns {{ kind: string, data: any, note?: string }}
 */
function contentFrom(redactor, data) {
  if (typeof Response !== 'undefined' && data instanceof Response) return { kind: 'file', data: null, note: 'Datei oder Kamerabild: Inhalt nicht aufgezeichnet' };
  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data) || (typeof Blob !== 'undefined' && data instanceof Blob)) {
    return { kind: 'binary', data: null, note: 'Binärdaten: nicht aufgezeichnet' };
  }
  if (typeof data !== 'string') return { kind: 'json', data: redactor.redact(data) };
  try { return { kind: 'json', data: redactor.redact(JSON.parse(data)) }; } catch { return { kind: 'text', data: redactor.text(data) }; } // not JSON: as text
}

/**
 * Find firmware and model details in the recorded data (path → value, without duplicates).
 * @param {unknown} v
 * @param {string} path
 * @param {{ firmware: Map<string, unknown>, model: Map<string, unknown> }} funde
 * @param {number} depth
 * @returns {void}
 */
function collectFunde(v, path, funde, depth) {
  if (!v || typeof v !== 'object' || depth > MAX_FUND_DEPTH) return;
  for (const [k, x] of Object.entries(v)) {
    const target = FIRMWARE_KEY.test(k) ? funde.firmware : MODEL_KEY.test(k) ? funde.model : null;
    const simple = x !== null && typeof x !== 'object' && x !== '';
    if (target && simple && target.size < MAX_FUNDE) target.set(`${path.replace(/\.\d+(?=\.|$)/g, '[]')}.${k}`.replace(/^\./, ''), x);
    else collectFunde(x, `${path}.${k}`, funde, depth + 1);
  }
}

/** Header and content of the finished file. @param {SessionRecord} s @param {string} appVersion @returns {Record<string, any>} */
function fileFrom(s, appVersion) {
  const funde = { firmware: new Map(), model: new Map() };
  for (const source of [s.rawStart, s.rawEnd, ...s.entries.map((e) => /** @type {any} */ (e).data)]) collectFunde(source, '', funde, 0);
  const cfg = s.cfg, iface = cfg.iface;
  return {
    format: 'layerholm-diagnosis', format_version: FORMAT_VERSION, created: new Date(s.ende || Date.now()).toISOString(),
    app_version: appVersion || 'Entwicklung', node: process.versions.node,
    printer: { type: iface, type_name: printerType(iface)?.name || iface, model_in_app: cfg.model || null,
      firmware_reported: Object.fromEntries(funde.firmware), model_reported: Object.fromEntries(funde.model) },
    adapter_settings: { iface, model: cfg.model || null, listening: !!cfg.enabled, fetch_file: !!cfg.fetch, filament_switch: cfg.track_switch || '',
      address: s.redactor.address(cfg.ip), serial_number: cfg.serial ? s.redactor.text(cfg.serial) : null,
      access_code_set: !!cfg.code, user_set: !!cfg.login },
    recording: { start: new Date(s.started).toISOString(), end: s.ende ? new Date(s.ende).toISOString() : null, duration_s: Math.round(s.durationMs / MS_PER_S),
      entries: s.entries.length, discarded_over_limit: s.discarded, limit: { entries: s.limit.entries, bytes: s.limit.bytes },
      note: 'Nur mitgehört: keine Befehle an den Drucker, keine zusätzlichen Abfragen.' },
    redacted: { note: 'Seriennummern, Zugangscodes, Schlüssel/Passwörter, IP-/MAC-Adressen, WLAN-, Geräte- und Benutzernamen, E-Mail-Adressen und ' +
      'Dateinamen sind durch Platzhalter ersetzt (gleicher Wert = gleicher Platzhalter). Anzahl verschiedener Werte je Art:', replaced: s.redactor.counters() },
    app_raw_start: s.rawStart, app_raw_end: s.rawEnd, app_values: s.appValues, print_file_search: s.fileSearch || null, entries: s.entries,
  };
}

/**
 * Recording of a diagnosis session: record entries, remember app values, end the session.
 * Returns: record, appValuesRemember, end.
 * @param {{ runtimes: any, sessions: any, appVersion: any }} deps What is needed from the main part
 */
function createDiagnosisSession(deps) {
  const { runtimes, sessions, appVersion } = deps;
  /** Take in a received message (within the limits). @param {SessionRecord} s @param {string} source @param {unknown} data @returns {void} */
  function record(s, source, data) {
    if (s.state !== 'running') return;
    if (s.entries.length >= s.limit.entries || s.bytes >= s.limit.bytes) { s.discarded++; return; }
    const now = Date.now();
    const entry = { time: new Date(now).toISOString(), t_ms: now - s.started, source: s.redactor.text(String(source)), ...contentFrom(s.redactor, data) };
    const size = JSON.stringify(entry).length;
    if (s.bytes + size > s.limit.bytes) { s.discarded++; return; }
    s.bytes += size;
    s.entries.push(entry);
  }
  /** What the app has just read from the messages (status, temperatures, slots), from memory only. @param {SessionRecord} s @returns {void} */
  function appValuesRemember(s) {
    const rt = runtimes.get(s.pid);
    if (!rt || s.appValues.length >= s.limit.app_values) return;
    s.appValues.push({ time: new Date().toISOString(), t_ms: Date.now() - s.started, values: s.redactor.redact(rt.conn.live()) });
  }
  /**
   * End the recording: log off, stop timers; finished → build the file and keep it available for a while.
   * @param {SessionRecord} s
   * @param {boolean} aborted
   * @returns {void}
   */
  function end(s, aborted) {
    clearTimeout(s.timer); clearInterval(s.poller);
    s.unsubscribe();
    if (aborted) { if (sessions.get(s.pid) === s) sessions.delete(s.pid); return; }
    appValuesRemember(s);
    const rt = runtimes.get(s.pid);
    s.rawEnd = rt ? s.redactor.redact(rt.conn.raw()) : null;
    s.fileSearch = rt?.conn.fileSearch?.() || null; // what the app saw when it last looked for a print file (no extra query)
    s.ende = Date.now();
    s.state = 'done';
    s.file = fileFrom(s, appVersion);
    s.timer = setTimeout(() => { if (sessions.get(s.pid) === s) sessions.delete(s.pid); }, UNDO_MS);
    s.timer.unref?.();
  }

  return { record, appValuesRemember, end };
}

/**
 * Diagnosis recordings per printer (in memory only).
 * @param {{ HttpError: import('./types.js').HttpErrorClass, send: import('./types.js').SendFn, readBody: import('./types.js').ReadBodyFn,
 *   printerConfig: (pid: number) => Record<string, any>, runtimes: Map<any, any>, appVersion?: string }} deps
 * @returns {{ handle: (req: import('./types.js').AppRequest, res: import('node:http').ServerResponse, parts: string[]) => Promise<boolean>,
 *   running: () => number[] }}
 */
export function createDiagnosis({ HttpError, send, readBody, printerConfig, runtimes, appVersion = '' }) {
  /** @type {Map<number, SessionRecord>} */
  const sessions = new Map();

  /**
   * Message if the printer is currently not connected (the diagnosis opens no connection itself).
   * @param {Record<string, any>} cfg
   * @param {Record<string, any>|null} live
   * @returns {string}
   */
  function notConnectedText(cfg, live) {
    const reason = !cfg.enabled ? 'Mitlesen ist für diesen Drucker ausgeschaltet'
      : `Status „${printerStatusText((live && live.status) || 'off')}“${live && live.error ? `: ${live.error}` : ''}`;
    return `Der Drucker ist gerade nicht verbunden (${reason}). Die Diagnose hört nur bei einer bestehenden Verbindung mit und baut selbst keine auf. ` +
      `Verbinde den Drucker erst unter ${multicolorText('Einstellungen › Drucker & Mehrfarb-Einheiten')} („Speichern & verbinden“) und zeichne dann noch einmal auf.`;
  }
  /**
   * Enter known secrets from the settings beforehand so they are replaced everywhere.
   * @param {Blackener} redactor
   * @param {Record<string, any>} cfg
   * @returns {void}
   */
  function secretsPrefill(redactor, cfg) {
    redactor.prefill(SERIAL_KIND, cfg.serial);
    redactor.prefill(codeKind(cfg), cfg.code);
    redactor.prefill('BENUTZER', cfg.login);
    redactor.address(cfg.ip);
  }
  /** Key under which the listener of this printer reports. @param {Record<string, any>} cfg @returns {string} */
  function listKey(cfg) {
    if (!HTTP_IFACES.has(cfg.iface)) return keyPrinter(cfg.id);
    return keyHttp(baseUrl(cfg.ip, printerType(cfg.iface)?.port) || '');
  }
  const { record, appValuesRemember, end } = createDiagnosisSession({ runtimes, sessions, appVersion });
  /**
   * Create a new recording and register it with the listener.
   * @param {Record<string, any>} cfg
   * @param {Record<string, any>} rt runtime of the printer (connection)
   * @param {number} seconds
   * @returns {SessionRecord}
   */
  function newSession(cfg, rt, seconds) {
    const redactor = createRedactor();
    secretsPrefill(redactor, cfg);
    /** @type {SessionRecord} */
    const s = { pid: cfg.id, cfg, started: Date.now(), startedMono: monoMs(), durationMs: seconds * MS_PER_S, ende: null, state: 'running', entries: [], bytes: 0, discarded: 0,
      limit: diagnosisLimits(seconds), appValues: [],
      rawStart: redactor.redact(rt.conn.raw()), rawEnd: null, redactor, unsubscribe: () => {}, timer: null, poller: null, file: null };
    s.unsubscribe = subscribe(listKey(cfg), (source, data) => record(s, source, data));
    appValuesRemember(s); rt.conn.rediscover?.(); // Klipper: fetch the object list once more, the recording cuts it along
    s.timer = setTimeout(() => end(s, false), s.durationMs);
    s.poller = setInterval(() => appValuesRemember(s), APP_VALUES_INTERVAL_MS);
    s.timer.unref?.(); s.poller.unref?.();
    return s;
  }

  /** State of a recording for the browser (without content). @param {number} pid @returns {Record<string, any>} */
  function state(pid) {
    const s = sessions.get(pid);
    if (!s) return { state: 'none' };
    const rest = s.state === 'running' ? Math.max(0, Math.ceil((s.startedMono + s.durationMs - monoMs()) / MS_PER_S)) : 0;
    return { state: s.state, seconds: Math.round(s.durationMs / MS_PER_S), rest_s: rest, entries: s.entries.length, bytes: s.bytes,
      discarded: s.discarded, file_name: diagnosisFileName(s.cfg, s.started) };
  }
  /**
   * Start a recording.
   * @param {number} pid
   * @param {Record<string, any>} body { seconds? }
   * @returns {Record<string, any>} state
   * @throws {Error} HttpError 400 (duration), 404 (printer unknown), 409 (already running / not connected)
   */
  function start(pid, body) {
    const seconds = secondsOut(body.seconds);
    if (seconds === null) throw new HttpError(400, 'Dauer der Aufzeichnung: 60, 120 oder 300 Sekunden');
    const cfg = printerConfig(pid);
    if (!cfg || !cfg.id) throw new HttpError(404, 'Drucker nicht gefunden');
    const old = sessions.get(pid);
    if (old && old.state === 'running') throw new HttpError(409, 'Für diesen Drucker läuft schon eine Diagnose-Aufzeichnung');
    const rt = runtimes.get(pid);
    const live = rt ? rt.conn.live() : null;
    if (!live || live.status !== 'connected') throw new HttpError(409, notConnectedText(cfg, live));
    if (old) end(old, true);
    sessions.set(pid, newSession(cfg, rt, seconds));
    return state(pid);
  }
  /** Cancel a running recording or discard a finished one. @param {number} pid @returns {Record<string, any>} */
  function cancel(pid) {
    const s = sessions.get(pid);
    if (s && s.state === 'running') end(s, true);
    else sessions.delete(pid);
    return { ok: true, state: 'none' };
  }
  /**
   * Finished file.
   * @param {number} pid
   * @returns {Record<string, any>}
   * @throws {Error} HttpError 404 if there is no finished recording
   */
  function file(pid) {
    const s = sessions.get(pid);
    if (!s || s.state !== 'done' || !s.file) throw new HttpError(404, 'Keine fertige Diagnose-Aufzeichnung für diesen Drucker');
    return s.file;
  }

  /** @type {Record<string, (pid: number, req: import('./types.js').AppRequest) => any>} method + action → handler */
  const ACTIONS = {
    'GET ': (pid) => state(pid),
    'GET file': (pid) => file(pid),
    'POST start': async (pid, req) => start(pid, await readBody(req)),
    'POST cancel': (pid) => cancel(pid),
  };
  /**
   * Answer a request under /api/diagnosis/…
   * @param {import('./types.js').AppRequest} req
   * @param {import('node:http').ServerResponse} res
   * @param {string[]} parts path parts after /api/
   * @returns {Promise<boolean>} true = answered
   */
  async function handle(req, res, parts) {
    const me = /** @type {Record<string, any>|undefined} */ (req.me);
    if (!me || me.role !== 'admin' || me.api) throw new HttpError(403, 'Diagnose nur für Admins (nicht über API-Schlüssel)');
    const pid = /^\d+$/.test(parts[1] || '') ? Number(parts[1]) : 0;
    const action = ACTIONS[`${req.method} ${parts[2] || ''}`];
    if (!pid || !action || parts.length > 3) return false;
    send(res, 200, await action(pid, req));
    return true;
  }

  return { handle, running: () => [...sessions.values()].filter((s) => s.state === 'running').map((s) => s.pid) };
}
