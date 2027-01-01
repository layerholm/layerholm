// Flashforge Adventurer 5M / 5M Pro / AD5X on the home network, read only. BETA: never checked on a real device.
// Local HTTP interface on port 8898: POST /detail {serialNumber, checkCode} → {code, message, detail}. The printer needs "LAN-only mode".
// Sources:
//   https://github.com/Parallel-7/flashforge-api-docs/wiki/HTTP-REST-API (request, answer codes, fields, seconds, progress 0..1)
//   https://github.com/Parallel-7/flashforge-api-docs/wiki/State-Machines (status words)
//   https://raw.githubusercontent.com/JMcCumberIO/flashforge_adventurer5m/main/CLAUDE.md (second user of the same request on a 5M)
//   https://github.com/Parallel-7/flashforge-api-docs/wiki/AD5X-IFS-Material-Station and, with a real answer of the sister model
//   Creator 5 Pro, https://github.com/danm1989/spoolio-orcaslicer/issues/25 (matlStationInfo: the four slots)
// /detail is the only request. The control routes of the printer are never called.
import { createPoller, readWithLimit, tempReading, baseUrl, netError } from './common.js';
import { rawReport, keyPrinter } from '../printer-listener.js'; // diagnosis listens along (read only)
import { PRINTER_TYPES, PRINTER_UNREACHABLE_HINT } from '../printer-types.js';
import { numberOrNull } from '../../util/util.js';
import { cutText } from '../../../shared/cut-text.js';
import { jsonLimited } from '../../http/json-limits.js';

const TIMEOUT_MS = 8000;
/** real answers are about 2 KB */
const MAX_ANSWER_BYTES = 256 * 1024;
/** what one answer may bring into a diagnosis recording (characters, levels, list entries) */
const TEXT_MAX = 500, DEPTH_MAX = 6, LIST_MAX = 40, TOTAL_MAX = 32 * 1024;
const DIAGNOSIS_LIMITS = { textMax: TEXT_MAX, depthMax: DEPTH_MAX, listMax: LIST_MAX, totalMax: TOTAL_MAX };
/** fields of /detail that say who and where the printer is; left out of the diagnosis recording */
const PRIVATE = new Set(['name', 'location', 'ipAddr', 'macAddr', 'flashRegisterCode', 'polarRegisterCode', 'cameraStreamUrl', 'printFileThumbUrl']);
/** status words → state of the app; everything else keeps the state seen before ("canceling" also shows up while pausing) */
const STATE = new Map(Object.entries({ IDLE: 'ready idle', PREPARE: 'heating', RUNNING: 'printing building', PAUSE: 'pause paused pausing',
  FINISH: 'completed building_completed', FAILED: 'cancel' }).flatMap(([state, words]) => words.split(' ').map((word) => [word, state])));
const ACTIVE = new Set(['PREPARE', 'RUNNING', 'PAUSE']);
const ENDED = new Set(['FINISH', 'FAILED']);
const ANSWER_OK = 0, ANSWER_DENIED = 1, ANSWER_LAN_OFF = -2;
const PERCENT_FULL = 100;
const S_PER_MIN = 60;
const MS_PER_S = 1000;
const NAME_MAX = 300;
const SLOT_COUNT = 4;

/** State from the status word; an unknown or passing word never ends a print. @param {string} word @param {string} before */
function stateOf(word, before) {
  const known = STATE.get(word);
  if (known) return { state: /** @type {string} */ (known) };
  if (word === 'error') return { state: ACTIVE.has(before) ? 'PAUSE' : 'IDLE', failed: true };
  return { state: ACTIVE.has(before) ? before : 'IDLE', unsure: true };
}

/** The colour slots of the AD5X material station, in slot order. @param {any} station detail.matlStationInfo */
function slotsOf(station) {
  const list = station && Array.isArray(station.slotInfos) ? station.slotInfos : [];
  if (!list.length) return {};
  /** @type {Array<{ type: string, color: string }|null>} */
  const slots = Array(SLOT_COUNT).fill(null);
  for (const s of list) {
    const i = numberOrNull(s && s.slotId);
    if (i !== null && i >= 1 && i <= SLOT_COUNT && s.hasFilament === true) {
      slots[i - 1] = { type: String(s.materialName || ''), color: String(s.materialColor || '') };
    }
  }
  const now = numberOrNull(station.currentSlot);
  return { slots, slot_now: now !== null && now >= 1 && now <= SLOT_COUNT ? now - 1 : null, slot_kind: 'mmu' };
}

/** Temperatures; the 5M series prints with the "right" extruder and reports no chamber (fixed 0). @param {any} d */
function tempsOf(d) {
  const chamber = numberOrNull(d.chamberTemp);
  return { nozzle: tempReading(d.rightTemp, d.rightTargetTemp), bed: tempReading(d.platTemp, d.platTargetTemp), chamber: chamber || null };
}

/** Time fields: only a running print counts down (the firmware freezes the value otherwise). @param {any} d @param {string} state */
function timesOf(d, state) {
  const left = numberOrNull(d.estimatedTime), done = numberOrNull(d.printDuration);
  return { remaining_min: state === 'RUNNING' && left !== null && left > 0 ? left / S_PER_MIN : null,
    started_s: ACTIVE.has(state) && done !== null && done > 0 ? Date.now() / MS_PER_S - done : null };
}

/**
 * Answer of /detail in the shape of the app. memo keeps name and progress of the running print, because the printer sets
 * the progress back to 0 when it is done.
 * @param {any} d the "detail" object
 * @param {{ state: string, file: string, percent: number|null }} memo changed by this function
 * @returns {import('./common.js').PrinterState}
 */
