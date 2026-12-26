// Creality K1 / K1C / K1 Max / K2 Plus / Hi on the home network – without root, read only.
// The original firmware sends its state as JSON over a WebSocket on port 9999 (this is how Creality Print talks
// to the printer too). We only listen; the printer asks via "heart_beat" whether we are still there → answer "ok".
// Fields (community docs, slightly different depending on firmware): state 0 ready, 1 printing, 2 done, 3 error, 4 cancelled,
// 5 paused; printProgress (%), printLeftTime (s), printJobTime (s), printFileName, nozzleTemp/targetNozzleTemp,
// bedTemp0/targetBedTemp0, boxTemp, layer/TotalLayer, err.errcode. K2 with CFS: boxsInfo.materialBoxs[].materials[].
// Camera: MJPEG at http://<ip>:8080/?action=snapshot (K1 series; K2 only WebRTC → then no image).
// Fetching the print file is not possible without root – the app then books by the data in the printer state.
import { monoMs } from '../../util/clock.js';
import { createPoller, readWithLimit, tempReading } from './common.js';
import { liveOnlyOr, liveVideoUrl, recordLiveProbe, isK2Family } from './camera-live.js';
import { rawReport, keyPrinter } from '../printer-listener.js'; // diagnosis listens along (read only)
import { PRINTER_TYPES } from '../printer-types.js';
import { sleep, numberOrNull } from '../../util/util.js';
import { limitedWebSocket } from '../../http/ws-frame.js';
import { jsonLimited, PROTOTYPE_KEY } from '../../http/json-limits.js';

