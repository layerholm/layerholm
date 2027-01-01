// Shared building blocks of the printer connections over HTTP (Moonraker, OctoPrint, PrusaLink):
// build the address, requests with timeout (API key or digest login), polling loop with reconnecting,
// raw state in Bambu format (so job detection, notifications and the live view keep running unchanged),
// fetch the print file and store it as a slim .gcode file.
// Credentials stay on the server here – they never appear in error messages or raw data.
import { monoMs, NO_STAMP } from '../../util/clock.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { summarize, messageLimit } from '../printer-state.js';
import { createSlimmer, isBgcode, bgcodeToText } from '../../printing/gcode-meta.js';
import { createWasteScanner, wasteCommentLine } from '../../printing/waste-gcode.js';
import { httpBelongs } from '../printer-listener.js'; // diagnosis listens along (read only)
import { readWithLimit, numberOrNull } from '../../util/util.js';
import { missingFields, PRINTER_UNREACHABLE_HINT } from '../printer-types.js';
import { cutText } from '../../../shared/cut-text.js';
import { plainError } from '../../util/plain-error.js';
export { readWithLimit };

const MAX_REDIRECT_HOPS = 3;
const LOOPBACK_RE = /^(localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[::1\]|0\.0\.0\.0)$/i; // addresses of this computer
// IPv4 in IPv6 (URL writes "::ffff:127.0.0.1" as "[::ffff:7f00:1]"): last 32 bits as two hex groups
const V4_IN_V6_RE = /^\[::(?:ffff:(?:0:)?)?([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/i;
const V4_IN_V6_LOOPBACK_HIGH = 0x7f; // first byte 127
const BYTE_BITS = 8;

/**
 * Does a host name (as URL.hostname returns it) point to this machine? Spellings like "localhost.",
 * "drucker.localhost", "[::]" and IPv4-in-IPv6 ("[::ffff:7f00:1]") count too.
 * @param {string} hostname
 * @returns {boolean}
 */
export function isLoopback(hostname) {
  const h = String(hostname).toLowerCase().replace(/\.$/, '');
  if (LOOPBACK_RE.test(h) || h === '[::]' || h.endsWith('.localhost')) return true;
  const m = h.match(V4_IN_V6_RE);
  return !!m && (parseInt(m[1], 16) >> BYTE_BITS === V4_IN_V6_LOOPBACK_HIGH || parseInt(`${m[1]}${m[2]}`, 16) === 0);
}
const REJECTED_RETRY_MS = 3600 * 1000;   // wrong credentials: don't keep trying
const MAX_BACKOFF_MS = 5 * 60 * 1000;
const MAX_BACKOFF_STEPS = 7;
/** at most this many slots (MMU, toolchanger, CFS) – real devices have up to about 24; more only comes from a faked printer
 *  (10 million reported MMU gates cost 600 MB unchecked, test of 2026-12-01) */
export const MAX_SLOTS = 32;
const SLOTS_PER_UNIT = 4;                // like a Bambu AMS
const BGCODE_READ_LIMIT = 64 * 1024 * 1024; // metadata and images are at the front
const DEFAULT_MAX_DOWNLOAD_BYTES = 600 * 1024 * 1024;
const BGCODE_MAGIC_BYTES = 4;
const DEFAULT_TIMEOUT_MS = 8000;         // timeout per request to the printer
const DEFAULT_INTERVAL_MS = 3000;        // polling interval of the loop
const FINISHED_PERCENT = 99;             // from this progress on an aborted print counts as finished

/**
 * Credentials of a printer: API key or user/password (HTTP digest).
 * @typedef {{ apiKey?: string, user?: string, pass?: string }} PrinterAuth
 */
/**
 * State that poll() of a connection delivers (translated into Bambu format by toRaw).
 * @typedef {object} PrinterState
 * @property {string} [state]            IDLE, PREPARE, RUNNING, PAUSE, FINISH, FAILED
 * @property {number|null} [percent]
 * @property {number|null} [remaining_min]
 * @property {string} [file]
 * @property {string|null} [job_id]
 * @property {number|null} [started_s]   start time in seconds since 1970
 * @property {number|null} [layer]
 * @property {number|null} [total_layers]
 * @property {{ cur: number|null, tgt: number|null }|null} [nozzle]
 * @property {{ cur: number|null, tgt: number|null }|null} [bed]
 * @property {number|null} [chamber]
 * @property {Array<{ id: number, cur: number|null, tgt: number|null }>} [nozzles] two nozzles (Raise3D): id 1 = left, 0 = right; otherwise nozzle applies
 * @property {Array<{ name: string, cur: number|null, tgt: number|null }>} [heaters] further heaters (more nozzles, heater_generic):
 *   not shown as nozzles, but they block switching off and count for the heating warning
 * @property {boolean} [partial]         the connection cannot tell whether there are more nozzles (PrusaLink): state never complete
 * @property {number|null} [nozzle_diameter] nozzle diameter in mm
 * @property {number[]} [filament_used_g] planned consumption per colour in g (Creality metadata)
 * @property {string[]} [filament_colors] matching colours (#rrggbb)
 * @property {string|null} [error]
 * @property {boolean} [unreachable]     the server in between answers, the printer behind it does not (OctoPrint): the state proves nothing
 * @property {boolean} [unsure]          the printer used a word the adapter does not know
 * @property {boolean} [done]            after the print: ran through completely?
 * @property {'FINISH'|'FAILED'|null} [result] how the printer itself says the last print ended (Moonraker history)
 * @property {boolean} [fresh_idle]      printer freshly idle – do not hold on to an old print end
 * @property {Array<{ type?: string, color?: string, name?: string }|null>} [slots]
 * @property {number|null} [slot_now]
 * @property {boolean} [proof_only] "idle" proves no end, only the printer's own "finished" or "stopped" does (Elegoo, Flashforge)
 * @property {'cfs'|'mmu'|'tools'} [slot_kind] what the slots are (Creality CFS, Happy Hare MMU, toolchanger)
 */
/**
 * Spool or filament at the printer.
 * @typedef {{ type?: string, color?: string, name?: string, remain_len?: number, none?: boolean }} SpoolInfo none = no holder for one
 */

/**
 * "192.168.1.20", "drucker.local:7125" or "http(s)://host[:port][/path]" → base URL without trailing /.
 * @param {string|null|undefined} ip
 * @param {number} [defPort] default port if none is given (only for http)
 * @returns {string|null}
 */
export function baseUrl(ip, defPort) {
  let s = String(ip || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  const u = new URL(s);
  if (!u.port && defPort && u.protocol === 'http:' && defPort !== 80) u.port = String(defPort);
  return `${u.origin}${u.pathname.replace(/(?<!\/)\/+$/, '')}`;
}

/**
 * Returns MD5 as hex.
 * @param {string} text
 * @returns {string} MD5 als Hex
 */
const md5 = (text) => crypto.createHash('md5').update(text).digest('hex');

/**
 * HTTP digest (PrusaLink): answer to the "WWW-Authenticate: Digest …" challenge.
 * @param {string} chal content of the WWW-Authenticate header
 * @param {{ user: string, pass: string, method: string, uri: string, nc: number }} request
 * @returns {string} value for the Authorization header
 */
function digestHeader(chal, { user, pass, method, uri, nc }) {
  const p = Object.fromEntries([...chal.matchAll(/(?<!\w)(\w+)=(?:"([^"]*)"|([^,\s]+))/g)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3]]));
  const ha1 = md5(`${user}:${p.realm}:${pass}`), ha2 = md5(`${method}:${uri}`);
  const qop = p.qop ? p.qop.split(',').map((x) => x.trim()).find((x) => x === 'auth') : null;
  const cnonce = crypto.randomBytes(8).toString('hex'), ncs = String(nc).padStart(8, '0');
  const resp = qop ? md5(`${ha1}:${p.nonce}:${ncs}:${cnonce}:${qop}:${ha2}`) : md5(`${ha1}:${p.nonce}:${ha2}`);
  const opaquePart = p.opaque ? `, opaque="${p.opaque}"` : '';
  const qopPart = qop ? `, qop=${qop}, nc=${ncs}, cnonce="${cnonce}"` : '';
  const algorithmPart = p.algorithm ? `, algorithm=${p.algorithm}` : '';
  return `Digest username="${user}", realm="${p.realm}", nonce="${p.nonce}", uri="${uri}", response="${resp}"`
    + opaquePart + qopPart + algorithmPart;
}

/** Discard the response body so that the connection is freed. @param {Response} r @returns {Promise<void>|undefined} */
const discardBody = (r) => r.body?.cancel().catch(() => {}); // error on cancelling does not matter: the response is not needed

/** largest JSON answer of a printer (test run 5, A2-08: a 400 MB answer was otherwise read in completely) */
const MAX_ANSWER_BYTES = 16 * 1024 * 1024;
/**
 * Evaluate the response: login error (e.auth), otherwise JSON or the raw response.
 * @param {Response} r
 * @param {PrinterAuth} auth
 * @param {boolean} raw true: return the Response unchanged
 * @returns {Promise<any>}
 */
async function parseResponse(r, auth, raw) {
  if (r.status === 401 || r.status === 403) {
    await discardBody(r);
    throw Object.assign(new Error(auth.user ? 'Anmeldung abgelehnt (Benutzer/Passwort prüfen)' : 'Zugriff verweigert (API-Key prüfen)'), { auth: true });
  }
  if (raw) return r;
  if (r.status === 204) return null;
  if (!r.ok) { const e = Object.assign(new Error(`HTTP ${r.status}`), { status: r.status }); await discardBody(r); throw e; }
  const t = (await readWithLimit(r, MAX_ANSWER_BYTES, 'Antwort des Druckers')).toString('utf8');
  try { return t ? JSON.parse(t) : null; } catch { throw new Error('Antwort ist kein JSON. Richtige Schnittstelle gewählt?'); }
}

/**
 * Digest state per printer: the printer's last challenge and the counter of the answers to it.
 * @typedef {{ challenge: string|null, count: number }} DigestState
 */

/**
 * Headers of a request. Credentials only to the printer itself – not to foreign addresses
 * that it reports e.g. as a camera link.
 * @param {string} target target URL of this request
 * @param {string} base base URL of the printer
 * @param {PrinterAuth} auth
 * @param {string} method
 * @param {string} accept
 * @param {DigestState} digest
 * @returns {Record<string, string>}
 */
function authHeaders(target, base, auth, method, accept, digest) {
  const headers = { Accept: accept };
  const same = new URL(target).origin === new URL(base).origin;
  if (auth.apiKey && same) headers['X-Api-Key'] = auth.apiKey;
  if (auth.user && digest.challenge && same) {
    const uri = new URL(target).pathname + new URL(target).search;
    headers.Authorization = digestHeader(digest.challenge, { user: auth.user, pass: auth.pass || '', method, uri, nc: ++digest.count });
  }
  return headers;
}

/**
 * Is the address at the printer itself? Only http(s); compares the host name or IP, not the port
 * (Moonraker camera and Mainsail/Fluidd run on the same printer on port 80).
 * @param {string} url address to check
 * @param {string} base base URL of the printer
 * @returns {boolean}
 */
export function isOnPrinter(url, base) {
  try {
    const u = new URL(url), b = new URL(base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
     // printer on this machine itself: only exactly this address including port – otherwise other services of the server would be reached
    if (isLoopback(b.hostname)) return u.origin === b.origin;
     if (isLoopback(u.hostname)) return false; // other name for this machine (localhost., ::ffff:127.0.0.1 …)
    return u.hostname.toLowerCase() === b.hostname.toLowerCase();
  } catch { return false; }
}

/**
 * We follow redirects ourselves (at most 3), but only at the printer itself: a redirect to another
 * machine is rejected (no detour of the app into the network via a manipulated printer).
 * To another port without key and without password.
 * (fetch with redirect "follow" would send own headers like X-Api-Key along to the new address.)
 * @param {string} url
 * @param {string} base
 * @param {PrinterAuth} auth
 * @param {{ method: string, timeout: number, accept: string }} options
 * @param {DigestState} digest
 * @returns {Promise<Response>}
 */
async function fetchFollowingRedirects(url, base, auth, { method, timeout, accept }, digest) {
  let target = url;
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const headers = authHeaders(target, base, auth, method, accept, digest);
    const res = await fetch(target, { method, headers, signal: AbortSignal.timeout(timeout), redirect: 'manual' });
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!loc || hop === MAX_REDIRECT_HOPS) return res;
    await discardBody(res);
    target = new URL(loc, target).toString();
    if (!isOnPrinter(target, base)) throw new Error('Weiterleitung auf einen anderen Rechner abgelehnt');
  }
  throw new Error('Zu viele Weiterleitungen');
}

/**
 * HTTP client for a printer: auth = { apiKey } or { user, pass } (digest).
 * @param {() => string|null} getBase Basis-URL
 * @param {() => (PrinterAuth|null)} getAuth
 * @returns {{ request: (p: string, options?: { method?: string, timeout?: number, raw?: boolean, accept?: string }) => Promise<any> }}
 */
export function httpClient(getBase, getAuth) {
  /** @type {DigestState} */ const digest = { challenge: null, count: 0 };
  /** Request to the printer (p = path or full URL). @type {(p: string, options?: { method?: string, timeout?: number, raw?: boolean, accept?: string }) => Promise<any>} */
  async function request(p, { method = 'GET', timeout = DEFAULT_TIMEOUT_MS, raw = false, accept = 'application/json' } = {}) {
    const base = getBase();
    if (!base) throw new Error('Adresse fehlt');
    const url = /^https?:\/\//i.test(p) ? p : `${base}${p.startsWith('/') ? '' : '/'}${p}`;
    const auth = getAuth() || {};
    /** One attempt with an understandable network error message. @returns {Promise<Response>} */
    const go = () => fetchFollowingRedirects(url, base, auth, { method, timeout, accept }, digest).catch((e) => { throw netError(e, base); });
    let r = await go();
    // Digest: first answer 401 with challenge → once more with an answer to it
    const challenge = r.status === 401 && auth.user ? r.headers.get('www-authenticate') || '' : '';
    if (/^digest/i.test(challenge)) {
      digest.challenge = challenge;
      digest.count = 0;
      r = await go();
    }
    // Hook point for the diagnosis (lib/printers/printer-listener.js): only passes the read answer on, changes nothing
    return parseResponse(r, auth, raw).then((answer) => httpBelongs(base, p, answer));
  }
  return { request };
}

/** Time limit for a camera image via the printer interface (ms) */
const CAMERA_TIME_LIMIT_MS = 10000;
/** smaller answers are no real camera image (bytes) */
const MIN_CAMERA_IMAGE_BYTES = 500;

/**
 * Fetch a camera image from an absolute address (Moonraker, OctoPrint) – only at the printer itself: a reported or
 * entered foreign address would be a detour of the app into the network.
 * @param {ReturnType<typeof httpClient>} http HTTP client of the printer
 * @param {string} url absolute image address
 * @param {string} base base URL of the printer
 * @returns {Promise<Buffer>} image
 * @throws {Error} address not at the printer, HTTP error, image too large or no image
 */
export async function cameraImageFromPrinter(http, url, base) {
  if (!isOnPrinter(url, base)) throw new Error('Kamera: Adresse liegt nicht am Drucker');
  const r = await http.request(url, { raw: true, timeout: CAMERA_TIME_LIMIT_MS, accept: 'image/*' });
  if (!r.ok) throw new Error(`Kamera: HTTP ${r.status}`);
  const img = await readWithLimit(r);
  if (img.length < MIN_CAMERA_IMAGE_BYTES) throw new Error('Kamera: kein Bild');
  return img;
}

// codes of node and of its fetch (undici)
const NO_ANSWER = new Set(['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT']);
const NO_WAY = new Set(['EHOSTUNREACH', 'ENETUNREACH', 'EHOSTDOWN', 'ENOTFOUND', 'EAI_AGAIN']);
export const CUT_OFF = new Set(['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET']);
/** Translate a network error into an understandable message (without credentials). @param {any} e @param {string} base @returns {Error} */
export function netError(e, base) {
  const host = (() => { try { return new URL(base).host; } catch { return base; } })();
  const c = (e && e.cause && e.cause.code) || e.code || '';
  if (e.name === 'TimeoutError' || NO_ANSWER.has(c)) return new Error(`${host} antwortet nicht`);
  if (c === 'ECONNREFUSED') return new Error(`${host} lehnt die Verbindung ab (Drucker aus oder falscher Port?)`);
  if (NO_WAY.has(c)) return new Error(`${host} nicht erreichbar. ${PRINTER_UNREACHABLE_HINT}`);
  if (CUT_OFF.has(c)) return new Error(`${host} hat die Verbindung beendet (Drucker startet gerade oder falscher Port?)`);
  return new Error(plainError(`${host}: ${(e.cause && e.cause.message) || e.message}`));
}

const ACTIVE_STATES = new Set(['PREPARE', 'RUNNING', 'PAUSE']);
const STATE_FILE_EXT = /\.(b?gcode|gco|g)$/i;
/** Job name from the file path: without folder and without G-code extension. @param {string|null|undefined} file @returns {string} */
const jobBase = (file) => String(file || '').split('/').pop().replace(STATE_FILE_EXT, '').trim();

/** "#ff8800" → "FF8800FF" (Bambu colour format with opacity), otherwise empty. @param {string|null|undefined} color @returns {string} */
const hex8 = (color) => { const m = String(color || '').match(/^#?([0-9a-f]{6})/i); return m ? `${m[1].toUpperCase()}FF` : ''; };

/**
 * Several slots (MMU, toolchanger, Creality CFS – feature "multi_slot"): like Bambu AMS with 4 slots each,
 * so that slot number = unit*4 + slot and the app's AMS assignment keeps working unchanged.
 * @param {Array<SpoolInfo|null>} slots
 * @param {number|null|undefined} slotNow active slot
 * @param {string} [kind] 'cfs', 'mmu' or 'tools'; the app names the units it creates after it
 * @returns {{ ams: Array<{ id: string, tray: object[] }>, tray_now: string }}
 */
function amsFromSlots(slots, slotNow, kind) {
  const units = [];
  slots.slice(0, MAX_SLOTS).forEach((x, i) => {
    const u = Math.floor(i / SLOTS_PER_UNIT);
    if (!units[u]) units[u] = { id: String(u), tray: [], ...(kind ? { slot_kind: kind } : {}) };
    units[u].tray.push({ id: String(i % SLOTS_PER_UNIT), tray_type: (x && x.type) || '', tray_color: hex8(x && x.color), tray_sub_brands: (x && x.name) || '',
      ...(x && Number(x.remain_len) > 0 ? { remain_len: x.remain_len } : {}) });
  });
  return { ams: units, tray_now: slotNow != null && slotNow >= 0 ? String(slotNow) : '255' };
}

const PACK_ACTUAL_MAX = 0xfffe, PACK_TARGET_MAX = 0x7ffe, PACK_TARGET_FACTOR = 0x10000; // target << 16 | actual, like Bambu's H2 models
/**
 * Pack actual and target into one number (target << 16 | actual); without actual nothing.
 * @param {number|null} cur
 * @param {number|null} tgt
 * @returns {number|undefined}
 */
const packTemp = (cur, tgt) => (cur == null ? undefined
  : Math.min(PACK_ACTUAL_MAX, Math.max(0, Math.round(cur))) + Math.min(PACK_TARGET_MAX, Math.max(0, Math.round(tgt || 0))) * PACK_TARGET_FACTOR);

/** A nozzle for device.extruder.info; without a current value the packed number cannot carry the target, it goes beside it. @param {any} n */
const nozzleInfo = (n) => ({ id: n.id, temp: packTemp(n.cur, n.tgt), ...(n.cur == null && n.tgt != null ? { target: n.tgt } : {}) });
/**
 * Build the raw state in the format of the Bambu messages.
 * @param {string} iface interface (moonraker, octoprint …)
 * @param {PrinterState} s
 * @param {SpoolInfo|null} spool spool at the printer (from the app) or filament from the file
 * @returns {{ print: object, _iface: string, _error: string|null, _unreachable: boolean }}
 */
function toRaw(iface, s, spool) {
  /** @type {Record<string, any>} */
  const p = {
    gcode_state: s.state || 'IDLE',
    mc_percent: s.percent != null ? Math.max(0, Math.min(100, Math.round(s.percent))) : null,
    mc_remaining_time: s.remaining_min != null ? Math.max(0, Math.round(s.remaining_min)) : null,
    subtask_name: s.file ? jobBase(s.file) : '', gcode_file: s.file || '',
    layer_num: s.layer ?? null, total_layer_num: s.total_layers ?? null,
    nozzle_temper: s.nozzle ? s.nozzle.cur : null, nozzle_target_temper: s.nozzle ? s.nozzle.tgt : null,
    bed_temper: s.bed ? s.bed.cur : null, bed_target_temper: s.bed ? s.bed.tgt : null,
    chamber_temper: s.chamber ?? null, hms: [], ...(s.unsure && { state_unsure: true }), // unknown word of the printer: no command is blocked
  };
  if (Array.isArray(s.nozzles) && s.nozzles.length > 1) p.device = { extruder: { info: s.nozzles.map(nozzleInfo) } };
  addHeaters(p, s);
  if (s.nozzle_diameter) p.nozzle_diameter = s.nozzle_diameter;
  if (s.filament_used_g) { p.filament_used_g = s.filament_used_g; if (s.filament_colors) p.filament_colors = s.filament_colors; }
  if (s.job_id) p.task_id = String(s.job_id);
  if (s.started_s) p.gcode_start_time = String(Math.round(s.started_s));
  // no AMS: a "Spule am Drucker" as external slot (id 254); loaded as soon as something is known
  const sp = spool || {};
  if (!sp.none) p.vt_tray = { id: '254', tray_type: sp.type || '', tray_color: hex8(sp.color), tray_sub_brands: sp.name || '' };
  p.ams = { tray_now: sp.type ? '254' : '255' };
  if (Array.isArray(s.slots) && s.slots.length > 1) p.ams = amsFromSlots(s.slots, s.slot_now, s.slot_kind);
  return { print: p, _iface: iface, _error: s.error || null, _unreachable: !!s.unreachable };
}

/**
 * One temperature reading: a value or a target alone is kept, the missing one stays null (never made up); null without both.
 * @param {unknown} cur current temperature
 * @param {unknown} tgt target temperature
 * @returns {{ cur: number|null, tgt: number|null }|null}
 */
export function tempReading(cur, tgt) {
  const c = numberOrNull(cur), t = numberOrNull(tgt);
  return c === null && t === null ? null : { cur: c === null ? null : Math.round(c * 10) / 10, tgt: t };
}

/** progress of a print that ran to its end */
const FULL_PERCENT = 100;
/** Heaters besides the first nozzle and the bed; cut off or partly seen ones make the state incomplete. @param {Record<string, any>} p @param {any} s */
function addHeaters(p, s) {
  const more = s.heaters || [];
  if (more.length) p.extra_heaters = more.slice(0, MAX_SLOTS);
  if (s.partial || more.length > MAX_SLOTS) p.heaters_partial = true;
}

/**
 * Polling loop with status like the Bambu connection (off, connecting, connected, error, rejected).
 * poll() delivers the state s (see toRaw); hold: after the end FINISH/FAILED stays until the next print.
 * @param {{ iface: string, getConfig: () => object, configured: (cfg: object) => boolean, poll: () => Promise<object>,
 *   onReport?: Function, getSpool?: Function, intervalMs?: number, log?: Console }} options
 * @returns {{ start: () => void, stop: () => void, restart: () => void, raw: () => object, live: () => object }}
 */
export function createPoller({ iface, getConfig, configured, poll, onReport, getSpool, intervalMs = DEFAULT_INTERVAL_MS, log = console }) {
  let timer = null, stopped = true, failN = 0, gen = 0;
  const live = { status: 'off', error: null, since: null, last_msg_at: null, since_mono: NO_STAMP, msg_mono: NO_STAMP, raw: toRaw(iface, {}, null) };
  /** Set the connection status; "since" only on a real change. @param {string} status @param {string|null} [error] @returns {void} */
  const set = (status, error = null) => {
    if (live.status !== status || live.error !== error) { live.since = new Date().toISOString(); live.since_mono = monoMs(); }
    live.status = status; live.error = error;
  };
  let last = { active: false, percent: /** @type {number|null} */ (0), file: '', job_id: null, started_s: null, end: null, lost: false };
  /** The connection was away since the last reading that showed a print or its end. */
  let gap = false;
  /** Stop the loop; gen++ invalidates running queries. @returns {void} */
  function stop() { stopped = true; gen++; clearTimeout(timer); timer = null; }
  /** (Re)start the loop if switched on and set up. @returns {void} */
  function start() {
    stop();
    const cfg = getConfig();
    if (!cfg.enabled) return set('off');
    if (!configured(cfg)) return set('off', missingFields(iface, cfg) || 'Adresse und Zugangsdaten eintragen');
    stopped = false; failN = 0; gap = true;
    set('connecting');
    tick(gen);
  }
  /**
   * A query without progress (PrusaLink drops the job on STOPPED, Creality may leave printProgress out) keeps the last known value of
   * the same print: otherwise the job would end at 0 % and book 0 g.
   * @param {PrinterState} s
   * @param {boolean} isEnd
   * @returns {void}
   */
  function keepPercent(s, isEnd) {
    if (s.percent != null) return;
    const running = ACTIVE_STATES.has(s.state || '') && last.active && (!s.file || !last.file || s.file === last.file);
    if (running) s.percent = last.percent;
    else if (isEnd && (last.active || last.end || last.lost)) s.percent = s.state === 'FINISH' ? FULL_PERCENT : last.percent;
  }
  /**
   * Detect the end if the interface reports "idle" right after the print (OctoPrint, PrusaLink):
   * then FINISH/FAILED of the last print stays (s is adjusted for that).
   * @param {PrinterState} s
   * @returns {void}
   */
  function holdJobEnd(s) {
    const isEnd = s.state === 'FINISH' || s.state === 'FAILED';
    keepPercent(s, isEnd);
    if (s.unreachable) gap = true;
    if (ACTIVE_STATES.has(s.state)) {
      last = { active: true, percent: s.percent ?? null, file: s.file, job_id: s.job_id, started_s: s.started_s, end: null, lost: false };
      gap = false;
    } else if (isEnd) { takeEnd(s); gap = false; }
    else if (last.active) endSilently(s);
    if (!ACTIVE_STATES.has(s.state) && !isEnd && last.end && !s.fresh_idle) {
      const percent = last.end === 'FINISH' ? 100 : last.percent;
      Object.assign(s, { state: last.end, file: last.file, job_id: last.job_id, started_s: last.started_s, percent });
    }
  }
  /**
   * "Idle" right after a print. Without a gap the progress tells how it ended. After a lost connection only the printer's own word counts
   * (history, finished job); otherwise no end is made up and the job is closed as not seen (lib/printing/job-resume.js).
   * @param {PrinterState} s
   * @returns {void}
   */
  function endSilently(s) {
    const ran = s.done ?? ((last.percent || 0) >= FINISHED_PERCENT);
    const named = s.result || (s.done === true ? 'FINISH' : null);
    const end = gap || s.proof_only ? named : s.result || (ran ? 'FINISH' : 'FAILED');
    // a server that cannot reach its printer proves nothing: keep waiting
    if (end || !s.unreachable) last = { ...last, active: false, end, lost: !end };
  }
  /** Remember an end. That of another file than the one seen running keeps nothing of that print. @param {PrinterState} s @returns {void} */
  function takeEnd(s) {
    const other = !!s.file && !!last.file && s.file !== last.file;
    const own = other ? { job_id: s.job_id, started_s: s.started_s, percent: s.percent ?? null } : {};
    last = { ...last, ...own, active: false, end: /** @type {string} */ (s.state), file: s.file || last.file };
  }
  /** Adopt state, build raw data and report on. @param {PrinterState} s @returns {void} */
  function report(s) {
    let spool = null;
    try { spool = getSpool ? getSpool(s) : null; } catch { spool = null; } // it also works without a spool
    // same limits as for Bambu and Creality (texts 16 KB, lists, depth, whole 1 MB): a faked printer
    // would otherwise push several MB per query into the printer state, which the UI and notifications carry on
    const limited = messageLimit(toRaw(iface, s, spool));
    if (!limited) { set('error', 'Meldung des Druckers zu groß, verworfen'); return; }
    live.raw = /** @type {ReturnType<typeof toRaw>} */ (limited.notice);
    live.last_msg_at = new Date().toISOString();
    live.msg_mono = monoMs();
    set('connected', live.raw._error || null);
    if (onReport) { try { onReport(live.raw); } catch (e) { log.error('Drucker-Meldung:', e); } }
  }
  /**
   * Record the error; returns the wait time until the next attempt.
   * @param {any} e
   * @returns {number} Millisekunden
   */
  function onPollError(e) {
    failN++;
    gap = true;
    if (e.auth) { set('rejected', e.message); return REJECTED_RETRY_MS; }
    set('error', e.message);
    return Math.min(intervalMs * 2 ** Math.min(failN, MAX_BACKOFF_STEPS), MAX_BACKOFF_MS);
  }
  /**
   * One query; schedules the next one while this generation applies.
   * @param {number} g generation at start
   * @returns {Promise<void>}
   */
  async function tick(g) {
    if (stopped || g !== gen) return;
    let next = intervalMs;
    try {
      const s = await poll();
      if (g !== gen) return;
      failN = 0;
      holdJobEnd(s);
      report(s);
    } catch (e) {
      if (g !== gen) return;
      next = onPollError(e);
    }
    if (!stopped && g === gen) timer = setTimeout(() => tick(g), next);
  }
  return {
    start, stop,
    restart() { start(); },
    raw() { return live.raw; },
    /**
   * State for the UI: set up/active, interface, connection status including error, and the summarized last query.
     * @returns {Record<string, any>} live state
     */
    live() {
      const cfg = getConfig();
      return {
        configured: configured(cfg), enabled: !!cfg.enabled, iface,
        status: live.status, error: live.error, since: live.since, last_msg_at: live.last_msg_at,
        since_mono: live.since_mono, msg_mono: live.msg_mono, ...summarize(live.raw),
      };
    },
  };
}

/**
 * Free file name “Name.gcode”, “Name (1).gcode” … in dir.
 * @param {string} dir
 * @param {string} displayName
 * @returns {string} full path
 */
function freeGcodePath(dir, displayName) {
  const clean = cutText(`${jobBase(displayName) || 'Druck'}`.replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, ''), 150) || 'Druck';
  let local = path.join(dir, `${clean}.gcode`);
  for (let i = 1; fs.existsSync(local); i++) local = path.join(dir, `${clean} (${i}).gcode`);
  return local;
}

/**
 * Collects a downloaded print file piece by piece: text G-code is slimmed right away,
 * binary G-code (.bgcode) is collected only up to BGCODE_READ_LIMIT. The first 4 bytes decide whether it is binary.
 * add() reports: 'more' (start not yet recognized), 'check' (check size), 'stop' (enough read).
 * @returns {{ add: (chunk: Buffer) => 'more'|'check'|'stop', finish: () => string, readonly size: number }}
 */
function createDownloadSink(waste = false) {
  const scanner = waste ? createWasteScanner() : null; // the moves are only here, the slim file keeps none
  const slim = createSlimmer(undefined, scanner?.line);
  const head = [];
  let size = 0, binary = null, bin = [];
  /** Collect the start until the first bytes show whether binary. @param {Buffer} chunk @returns {void} */
  function sniffStart(chunk) {
    head.push(chunk);
    const start = Buffer.concat(head);
    if (start.length < BGCODE_MAGIC_BYTES) return;
    binary = isBgcode(start);
    if (binary) bin = [start]; else slim.push(start);
  }
  /** Take in a piece. @param {Buffer} chunk @returns {'more'|'check'|'stop'} */
  function add(chunk) {
    size += chunk.length;
    if (binary === null) { sniffStart(chunk); return 'more'; }
    if (!binary) { slim.push(chunk); return 'check'; }
    bin.push(chunk);
    return size > BGCODE_READ_LIMIT ? 'stop' : 'check';
  }
  /** Return what was collected as slim G-code text. @returns {string} */
  function finish() {
    if (binary === null && head.length) slim.push(Buffer.concat(head));
    if (binary) return bgcodeToText(Buffer.concat(bin));
    const text = slim.end(), shares = wasteCommentLine(scanner?.shares() ?? null);
    return shares ? `${text}${shares}\n` : text;
  }
  return { add, finish, get size() { return size; } };
}

/**
 * Download the print file and store it as a slim .gcode file (only slicer comments) in dir.
 * @param {Response} resp
 * @param {string} displayName
 * @param {string} dir
 * @param {{ maxBytes?: number, waste?: boolean }} [options] waste: also count flush and prime tower from the moves
 * @returns {Promise<string>} file name
 */
export async function downloadSlim(resp, displayName, dir, { maxBytes = DEFAULT_MAX_DOWNLOAD_BYTES, waste = false } = {}) {
  if (!resp.ok) { await resp.body?.cancel().catch(() => {}); throw new Error(`Datei holen: HTTP ${resp.status}`); } // abort errors don't matter
  const sink = createDownloadSink(waste);
  for await (const chunk of resp.body) {
    const step = sink.add(Buffer.from(chunk));
    if (step === 'stop') break;
    if (step === 'check' && sink.size > maxBytes) throw new Error('Druckdatei zu groß');
  }
  const local = freeGcodePath(dir, displayName);
  fs.writeFileSync(local, sink.finish());
  return path.basename(local);
}

/** File path for URLs: encode segments individually. @param {string|null|undefined} p @returns {string} */
export const encPath = (p) => String(p || '').replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
