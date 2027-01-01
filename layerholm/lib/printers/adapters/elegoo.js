// Elegoo Centauri Carbon on the home network, read only. BETA: never checked on a real device.
// Protocol SDCP V3 (WebSocket ws://<ip>:3030/websocket), no login. Sources:
//   https://github.com/cbd-tech/SDCP-Smart-Device-Control-Protocol-V3.0.0 (envelope, Cmd 0, Status, CurrentStatus)
//   https://github.com/mbelsis/ElegooBridge/blob/main/docs/FINDINGS.md (Centauri Carbon: status numbers, ticks in seconds, 60 s timeout)
//   https://raw.githubusercontent.com/bjan/pycentauri/main/docs/PROTOCOL.md (field names, frame on connect, unknown commands crash the printer)
// We send exactly two things: the text "ping" and Cmd 0 (ask for the status). Never add another command: unknown ones can crash
// the firmware. The printer says who it is (MainboardID) in its own messages; until then we cannot ask it anything.
// Not read: the CANVAS colours (no public description of the answer) and the camera.
import crypto from 'node:crypto';
import { monoMs } from '../../util/clock.js';
import { createPoller, tempReading, baseUrl } from './common.js';
import { rawReport, keyPrinter } from '../printer-listener.js'; // diagnosis listens along (read only)
import { PRINTER_TYPES } from '../printer-types.js';
import { sleep, numberOrNull } from '../../util/util.js';
import { cutText } from '../../../shared/cut-text.js';
import { limitedWebSocket } from '../../http/ws-frame.js';
import { jsonLimited } from '../../http/json-limits.js';

/** real messages are about 1 KB */
const MESSAGE_MAX = 256 * 1024;
/** what one message may bring into a diagnosis recording (characters, levels, list entries) */
const TEXT_MAX = 500, DEPTH_MAX = 6, LIST_MAX = 40, TOTAL_MAX = 32 * 1024;
const DIAGNOSIS_LIMITS = { textMax: TEXT_MAX, depthMax: DEPTH_MAX, listMax: LIST_MAX, totalMax: TOTAL_MAX };
const NAME_MAX = 300;
const LimitedSocket = limitedWebSocket(MESSAGE_MAX);
/** ping and repeated question (the printer drops a silent client after about 60 s), silence limit, waiting for the first status */
const PING_MS = 20000, ASK_MS = 25000, STALE_MS = 60000, WAIT_MS = 400, WAIT_STEPS = 12;
const TIMES = Object.freeze({ pingMs: PING_MS, askMs: ASK_MS, staleMs: STALE_MS, waitMs: WAIT_MS, waitSteps: WAIT_STEPS });
/** PrintInfo.Status → state of the app. 14 (error) was never seen on a device and counts as unknown. */
const STATE = new Map(Object.entries({ IDLE: '0', PREPARE: '1 10 15 16 18 20 21', PAUSE: '5 6 7', FAILED: '8', FINISH: '9', RUNNING: '13' })
  .flatMap(([state, codes]) => codes.split(' ').map((code) => [Number(code), state])));
const CODE_IDLE = 0;
const CURRENT_PRINTING = 1;
const SOCKET_OPEN = 1; // readyState: 0 opening, 1 open
const ACTIVE = new Set(['PREPARE', 'RUNNING', 'PAUSE']);
const ENDED = new Set(['FINISH', 'FAILED']);
const MAX_PRINT_S = 30 * 24 * 3600; // a longer "total" would not be in seconds (the resin description says milliseconds)
const S_PER_MIN = 60;
const PERCENT_FULL = 100;
const MS_PER_S = 1000;
const REQUEST_ID_BYTES = 16;
const MAINBOARD_ID = /^[0-9a-f]{8,40}$/i;
/** fields that identify the device or the network; left out of the diagnosis recording */
const PRIVATE_KEY = /(id|ip|mac|url|topic|sn)$|^(machine|brand)?name$/i;

/** Percent from the field or from the two counters. @param {any} info @returns {number|null} */
function percentOf(info) {
  const given = numberOrNull(info.Progress), now = numberOrNull(info.CurrentTicks), all = numberOrNull(info.TotalTicks) ?? 0;
  if (given !== null) return given;
  return now !== null && all > 0 && all <= MAX_PRINT_S ? (now / all) * PERCENT_FULL : null;
}

/** State from the two status numbers; an unknown one never ends a print. @param {any} st @param {string} before @returns {{ state: string, unsure?: true }} */
function stateOf(st, before) {
  const current = [].concat(st.CurrentStatus ?? []).map(Number), code = numberOrNull(st.PrintInfo && st.PrintInfo.Status);
  const busy = current.includes(CURRENT_PRINTING);
  if (code === CODE_IDLE && busy) return { state: 'PREPARE' };
  if (code !== null && STATE.has(code)) return { state: /** @type {string} */ (STATE.get(code)) };
  if (!busy) return { state: 'IDLE', unsure: true };
  return { state: ACTIVE.has(before) ? before : 'RUNNING', unsure: true };
}

