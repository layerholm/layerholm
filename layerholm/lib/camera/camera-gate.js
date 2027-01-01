// Camera gate: every camera image of a printer passes through this one place (timelapse, end-of-print photo,
// camera route, tablet, Telegram, settings test). The H2C tolerates only a few connections and crashes when there are too many.
// Rules per printer: at most one request at a time (waiters get the same image), minimum gap between two
// requests (a fresh image is shared), after errors a pause with a growing gap (backoff), errors are counted.
// Can be switched off: setting camera_gate (default on); off = every call fetches directly as before.
import { monoMs } from '../util/clock.js';
import { snapshot } from '../printers/bambu.js';
import { LIVE_TIP_TEXT } from '../printers/adapters/camera-live.js';
import { cutText } from '../../shared/cut-text.js';
import { SAMPLE_REFUSAL } from '../printers/sample-printer.js';

const SECOND_MS = 1000;
/** Minimum gap between two requests to the printer (seconds, setting camera_gap_s) */
export const STANDARD_GAP_S = 10;
const GAP_MIN_S = 1, GAP_MAX_S = 600;
/** Longest error text in the server log (characters) */
const MESSAGE_MAX = 400;
/** First pause after an error; doubles with each further error up to the maximum */
const BACKOFF_START_MS = 15 * SECOND_MS;
const BACKOFF_MAX_MS = 5 * 60 * SECOND_MS;
/**
 * A camera error stays on the status page only for this long. The gate resets the counter only on an image; if nobody asks
 * the camera, the message would otherwise stay forever. 15 minutes = three maximum pauses (BACKOFF_MAX_MS): whoever really
 * needs the camera (timelapse, end-of-print photo, tablet) would long since have asked again and produced a fresh error.
 */
export const ERROR_AGE_MS = 15 * 60 * SECOND_MS;
/** for this long the gate remembers "camera only as live video" and does not ask the printer again (ms) */
const LIVE_ONLY_MS = 5 * 60 * SECOND_MS;
/** Server log: the same error at most this often (ms); a different error at the earliest after LOG_NEW_MS */
export const LOG_SAME_MS = 10 * 60 * SECOND_MS;
export const LOG_NEW_MS = 60 * SECOND_MS;

/**
 * @typedef {object} CameraState
 * @property {Buffer|null} image last image
 * @property {number} at time of the last image
 * @property {Promise<Buffer>|null} running request currently running
 * @property {number} failures errors in a row
 * @property {number} pausedUntil pause after errors until (ms)
 * @property {string} lastError text of the last error
 * @property {number} lastErrorAt time of the last error
 * @property {number} ok requests that returned an image
 * @property {number} shared calls that got an existing image
 * @property {number} rejected calls during the pause
 * @property {string} name printer name
 * @property {number|null} id printer ID (for "reset" and the jump into the settings)
 * @property {boolean} bambu camera of the Bambu printer (no extra camera, no other manufacturer)
 * @property {string} logged text of the error last written to the server log
 * @property {number} loggedAt time of that entry
 * @property {boolean} liveTip Creality K2: the live page on the printer (port 8000) is the way to the image; the status names the tip
 * @property {{ at: number, error: Error }|null} liveOnly printer with camera only as live video: when and which hint
 */

/** The real request; a sample printer is invented and has no camera. @param {Record<string, any>} cfg @returns {Promise<Buffer>} */
const ownSnapshot = (cfg) => (cfg.sample ? Promise.reject(new Error(SAMPLE_REFUSAL)) : snapshot(cfg));

/**
 * Create the gate.
 * @param {{ getSettings?: () => Record<string, any>, fetchImage?: (cfg: Record<string, any>) => Promise<Buffer>, now?: () => number,
 *   log?: (text: string) => void }} [deps]
 *   fetchImage = the actual request (default snapshot from lib/printers/bambu.js; tests pass a dummy);
 *   log = server log (default console.warn, where it ends up in the log of the app)
 * @returns {{ image: (cfg: Record<string, any>, opt?: { test?: boolean }) => Promise<Buffer>, status: () => Record<string, any>[],
 *   statusLines: () => { id: number|null, name: string, text: string, hash: string }[], reset: (id?: number) => number }}
 */