export function flashforgeState(d, memo) {
  const word = cutText(String(d.status || '').toLowerCase(), NAME_MAX);
  const { state, unsure, failed } = stateOf(word, memo.state);
  const name = cutText(String(d.printFileName || '').split('/').pop(), NAME_MAX);
  const ratio = numberOrNull(d.printProgress);
  const percent = ratio !== null && ratio >= 0 && ratio <= 1 ? ratio * PERCENT_FULL : null;
  if (ACTIVE.has(state)) Object.assign(memo, { file: name || memo.file, percent: percent ?? memo.percent });
  memo.state = state;
  const shown = ACTIVE.has(state) || ENDED.has(state);
  const code = cutText(String(d.errorCode || ''), NAME_MAX);
  return {
    state, unsure, proof_only: true, file: shown ? name || memo.file : '',
    percent: state === 'FINISH' ? PERCENT_FULL : shown ? memo.percent : null,
    layer: numberOrNull(d.printLayer), total_layers: numberOrNull(d.targetPrintLayer), ...timesOf(d, state), ...tempsOf(d),
    error: failed || code ? `Flashforge meldet einen Fehler${code ? ` (${code})` : ''}` : null,
  };
}

/**
 * The one request. Never redirected, limited in size and time.
 * @param {string} base base URL of the printer
 * @param {{ serial?: string, code?: string }} cfg
 * @returns {Promise<any>} parsed answer
 */
async function askDetail(base, cfg) {
  /** @type {Response} */ let r;
  try {
    r = await fetch(`${base}/detail`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS), body: JSON.stringify({ serialNumber: String(cfg.serial || ''), checkCode: String(cfg.code || '') }) });
  } catch (e) { throw netError(e, base); }
  if (!r.ok) {
    await r.body?.cancel().catch(() => {}); // abort errors do not matter: the answer is not read
    throw new Error(`Der Drucker meldet einen Fehler (HTTP ${r.status}). ${PRINTER_UNREACHABLE_HINT}`);
  }
  const body = await readWithLimit(r, MAX_ANSWER_BYTES, 'Antwort des Druckers');
  try { return JSON.parse(body.toString('utf8')); } catch { throw new Error('Antwort ist kein JSON. Richtige Schnittstelle gewählt?'); }
}

/** The "detail" object of an accepted answer. @param {any} answer @returns {any} @throws {Error} auth: serial or code wrong */
function detailOf(answer) {
  const code = answer && answer.code;
  if (code === ANSWER_DENIED) {
    throw Object.assign(new Error('Anmeldung abgelehnt (Seriennummer und Zugangscode am Drucker prüfen)'), { auth: true });
  }
  if (code === ANSWER_LAN_OFF) throw new Error('Der Drucker ist nicht im Modus „Nur LAN“. Bitte am Drucker einschalten');
  if (code !== ANSWER_OK || !answer.detail || typeof answer.detail !== 'object') throw new Error('Der Drucker lehnt die Abfrage ab');
  return answer.detail;
}

/** Copy for the diagnosis recording without the fields that identify printer and home. @param {any} answer */
export function withoutPrivate(answer) {
  const d = answer && answer.detail;
  if (!d || typeof d !== 'object') return { code: answer?.code, message: answer?.message };
  return { code: answer.code, detail: Object.fromEntries(Object.entries(d).filter(([k]) => !PRIVATE.has(k))) };
}

/**
 * Flashforge connection (read only) with polling loop.
 * @param {{ getConfig: () => object, onReport?: Function, getSpool?: Function, feat?: (k: string) => boolean, log?: Console,
 *   intervalMs?: number }} deps
 * @returns {object} connection (start, stop, restart, live, raw, fetchFile, snapshot)
 */
export function createFlashforge({ getConfig, onReport, getSpool, feat, log = console, intervalMs }) {
  const memo = { state: 'IDLE', file: '', percent: /** @type {number|null} */ (null) };
  /** Settings; with the feature switched off the connection stays off. @returns {Record<string, any>} */
  function cfgRead() {
    const c = /** @type {Record<string, any>} */ (getConfig());
    return feat && !feat('flashforge') ? { ...c, enabled: false } : c;
  }
  /** Current state for the polling loop. @returns {Promise<object>} */
  async function poll() {
    const cfg = cfgRead(), base = baseUrl(cfg.ip, PRINTER_TYPES.flashforge.port);
    if (!base) throw new Error('Adresse fehlt');
    const answer = await askDetail(base, cfg);
    const limited = jsonLimited(withoutPrivate(answer), DIAGNOSIS_LIMITS);
    if (limited) rawReport(keyPrinter(cfg.id), '/detail', limited.value);
    const d = detailOf(answer);
    // the colours need no extra switch: the type has its own, and "multi_slot" names Klipper and Creality only
    return { ...flashforgeState(d, memo), ...slotsOf(d.matlStationInfo) };
  }
  const poller = createPoller({ iface: 'flashforge', getConfig: cfgRead, configured: isConfigured, poll, onReport, log, intervalMs,
    getSpool: () => getSpool?.() || null });
  return {
    ...poller,
    /** The app fetches no print file for this type (read only). @param {{ name?: string }} job @returns {Promise<string>} */
    async fetchFile(job) { throw new Error(`Druckdatei „${job && job.name}“: bei Flashforge nicht abrufbar (Layerholm liest nur den Stand)`); },
    /** No camera over this connection. @returns {Promise<Buffer>} */
    async snapshot() { throw new Error('Keine Kamera über die Flashforge-Anbindung (Zusatzkamera mit Einzelbild-Adresse eintragen)'); },
  };
}

/** Returns true if address, serial number and access code are entered. @param {{ ip?: string, serial?: string, code?: string }} c */
export const isConfigured = (c) => !!(String(c.ip || '').trim() && c.serial && c.code);