const STATE = { 0: 'IDLE', 1: 'RUNNING', 2: 'FINISH', 3: 'FAILED', 4: 'FAILED', 5: 'PAUSE' };
const WS_PORT = PRINTER_TYPES.creality.port;
const CAMERA_PORT = 8080;
const CAMERA_TIMEOUT_MS = 8000;
const MIN_IMAGE_BYTES = 500;     // smaller answers are no real camera image
const STALE_MS = 30000;          // this long without data the connection counts as silent
const WAIT_STEPS = 10;           // wait for first data: 10 × 400 ms
const WAIT_STEP_MS = 400;
const RESEND_AT_STEP = 4;        // after 4 steps request the state once more
const WS_CONNECTING = 0, WS_OPEN = 1;
const REQUEST_STATUS = JSON.stringify({ method: 'get', params: { ReqPrinterPara: 1 } });
const FORBIDDEN_KEYS = PROTOTYPE_KEY;
// Limits against a device that answers at the printer IP (port 9999 without login, test run 6, A2-21: 120 MB message
// accepted, 8 × 100 MB with new keys → 1.2 GB). Real messages are a few KB.
const MESSAGE_MAX = 1024 * 1024;
const VALUE_MAX = 128 * 1024;
const KEY_MAX = 300;
/** own small WebSocket client: rejects oversized frames already at the header (the built-in one buffers them completely first) */
const LimitedWebSocket = limitedWebSocket(MESSAGE_MAX);
/** Host name from "192.168.1.5", "printer:9999" or a URL. @param {string|null|undefined} ip @returns {string} */
const hostOf = (ip) => {
  const s = String(ip || '').trim();
  if (!s) return '';
  try { return new URL(/^[a-z]+:\/\//i.test(s) ? s : `http://${s}`).hostname; } catch { return s.split(/[:/]/, 1)[0]; }
};
/** Send without a closing socket throwing an error. @param {WebSocket} sock @param {string} data @returns {void} */
const sendQuietly = (sock, data) => { try { sock.send(data); } catch { /* socket is closing right now – the next query reconnects */ } };

/**
 * Bring the printer's state fields into a uniform shape (see toRaw in common.js).
 * @param {Record<string, any>} s collected state from the WebSocket messages
 * @returns {import('./common.js').PrinterState}
 */
function statusFromState(s) {
  const st = STATE[numberOrNull(s.state)] || 'IDLE';
  const active = st !== 'IDLE';
  const file = active ? String(s.printFileName || '').split('/').pop() : '';
  const left = numberOrNull(s.printLeftTime), job = numberOrNull(s.printJobTime);
  const err = s.err && numberOrNull(s.err.errcode) ? `Creality-Fehler ${s.err.errcode}${s.err.key ? ` (${s.err.key})` : ''}` : null;
  return {
    state: st, percent: numberOrNull(s.printProgress), remaining_min: left != null ? left / 60 : null, file,
    job_id: active && file && s.printStartTime ? `c${s.printStartTime}` : null,
    started_s: active && job ? Date.now() / 1000 - job : null,
    layer: numberOrNull(s.layer), total_layers: numberOrNull(s.TotalLayer),
    nozzle: tempReading(s.nozzleTemp, s.targetNozzleTemp),
    bed: tempReading(s.bedTemp0, s.targetBedTemp0),
    chamber: numberOrNull(s.boxTemp), error: err,
  };
}

/**
 * Creality K1/K2 via the WebSocket of the original firmware (read only).
 * @param {{ getConfig: () => object, onReport?: Function, getSpool?: Function, feat?: (name: string) => boolean,
 *   log?: Console, WebSocketImpl?: new (url: string) => any }} deps WebSocketImpl: default: the limited client (lib/http/ws-frame.js)
 * @returns {object} connection (start, stop, restart, live, raw, fetchFile, snapshot)
 */
export function createCreality({ getConfig, onReport, getSpool, feat, log = console, WebSocketImpl = LimitedWebSocket }) {
  /** @type {Record<string, any>} */
  let state = {};
  let ws = null, wsHost = '', lastAt = -Infinity, opened = false;
  /** Close the WebSocket and forget it. @returns {void} */
  function close() { try { ws && ws.close(); } catch { /* already closed */ } ws = null; opened = false; }

  /**
   * Adopt changed fields into the state (the printer sends only changes) – without dangerous names, without huge values,
   * at most KEY_MAX different fields.
   * @param {Record<string, unknown>} j
   * @returns {void}
   */
  function adopt(j) {
    for (const [k, v] of Object.entries(j)) {
      if (FORBIDDEN_KEYS.has(k) || (!(k in state) && Object.keys(state).length >= KEY_MAX)) continue;
      // bounded copy instead of a JSON.stringify estimate: that threw on deeply nested JSON and stopped the server (A8c-01)
      const w = jsonLimited(v, { textMax: VALUE_MAX, totalMax: VALUE_MAX });
      if (w && w.value !== undefined) state[k] = w.value;
    }
  }
  /**
   * Message from the printer: answer the heartbeat, otherwise adopt changed fields into the state.
   * @param {WebSocket} sock socket the message comes from
   * @param {MessageEvent} ev
   * @returns {void}
   */
  function onSocketMessage(sock, ev) {
    if (ws !== sock) return;
    const size = typeof ev.data === 'string' ? ev.data.length : (ev.data?.byteLength ?? ev.data?.size ?? 0);
    if (size > MESSAGE_MAX) { log.warn?.(`Creality: Meldung zu groß (${size} Byte). Verbindung getrennt`); close(); return; }
    const t = typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8');
    if (/heart_beat/i.test(t)) { sendQuietly(sock, 'ok'); return; }
    let j;
    try { j = JSON.parse(t); } catch { return; } // no JSON – ignore
    if (!j || typeof j !== 'object' || Array.isArray(j)) return;
    // an error in a printer message must never stop the server (event callback without surrounding try)
    try { adopt(j); } catch (e) { log.warn?.(`Creality: Meldung übersprungen: ${/** @type {Error} */ (e).message}`); return; }
    lastAt = monoMs();
  }
  /**
   * Open the socket. Handlers belong to exactly this socket: a close/message of the old one arriving later
   * (after restart/IP change) must not tear down the new one or write into its state.
   * @param {string} host
   * @returns {void}
   */
  function openSocket(host) {
    const sock = new WebSocketImpl(`ws://${host}:${WS_PORT}`);
    ws = sock;
    sock.onopen = () => { if (ws !== sock) return; opened = true; sendQuietly(sock, REQUEST_STATUS); };
    sock.onmessage = (ev) => onSocketMessage(sock, ev);
    sock.onclose = () => { if (ws === sock) { ws = null; opened = false; } };
    sock.onerror = () => { /* onclose follows */ };
  }
  /** Make sure the connection goes to the configured address (reconnect on address change). @returns {string} host name */
  function ensure() {
    const host = hostOf(getConfig().ip);
    if (!host) throw new Error('Adresse fehlt');
    if (ws && wsHost === host && (ws.readyState === WS_CONNECTING || ws.readyState === WS_OPEN)) return host;
    close();
    if (!WebSocketImpl) throw new Error('WebSocket fehlt (Node 24 oder neuer nötig)');
    wsHost = host; state = {}; lastAt = -Infinity;
    openSocket(host);
    return host;
  }
  /** CFS (K2): slots from boxsInfo, only with more than one slot. @returns {{ slots?: object[], slot_now?: null, slot_kind?: string }} */
  function cfsSlots() {
    if (feat && !feat('multi_slot')) return {};
    const boxes = state.boxsInfo && Array.isArray(state.boxsInfo.materialBoxs) ? state.boxsInfo.materialBoxs : [];
    const slots = boxes.filter((b) => Number(b.type) !== 1) // 1 = single spool on the printer, not a CFS slot
      .flatMap((b) => (Array.isArray(b.materials) ? b.materials : []))
      .map((mt) => ({ type: mt.type || '', color: String(mt.color || '').replace(/^#?0?([0-9a-f]{6}).*$/i, '#$1'), name: mt.name || '' }));
    return slots.length > 1 ? { slots, slot_now: null, slot_kind: 'cfs' } : {};
  }
  /**
   * Wait for the first data (or ask again after radio silence); if nothing comes, close the connection and report an error.
   * @param {string} host
   * @returns {Promise<void>}
   */
  async function waitForData(host) {
    for (let i = 0; i < WAIT_STEPS && monoMs() - lastAt > STALE_MS; i++) {
      if (i === RESEND_AT_STEP && opened && ws) sendQuietly(ws, REQUEST_STATUS);
      await sleep(WAIT_STEP_MS);
    }
    if (monoMs() - lastAt <= STALE_MS) return;
    const what = opened;
    close();
    throw new Error(what ? `${host} sendet keine Daten auf Port 9999` : `${host}:9999 nicht erreichbar (Creality K1/K2 an? im selben Netz?)`);
  }
  /** Deliver the current state (for the polling loop). @returns {Promise<object>} */
  async function poll() {
    const host = ensure();
    await waitForData(host);
    return { ...statusFromState(state), ...cfsSlots() };
  }
  /**
   * Report the camera check to the diagnosis listener (key: printer ID).
   * @param {string} _base base URL (only for the shared shape with Moonraker)
   * @param {string} path source in the recording
   * @param {any} answer data
   * @returns {void}
   */
  function report(_base, path, answer) { rawReport(keyPrinter(/** @type {Record<string, any>} */ (getConfig()).id), path, answer); }
  /** Model, name and host name of the printer (for the K2 family). @returns {(string|null|undefined)[]} */
  const hints = () => { const c = /** @type {Record<string, any>} */ (getConfig()); return [c.model, c.name, state.model, state.hostname]; };
  const poller = createPoller({ iface: 'creality', getConfig, configured: isConfigured, poll, onReport, log, getSpool: () => getSpool?.() || null });
  return {
    ...poller,
    stop() { poller.stop(); close(); },
    restart() { close(); poller.restart(); },
    /** stored state (only for tests: check limits) @returns {Record<string, unknown>} */
    _state() { return state; },
    async fetchFile(job) { throw new Error(`Druckdatei „${job && job.name}“: bei Creality ohne Root nicht abrufbar`); },
    /**
     * Fetches a camera image from the printer's MJPEG service (K1). The K2 sends only live video (WebRTC): then a LiveOnlyError.
     * @returns {Promise<Buffer>} JPEG
     */
    async snapshot() {
      const host = hostOf(getConfig().ip);
      try { return await stillImage(host); } catch (e) { throw await liveOnlyOr(e, `http://${host}`, hints()); }
    },
    /**
     * Camera check for the diagnosis recording: port 8000 (status, length, marker, script paths), without address and page content.
     * @returns {void}
     */
    rediscover() {
      const host = hostOf(/** @type {Record<string, any>} */ (getConfig()).ip), base = `http://${host}`;
      if (!host) return;
      liveVideoUrl(base, hints()).then((u) => report(base, 'camera/check', { kind: u ? 'webrtc' : 'none', k2_family: isK2Family(hints()) }))
        .then(() => recordLiveProbe(base, report)).catch(() => {}); // the check must never disturb the recording
    },
  };
}
/**
 * Still image from the MJPEG service (port 8080).
 * @param {string} host host name or IP
 * @returns {Promise<Buffer>} JPEG
 */
async function stillImage(host) {
  let r;
  try {
    r = await fetch(`http://${host}:${CAMERA_PORT}/?action=snapshot`, { signal: AbortSignal.timeout(CAMERA_TIMEOUT_MS), redirect: 'error' });
  } catch { throw new Error('Kamera: kein MJPEG-Bild'); }
  if (!r.ok) throw new Error(`Kamera: HTTP ${r.status}`);
  const img = await readWithLimit(r);
  if (img.length < MIN_IMAGE_BYTES) throw new Error('Kamera: kein Bild');
  return img;
}
/**
 * Returns true if an IP address is entered.
 * @param {{ ip?: string }} c printer settings
 * @returns {boolean} true if an IP address is entered
 */
export const isConfigured = (c) => !!hostOf(c.ip);