/** Time fields of a running print. @param {any} info @returns {{ remaining_min: number|null, started_s: number|null }} */
function timesOf(info) {
  const now = numberOrNull(info.CurrentTicks), all = numberOrNull(info.TotalTicks) ?? 0;
  const ok = now !== null && now >= 0 && now <= MAX_PRINT_S;
  return { remaining_min: ok && all > 0 && all <= MAX_PRINT_S && all >= now ? (all - now) / S_PER_MIN : null,
    started_s: ok && now > 0 ? Date.now() / MS_PER_S - now : null };
}

/**
 * Status of the printer in the shape of the app. memo keeps file, layers and progress of the running print, because the printer
 * clears them when the print ends.
 * @param {any} st the "Status" object of a message
 * @param {{ state: string, file: string, percent: number|null, total: number|null }} memo changed by this function
 * @returns {import('./common.js').PrinterState}
 */
export function elegooState(st, memo) {
  const info = st.PrintInfo && typeof st.PrintInfo === 'object' ? st.PrintInfo : {};
  let { state, unsure } = stateOf(st, memo.state);
  const name = cutText(String(info.Filename || '').split('/').pop(), NAME_MAX);
  if (state === 'PREPARE' && !name && !ACTIVE.has(memo.state)) state = 'IDLE'; // the printer names the file a little later
  const active = ACTIVE.has(state), ended = ENDED.has(state);
  if (active) Object.assign(memo, { file: name || memo.file, percent: percentOf(info), total: numberOrNull(info.TotalLayer) });
  memo.state = state;
  const file = active || ended ? name || memo.file : '';
  const percent = state === 'FINISH' ? PERCENT_FULL : state === 'FAILED' ? memo.percent : active ? memo.percent : null;
  const error = numberOrNull(info.ErrorNumber);
  return {
    state, unsure, percent, file, proof_only: true, ...(active ? timesOf(info) : { remaining_min: null, started_s: null }),
    layer: numberOrNull(info.CurrentLayer), total_layers: numberOrNull(info.TotalLayer) || (file ? memo.total : null),
    nozzle: tempReading(st.TempOfNozzle, st.TempTargetNozzle), bed: tempReading(st.TempOfHotbed, st.TempTargetHotbed),
    chamber: numberOrNull(st.TempOfBox), error: error ? `Elegoo meldet Fehler Nr. ${error}` : null,
  };
}

/** Copy for the diagnosis recording without everything that identifies device or network. @param {any} v @returns {any} */
export function withoutIds(v) {
  if (Array.isArray(v)) return v.map(withoutIds);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !PRIVATE_KEY.test(k)).map(([k, x]) => [k, withoutIds(x)]));
}

/** Message as object, or null. @param {string} text @returns {any} */
function parsed(text) {
  try {
    const j = JSON.parse(text);
    return j && typeof j === 'object' && !Array.isArray(j) ? j : null;
  } catch { return null; }
}

/** The request for the current status (Cmd 0, the only command this app knows). @param {string} id MainboardID @returns {string} */
const askStatus = (id) => JSON.stringify({ Id: id, Topic: `sdcp/request/${id}`, Data: { Cmd: 0, Data: {}, RequestID: crypto.randomBytes(REQUEST_ID_BYTES).toString('hex'),
  MainboardID: id, TimeStamp: Math.floor(Date.now() / MS_PER_S), From: 1 } });

/**
 * The WebSocket to one printer: keeps it open, remembers the last status and sends nothing but "ping" and Cmd 0.
 * @param {{ WebSocketImpl: new (url: string) => any, times: typeof TIMES, record: (m: any) => void }} deps
 * @returns {{ ensure: (url: string) => void, keepAlive: () => void, close: () => void, seen: () => { status: any, at: number, opened: boolean } }}
 */