export function createCameraGate({ getSettings = () => ({}), fetchImage = ownSnapshot, now = monoMs, log = (text) => console.warn(text) } = {}) {
  /** @type {Map<string, CameraState>} */
  const printerState = new Map();
  /** Minimum interval. @returns {number} milliseconds */
  const gap = () => Math.max(GAP_MIN_S, Math.min(GAP_MAX_S, Number(getSettings().camera_gap_s) || STANDARD_GAP_S)) * SECOND_MS;
  /** Gate switched on? @returns {boolean} */
  const enabled = () => Number(getSettings().camera_gate ?? 1) === 1;
  /** State of a printer. @param {string} key @param {string} name @param {number|null} id @param {boolean} bambu @returns {CameraState} */
  const stateFrom = (key, name, id, bambu) => {
    let s = printerState.get(key);
    if (!s) {
      s = { image: null, at: 0, running: null, failures: 0, pausedUntil: 0, lastError: '', lastErrorAt: 0, ok: 0, shared: 0, rejected: 0, name, id, bambu,
        logged: '', loggedAt: 0, liveTip: false, liveOnly: null };
      printerState.set(key, s);
    }
    return s;
  };

  /**
   * Camera image of a printer through the gate.
   * @param {Record<string, any>} cfg printer (printerConfig)
   * @param {{ test?: boolean }} [opt] test: fetch a fresh image and lift the error pause (Settings › test camera)
   * @returns {Promise<Buffer>} image; error if the printer is paused and no fresh image is available
   */
  async function image(cfg, opt = {}) {
    if (!enabled()) return fetchImage(cfg);
    const key = String(cfg.ip || cfg.camera_url || cfg.id || '');
    const s = stateFrom(key, String(cfg.name || cfg.id || 'Drucker'), Number(cfg.id) || null, !cfg.camera_url && (!cfg.iface || cfg.iface === 'bambu'));
    const nowMs = now();
    if (s.running) { s.shared++; return s.running; }
    if (s.liveOnly && !opt.test && nowMs - s.liveOnly.at < LIVE_ONLY_MS) { s.shared++; throw s.liveOnly.error; } // live-video printer: do not ask again
    if (opt.test) s.pausedUntil = 0;
    else if (s.image && nowMs - s.at < gap()) { s.shared++; return s.image; }
    if (nowMs < s.pausedUntil && !opt.test) {
      s.rejected++;
      throw new Error(`Kamera pausiert nach Fehlern (noch ${Math.ceil((s.pausedUntil - nowMs) / SECOND_MS)} s): ${s.lastError}`);
    }
    const run = query(cfg, s);
    s.running = run;
    return run;
  }

  /**
   * One real request to the printer; remembers image or error and pause.
   * @param {Record<string, any>} cfg printer
   * @param {CameraState} s state of the printer
   * @returns {Promise<Buffer>}
   */
  async function query(cfg, s) {
    try {
      const b = await fetchImage(cfg);
      s.image = b; s.at = now(); s.liveOnly = null; s.liveTip = false; s.failures = 0; s.pausedUntil = 0; s.ok++;
      return b;
    } catch (e) {
      // "live video only" is not an error of the printer: no error counters, no pause, no entry in the status
      if (e && e.kind === 'live_only') {
        // an earlier counted error (e.g. "HTTP 404" before detection) no longer applies: status entry and pause gone at once
        s.liveOnly = { at: now(), error: e }; s.failures = 0; s.pausedUntil = 0; s.lastError = ''; s.lastErrorAt = 0; s.liveTip = false;
        throw e;
      }
      s.liveTip = !!(e && e.liveTip); s.failures++; s.lastError = cutText(String((e && e.message) || e), 200); s.lastErrorAt = now();
      s.pausedUntil = now() + Math.min(BACKOFF_MAX_MS, BACKOFF_START_MS * 2 ** (s.failures - 1));
      logFailure(s, e);
      throw e;
    } finally { s.running = null; }
  }

  /**
   * Log a failed fetch once with reason to the server log (throttled: same text every 10 minutes, different text at the earliest
   * after one minute). No code, no credentials: the messages name neither address nor access code. The log must never disturb.
   * @param {CameraState} s state of the printer
   * @param {any} e error (with detail = line from ffmpeg)
   * @returns {void}
   */
  function logFailure(s, e) {
    const nowMs = now(), raw = `${String((e && e.message) || e)}${e && e.detail ? ` (ffmpeg: ${e.detail})` : ''}`, text = cutText(raw, MESSAGE_MAX);
    if (nowMs - s.loggedAt < (text === s.logged ? LOG_SAME_MS : LOG_NEW_MS) && s.loggedAt) return;
    s.logged = text; s.loggedAt = nowMs;
    try { log(`Kamera: ${s.name}: ${text}`); } catch { /* the log must not disturb the fetch */ }
  }

  /**
   * State per printer for status and diagnosis (without addresses).
   * @returns {Record<string, any>[]}
   */
  const status = () => [...printerState.values()].map((s) => ({
    id: s.id, bambu: s.bambu, printer: s.name, ok: s.ok, shared: s.shared, consecutive_errors: s.failures, rejected: s.rejected,
    pause_s: Math.max(0, Math.ceil((s.pausedUntil - now()) / SECOND_MS)), last_error: s.lastError,
    last_error_ago_s: s.lastErrorAt ? Math.round((now() - s.lastErrorAt) / SECOND_MS) : null, live_tip: s.liveTip,
  }));
  const LIVEVIEW_TIP = 'Am Drucker „LAN-Liveview“ einschalten (Einstellungen › Netzwerk). ';
  /**
   * What to do. If the error already names the LAN liveview itself, only the button follows.
   * @param {boolean} bambu camera of a Bambu printer
   * @param {string} error text of the last error
   * @param {boolean} [liveTip] Creality K2: hint to the live page on the printer
   * @returns {string}
   */
  const tip = (bambu, error, liveTip = false) => {
    if (liveTip) return `${LIVE_TIP_TEXT} Danach hier „Zurücksetzen“.`;
    if (!bambu) return 'Adresse und Anbindung der Kamera prüfen, dann „Zurücksetzen“.';
    return `${/LAN-Liveview/.test(error) ? '' : LIVEVIEW_TIP}Läuft der Drucker ohne Kamera: „Zurücksetzen“.`;
  };
  /**
   * Lines for More › Status: printers whose last camera error is younger than ERROR_AGE_MS. hash leads to the printer card in the
   * settings (printer card), where "test camera" is located.
   * @returns {{ id: number|null, name: string, text: string, hash: string }[]}
   */
  const statusLines = () => status().filter((k) => k.consecutive_errors > 0 && k.last_error_ago_s != null && k.last_error_ago_s * SECOND_MS < ERROR_AGE_MS)
    .map((k) => ({ id: k.id, name: `Kamera ${k.printer}`, hash: k.id ? `#settings?g=printer&printer=${k.id}` : '#settings?g=printer',
      text: `${k.consecutive_errors} Fehler in Folge${k.pause_s ? `, Pause noch ${k.pause_s} s` : ''} · ${k.last_error}. ${tip(k.bambu, k.last_error, k.live_tip)}` }));
  /**
   * Clear error counter and pause of a printer (without id: of all printers). The last image stays.
   * @param {number} [id] printer ID
   * @returns {number} number of printers reset
   */
  function reset(id) {
    let n = 0;
    for (const s of printerState.values()) {
      if (id != null && s.id !== id) continue;
      s.failures = 0; s.pausedUntil = 0; s.lastError = ''; s.lastErrorAt = 0; n++;
    }
    return n;
  }
  return { image, status, statusLines, reset };
}

/** Shared gate of the app: once per process, settings set afterwards (cameraGateSettings). */
let settingsRead = () => ({});
/** Set the settings source of the shared gate (at start). @param {() => Record<string, any>} fn @returns {void} */
export function cameraGateSettings(fn) { settingsRead = fn; }
export const cameraGate = createCameraGate({ getSettings: () => settingsRead() });