function createLink({ WebSocketImpl, times, record }) {
  let /** @type {any} */ sock = null, /** @type {any} */ status = null;
  let url = '', id = '', at = -Infinity, pinged = -Infinity, asked = -Infinity, opened = false;
  /** @param {string} text @returns {void} */
  const send = (text) => { try { sock.send(text); } catch { /* closing right now: the next query reconnects */ } };
  /** Ping and ask again when due. @returns {void} */
  function keepAlive() {
    if (!sock || !opened) return;
    if (monoMs() - pinged >= times.pingMs) { pinged = monoMs(); send('ping'); }
    if (id && monoMs() - asked >= times.askMs) { asked = monoMs(); send(askStatus(id)); }
  }
  /** Take in one message. @param {string} text @returns {void} */
  function take(text) {
    const m = parsed(text);
    if (!m) return; // "pong" and broken text
    const board = String(m.MainboardID || m.Data?.MainboardID || '');
    if (!id && MAINBOARD_ID.test(board)) { id = board; keepAlive(); }
    const st = m.Status || m.Data?.Status;
    if (st && typeof st === 'object' && !Array.isArray(st)) { status = st; at = monoMs(); }
    record(m);
  }
  /** Close and forget. @returns {void} */
  function close() {
    const old = sock;
    sock = null; status = null; id = ''; at = -Infinity; pinged = -Infinity; asked = -Infinity; opened = false;
    try { old?.close(); } catch { /* already closed */ }
  }
  /** Open the socket unless one to this address is open or opening. @param {string} wanted @returns {void} */
  function ensure(wanted) {
    if (sock && url === wanted && sock.readyState <= SOCKET_OPEN) return;
    close();
    const own = new WebSocketImpl(wanted);
    sock = own; url = wanted;
    /** Say hello and ask. @returns {void} */
    own.onopen = () => { if (sock !== own) return; opened = true; keepAlive(); };
    /** @param {{ data: unknown }} ev message from the printer */
    own.onmessage = (ev) => {
      // an error in a printer message must never stop the server (callback without a surrounding try)
      try { if (sock === own && typeof ev.data === 'string') take(ev.data); } catch { /* message skipped */ }
    };
    /** Forget a closed socket, so the next query opens a new one. @returns {void} */
    own.onclose = () => { if (sock === own) { sock = null; status = null; opened = false; } };
    /** The close event does the work. @returns {void} */
    own.onerror = () => { /* onclose follows */ };
  }
  /** What arrived last. @returns {{ status: any, at: number, opened: boolean }} */
  const seen = () => ({ status, at, opened });
  return { ensure, keepAlive, close, seen };
}

/** Address of the status socket. @param {string|undefined} ip @returns {string|null} */
function socketUrl(ip) {
  const base = baseUrl(ip, PRINTER_TYPES.elegoo.port);
  return base ? `ws://${new URL(base).host}/websocket` : null;
}

/**
 * Elegoo Centauri Carbon connection (read only).
 * @param {{ getConfig: () => object, onReport?: Function, getSpool?: Function, feat?: (k: string) => boolean, log?: Console,
 *   WebSocketImpl?: new (url: string) => any, times?: Partial<typeof TIMES>, intervalMs?: number }} deps
 * @returns {object} connection (start, stop, restart, live, raw, fetchFile, snapshot)
 */
export function createElegoo({ getConfig, onReport, getSpool, feat, log = console, WebSocketImpl = LimitedSocket, times: given, intervalMs }) {
  const times = { ...TIMES, ...given };
  const memo = { state: 'IDLE', file: '', percent: /** @type {number|null} */ (null), total: /** @type {number|null} */ (null) };
  /** Settings; with the feature switched off the connection stays off. @returns {Record<string, any>} */
  function cfgRead() {
    const c = /** @type {Record<string, any>} */ (getConfig());
    return feat && !feat('elegoo') ? { ...c, enabled: false } : c;
  }
  /** Hand a message to a running diagnosis recording. @param {any} m @returns {void} */
  function record(m) {
    const limited = jsonLimited(withoutIds(m), DIAGNOSIS_LIMITS);
    if (limited) rawReport(keyPrinter(cfgRead().id), 'websocket', limited.value);
  }
  const link = createLink({ WebSocketImpl, times, record });
  /** Current state for the polling loop. @returns {Promise<object>} */
  async function poll() {
    const url = socketUrl(cfgRead().ip);
    if (!url) throw new Error('Adresse fehlt');
    link.ensure(url);
    link.keepAlive();
    for (let i = 0; i < times.waitSteps && monoMs() - link.seen().at > times.staleMs; i++) await sleep(times.waitMs);
    const { status, at, opened } = link.seen();
    if (status && monoMs() - at <= times.staleMs) return elegooState(status, memo);
    const host = new URL(url).host;
    if (!opened) { link.close(); throw new Error(`${host} nicht erreichbar (Drucker an und im selben Netz?)`); }
    if (status) link.close(); // silent for too long: connect again
    throw new Error(`${host} sendet noch keinen Stand. Im Leerlauf oder beim Drucken meldet er sich von selbst`);
  }
  const poller = createPoller({ iface: 'elegoo', getConfig: cfgRead, configured: isConfigured, poll, onReport, log, intervalMs,
    getSpool: () => getSpool?.() || null });
  return {
    ...poller,
    /** Stop polling and close the socket. @returns {void} */
    stop() { poller.stop(); link.close(); },
    /** Connect anew. @returns {void} */
    restart() { link.close(); poller.restart(); },
    /** The app fetches no print file for this type (read only). @param {{ name?: string }} job @returns {Promise<string>} */
    async fetchFile(job) { throw new Error(`Druckdatei „${job && job.name}“: bei Elegoo nicht abrufbar (Layerholm liest nur den Stand)`); },
    /** No camera over this connection. @returns {Promise<Buffer>} */
    async snapshot() { throw new Error('Keine Kamera über die Elegoo-Anbindung (Zusatzkamera mit Einzelbild-Adresse eintragen)'); },
  };
}

/** Returns true if an address is entered. @param {{ ip?: string }} c @returns {boolean} */
export const isConfigured = (c) => !!String(c.ip || '').trim();
