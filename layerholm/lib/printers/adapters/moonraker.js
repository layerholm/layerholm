// Klipper via Moonraker (HTTP, default port 7125). Read only here – commands (pause, stop, temperatures) go through
// lib/printers/print-control.js, sending files through lib/printers/print-send.js.
// State every 3 s via /printer/objects/query (print_stats, virtual_sdcard, temperatures), print time and filament
// from the file metadata (/server/files/metadata), job number from the print history, file via /server/files/gcodes/….
// API key (X-Api-Key) only needed if Moonraker demands it (trusted_clients not set).
import { monoMs } from '../../util/clock.js';
import { baseUrl, httpClient, createPoller, downloadSlim, encPath, cameraImageFromPrinter, MAX_SLOTS, tempReading } from './common.js';
import { liveOnlyOr, liveVideoUrl, recordLiveProbe, isK2Family } from './camera-live.js';
import { httpBelongs } from '../printer-listener.js'; // diagnosis listens along (read only)
import { PRINTER_TYPES } from '../printer-types.js';
import { cfsSlots, cfsColor, holdSlot } from './creality-cfs.js';
import { cutText } from '../../../shared/cut-text.js';

const MIN_PERCENT_FOR_ESTIMATE = 2; // below this the extrapolation of the remaining time is too inaccurate
const DEFAULT_PORT = PRINTER_TYPES.moonraker.port;
const HTTP_KLIPPY_GONE = 503;
const RETRY_MS = 60000;             // repeat failed metadata/history queries at most once per minute
const META_CACHE_MAX = 30;          // remember this many files, then clear the cache
const MAX_ERROR_CHARS = 200;        // shorten Klipper error message
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;
/** How a print ended according to Moonraker's history; a lost link to Klipper, a restart of Moonraker and the like prove nothing about the print */
const MS_PER_S = 1000;
const HISTORY_END = { completed: 'FINISH', cancelled: 'FAILED', error: 'FAILED', klippy_shutdown: 'FAILED' };
const STATE = { printing: 'RUNNING', paused: 'PAUSE', complete: 'FINISH', cancelled: 'FAILED', error: 'FAILED', standby: 'IDLE' };

const CFS_OBJECT = /^(box|cfs)$/i;       // Creality K2: object with the CFS slots
const GRAM_FACTOR = 100;     // round grams to two decimals

/** Layer count from a raw value; invalid or negative gives null. @param {unknown} v @returns {number|null} */
const layerNumber = (v) => { const n = Number(v); return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null; };

/**
 * File metadata of the running print from virtual_sdcard.cur_print_data (K1/K2), in case /server/files/metadata delivers nothing.
 * @param {Record<string, any>|undefined} vs
 * @param {string} file
 * @returns {any}
 */
function sdcardMeta(vs, file) {
  const d = vs && vs.cur_print_data;
  const m = d && d.metadata;
  return m && typeof m === 'object' && (!d.filename || d.filename === file) ? m : null;
}
/**
 * Progress in %: the printer's display (display_status.progress, rounded to whole percent on Creality K1/K2 and equal to the
 * display on the device) – as long as it is still 0 or missing, the file position (virtual_sdcard.progress).
 * @param {Record<string, any>|undefined} vs virtual_sdcard
 * @param {Record<string, any>|undefined} ds display_status
 * @returns {number|null}
 */
function progressPercent(vs, ds) {
  /** @param {unknown} v @returns {number|null} */
  const frac = (v) => { const n = Number(v); return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? Math.min(n, 1) : null; };
  const shown = frac(ds && ds.progress), file = frac(vs && vs.progress);
  const p = shown ? shown : file ?? shown;
  return p === null ? null : p * 100;
}
/**
 * Merge metadata from Moonraker and from the running print: if the query lacks a value (e.g. estimated_time), the other one applies.
 * @param {any} fetched /server/files/metadata
 * @param {any} fromSdcard virtual_sdcard.cur_print_data.metadata
 * @returns {any}
 */
function mergeMeta(fetched, fromSdcard) {
  if (!fetched || typeof fetched !== 'object') return fromSdcard || null;
  if (!fromSdcard) return fetched;
  const own = Object.fromEntries(Object.entries(fetched).filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== 0));
  return { ...fromSdcard, ...own };
}
/**
 * Consumption per colour (grams) and colours from the metadata (Creality: filament_used_g, default_filament_colour as lists).
 * @param {any} m
 * @returns {{ filament_used_g?: number[], filament_colors?: string[] }}
 */
function filamentUsage(m) {
  if (!m || !Array.isArray(m.filament_used_g)) return {};
  const g = m.filament_used_g.slice(0, MAX_SLOTS).map((x) => { const n = Number(x); return Number.isFinite(n) && n > 0 ? Math.round(n * GRAM_FACTOR) / GRAM_FACTOR : 0; });
  if (!g.some((x) => x > 0)) return {};
  const colors = Array.isArray(m.default_filament_colour) ? m.default_filament_colour.slice(0, g.length).map(cfsColor) : [];
  return { filament_used_g: g, ...(colors.length ? { filament_colors: colors } : {}) };
}

/**
 * Which multi-slot setups exist? Happy Hare MMU, Creality CFS (object "box") or toolchanger (several extruders).
 * @param {string[]} names object names from /printer/objects/list
 * @returns {{ kind: 'mmu' }|{ kind: 'cfs', name: string }|{ kind: 'tools', extruders: string[] }|null}
 */
function detectMulti(names) {
  /** @param {string} name @returns {number} */
  const number = (name) => Number(name.slice('extruder'.length)) || 0;
  const extruders = names.filter((n) => EXTRUDER_RE.test(n)).sort((a, b) => number(a) - number(b));
  const cfs = names.find((n) => CFS_OBJECT.test(n));
  if (names.includes('mmu')) return { kind: 'mmu' };
  return cfs ? { kind: 'cfs', name: cfs } : extruders.length > 1 ? { kind: 'tools', extruders } : null;
}
const EXTRUDER_RE = /^extruder[0-9]*$/;
const HEATER_GENERIC = 'heater_generic ';
/**
 * Every heater besides the first nozzle and the bed: further extruders and heater_generic (chamber, second bed zone …).
 * @param {string[]} names object names from /printer/objects/list
 * @returns {string[]}
 */
const moreHeaters = (names) => names.filter((n) => (EXTRUDER_RE.test(n) && n !== 'extruder') || n.startsWith(HEATER_GENERIC));

/** Shown name of a further heater. @param {string} name object name @returns {string} */
const heaterName = (name) => (name.startsWith(HEATER_GENERIC) ? `Heizer ${name.slice(HEATER_GENERIC.length)}` : `Düse ${Number(name.slice('extruder'.length)) + 1}`);

/** One temperature object of Klipper. @param {any} o @returns {{ cur: number|null, tgt: number|null }|null} */
const temp = (o) => (o ? tempReading(o.temperature, o.target) : null);

/**
 * The further heaters of a query; one without a value stays in the list, so the state counts as incomplete.
 * @param {string[]} names object names
 * @param {Record<string, any>} status query result
 * @returns {Array<{ name: string, cur: number|null, tgt: number|null }>}
 */
const readHeaters = (names, status) => names.map((n) => {
  const x = temp(status[n]);
  return { name: heaterName(n), cur: x ? x.cur : null, tgt: x ? x.tgt : null };
});

/** Objects asked in every query, each once. @param {string[]} more heaters and chamber sensor @returns {string[]} */
const queriedObjects = (more) => [...new Set(['print_stats', 'virtual_sdcard', 'display_status', 'extruder', 'heater_bed', ...more])];

/** Object subscribed to for the slots. @param {{ kind: string, name?: string }} multi @returns {string} */
const multiObject = (multi) => (multi.kind === 'mmu' ? 'mmu' : multi.kind === 'cfs' ? /** @type {string} */ (multi.name) : 'toolhead');
/**
 * Layer (K1/K2: virtual_sdcard.layer), nozzle diameter and grams per colour for the state.
 * @param {Record<string, any>} st object state
 * @param {Record<string, any>} info print_stats.info
 * @param {any} m file metadata
 * @returns {object}
 */
function stateExtras(st, info, m) {
  const vs = st.virtual_sdcard || {};
  return { layer: info.current_layer ?? layerNumber(vs.layer), total_layers: info.total_layer ?? layerNumber(vs.layer_count) ?? (m ? m.layer_count ?? null : null),
    nozzle_diameter: Number(st.extruder && st.extruder.nozzle_diameter) || null, ...filamentUsage(m) };
}

/**
 * Model and name of the printer (for the K2 family).
 * @param {() => object} getConfig settings of the printer
 * @returns {(string|null|undefined)[]}
 */
function configHints(getConfig) { const c = /** @type {Record<string, any>} */ (getConfig()); return [c.model, c.name]; }

/**
 * Still image: address from the camera list (cuts into the diagnosis), otherwise the default address, only at the printer itself.
 * @param {{ http: any, get: (p: string) => Promise<any>, base: () => string, hints?: () => (string|null|undefined)[] }} c access to the printer
 * @returns {Promise<Buffer>} image
 */
async function stillImage({ http, get, base }) {
  let url = null;
  try {
    const w = await get('/server/webcams/list');
    const found = ((w && w.webcams) || []).find((c) => c.enabled !== false && c.snapshot_url) || null;
    url = found ? found.snapshot_url : null;
  } catch { url = null; } // without camera list: default address
  url = url || '/webcam/?action=snapshot';
  // relative address: at the printer's web server (Mainsail/Fluidd, port 80), not at the Moonraker port
  if (!/^https?:\/\//i.test(url)) { const b = new URL(base()); url = `${b.protocol}//${b.hostname}${url.startsWith('/') ? '' : '/'}${url}`; }
  return cameraImageFromPrinter(http, url, base());
}
/**
 * Camera check for the diagnosis recording: status code and kind (mjpeg, webrtc, none), without address.
 * @param {Parameters<typeof stillImage>[0]} c access to the printer
 * @returns {Promise<void>}
 */
async function cameraCheck(c) {
  let kind = 'mjpeg';
  /** @type {number|null} */
  let status = null;
  const hints = c.hints ? c.hints() : [];
  try { await stillImage(c); } catch (e) {
    status = Number((/HTTP (\d+)/.exec(String(e.message)) || [])[1]) || null;
    kind = (await liveVideoUrl(c.base(), hints)) ? 'webrtc' : 'none';
  }
  httpBelongs(c.base(), 'camera/check', { kind, status, k2_family: isK2Family(hints) });
  await recordLiveProbe(c.base(), httpBelongs); // port 8000: status, length, marker, script paths (no page content)
}

/**
 * The "result" of one GET. Moonraker answers 503 while Klipper is not connected (moonraker/components/klippy_connection.py, "Klippy Host not connected").
 * @param {{ request: (p: string) => Promise<any> }} http client of the printer
 * @param {string} path query
 * @returns {Promise<any>}
 */
async function moonrakerResult(http, path) {
  let r;
  try { r = await http.request(path); } catch (e) {
    if (e.status === HTTP_KLIPPY_GONE) throw Object.assign(new Error('Klipper ist nicht verbunden (Drucker an? Fehler in Mainsail oder Fluidd ansehen)'), { status: e.status });
    throw e;
  }
  return r && 'result' in r ? r.result : r;
}

/**
 * Remaining time in minutes: from the file's estimated print time, otherwise extrapolated from the print duration so far.
 * @param {string} state
 * @param {any} m file metadata
 * @param {number|null} pct progress in %
 * @param {number} printDur print duration so far in s
 * @returns {number|null}
 */
function remainingMinutes(state, m, pct, printDur) {
  if (state !== 'RUNNING' && state !== 'PAUSE') return null;
  if (m && m.estimated_time && pct !== null) return (m.estimated_time * (1 - pct / 100)) / 60;
  if (pct > MIN_PERCENT_FOR_ESTIMATE) return (printDur / (pct / 100) - printDur) / 60;
  return null;
}
/**
 * How the print last seen running ended, according to Moonraker's history: asked once, when the printer no longer shows it.
 * @param {(path: string) => Promise<any>} get Moonraker query
 * @returns {{ end: (state: string, jobId: string|null) => Promise<'FINISH'|'FAILED'|null>, forget: () => void }}
 */
function historyReader(get) {
  let openId = /** @type {string|null} */ (null);
  /** The history's word on the job, null without one. @param {string} id "k" and Moonraker's number @returns {Promise<any>} */
  async function ask(id) {
    const answer = await get(`/server/history/job?uid=${encodeURIComponent(id.slice(1))}`).catch(() => null); // no history: not known
    return HISTORY_END[/** @type {keyof typeof HISTORY_END} */ (answer?.job?.status)] || null;
  }
  return {
    /** Keep the number while the print runs; ask once it is gone. */
    async end(state, jobId) {
      if (state === 'RUNNING' || state === 'PAUSE') openId = jobId || openId;
      const id = state === 'IDLE' ? openId : null;
      if (state !== 'RUNNING' && state !== 'PAUSE') openId = null;
      return id ? ask(id) : null;
    },
    /** Another connection, another printer: its numbers are not ours. */
    forget() { openId = null; },
  };
}
/**
 * Connection to Klipper/Moonraker (read only) with polling loop, file fetch and camera image.
 * @param {{ getConfig: () => object, onReport?: Function, getSpool?: Function, feat?: (name: string) => boolean, log?: Console }} deps
 * @returns {object} connection (start, stop, restart, live, raw, fetchFile, snapshot, meta)
 */
export function createMoonraker({ getConfig, onReport, getSpool, feat, log = console }) {
  const base = () => baseUrl(getConfig().ip, DEFAULT_PORT);
  const http = httpClient(base, () => { const c = getConfig(); return c.code ? { apiKey: c.code } : null; });
  const get = (p) => moonrakerResult(http, p);
  const cam = { http, get, base: () => base() || '', hints: configHints.bind(null, getConfig) };
  let objs = null, metaCache = new Map(), jobIds = new Map(), lastMeta = null, multi = null, chamberName = null, rediscoverAt = 0, heaterNames = /** @type {string[]} */ ([]);
  const cfsMemo = /** @type {{ last: number|null }} */ ({ last: null }); // last reported active CFS slot (holds across the slot change)
  // Several slots: Happy Hare MMU (object "mmu") or toolchanger (extruder, extruder1 …)
  const multiOn = () => !feat || feat('multi_slot');
  /**
   * Slots from the object query: MMU gates or one slot per extruder.
   * @param {Record<string, any>} st object state
   * @returns {{ slots?: object[], slot_now?: number|null, slot_kind?: string }}
   */
  function slotsOf(st) {
    if (!multi || !multiOn()) return {};
    if (multi.kind === 'cfs') return { ...holdSlot(cfsSlots(st[multi.name]), st.print_stats, cfsMemo), slot_kind: 'cfs' };
    if (multi.kind === 'mmu') {
      const m = st.mmu || {};
      const n = Math.min(Number(m.num_gates) || (Array.isArray(m.gate_status) ? m.gate_status.length : 0), MAX_SLOTS); // number from the printer: limit
      if (n < 2) return {};
      const arr = (k) => (Array.isArray(m[k]) ? m[k] : []);
      const slots = Array.from({ length: n }, (_, i) => ({
        type: arr('gate_material')[i] || '', color: arr('gate_color')[i] || '', name: arr('gate_filament_name')[i] || '',
      }));
      const g = Number(m.gate);
      return { slots, slot_now: Number.isInteger(g) && g >= 0 ? g : null, slot_kind: 'mmu' };
    }
    // Toolchanger: one slot per extruder; active extruder from toolhead.extruder
    const active = String((st.toolhead || {}).extruder || 'extruder');
    const slots = multi.extruders.map(() => ({ type: '', color: '' }));
    return { slots, slot_now: Math.max(0, multi.extruders.indexOf(active)), slot_kind: 'tools' };
  }

  // Failed queries: do not remember them (otherwise weight and time would be missing permanently, e.g. if the file was only just
  // uploaded or the printer was briefly gone), but do not ask again every 3 s either – at most once per minute
  const failedAt = new Map(); // key (meta:<file> / job:<file>) → time of the last failure
  const mayRetry = (k) => !failedAt.has(k) || monoMs() - failedAt.get(k) >= RETRY_MS;
  /** File metadata (print time, filament, layers), cached. @param {string} file @returns {Promise<any>} */
  async function meta(file) {
    if (!file) return null;
    if (metaCache.has(file)) return metaCache.get(file);
    if (!mayRetry(`meta:${file}`)) return null;
    let m = null;
    try { m = await get(`/server/files/metadata?filename=${encodeURIComponent(file)}`); } catch { m = null; } // counts as a failure below
    if (!m) { failedAt.set(`meta:${file}`, monoMs()); return null; }
    failedAt.delete(`meta:${file}`);
    if (metaCache.size > META_CACHE_MAX) metaCache.clear();
    metaCache.set(file, m);
    return m;
  }
  /**
   * Job number: last entry of the print history for this file (applies only to the running print – see poll).
   * @param {string} file
   * @returns {Promise<string|null>}
   */
  async function jobId(file) {
    if (jobIds.has(file)) return jobIds.get(file);
    if (!mayRetry(`job:${file}`)) return null;
    let id = null;
    try {
      const h = await get('/server/history/list?limit=1&order=desc');
      const j = h && Array.isArray(h.jobs) ? h.jobs[0] : null;
      if (j && j.filename === file) id = `k${j.job_id}`;
    } catch { id = null; } // counts as a failure below
    if (id) { jobIds.set(file, id); failedAt.delete(`job:${file}`); } else failedAt.set(`job:${file}`, monoMs());
    return id;
  }
  let lastState = null; const history = historyReader(get);
  /** Once per connection: which objects exist (chamber sensor, MMU, several extruders)? @returns {Promise<void>} */
  async function discoverObjects() {
    const l = await get('/printer/objects/list');
    const names = (l && l.objects) || [];
    chamberName = names.find((n) => /^(heater_generic|temperature_sensor|temperature_fan) .*(chamber|kammer)/i.test(n)) || null;
    heaterNames = moreHeaters(names); objs = queriedObjects([...heaterNames, ...(chamberName ? [chamberName] : [])]);
    multi = detectMulti(names);
    if (multi) objs.push(multiObject(multi));
    if (!names.includes('extruder')) rediscoverAt = 1; // list still incomplete (Klipper starting): ask again, or a heater stays unseen
  }
  const SHOWS_JOB = ['RUNNING', 'PAUSE', 'FINISH', 'FAILED'];

  /**
   * New print start (also the same file once more): forget the old job number and retry failures –
   * otherwise the second print of the same file would hang on the first job.
   * @param {string} state
   * @param {string} file
   * @returns {void}
   */
  function noteState(state, file) {
    if (state === 'RUNNING' && lastState !== 'RUNNING' && lastState !== 'PAUSE') { jobIds.delete(file); failedAt.clear(); }
    lastState = state;
  }
  /**
   * Assemble state from the object query (st), file metadata (m) and job number (format see common.js).
   * @param {Record<string, any>} st
   * @param {string} state
   * @param {string} file
   * @param {any} m
   * @param {string|null} jobIdValue
   * @returns {object}
   */
  function buildState(st, state, file, m, jobIdValue) {
    const ps = st.print_stats || {}, vs = st.virtual_sdcard || {}, ds = st.display_status || {};
    const pct = progressPercent(vs, ds);
    const total = Number(ps.total_duration) || 0;
    const active = SHOWS_JOB.includes(state);
    const chamberObj = chamberName ? st[chamberName] : null;
    const info = ps.info || {};
    return {
      state, unsure: !STATE[ps.state], percent: state === 'FINISH' ? 100 : pct,
      remaining_min: remainingMinutes(state, m, pct, Number(ps.print_duration) || 0), file: active ? file : '',
      job_id: jobIdValue,
      started_s: active && total ? Date.now() / 1000 - total : null,
      ...stateExtras(st, info, m),
      nozzle: temp(st.extruder), bed: temp(st.heater_bed), heaters: readHeaters(heaterNames, st),
      chamber: chamberObj && chamberObj.temperature != null ? Math.round(chamberObj.temperature) : null,
      error: ps.state === 'error' && ps.message ? `Klipper: ${cutText(String(ps.message), MAX_ERROR_CHARS)}` : null,
      filament_type: m ? m.filament_type || null : null,
      ...slotsOf(st),
    };
  }

  /** Query the current state (for the polling loop). @returns {Promise<object>} */
  async function poll() {
    if (!objs || rediscoverAt) { rediscoverAt = 0; await discoverObjects(); }
    const q = await get(`/printer/objects/query?${objs.map((o) => encodeURIComponent(o)).join('&')}`);
    const st = (q && q.status) || {};
    const ps = st.print_stats || {};
    const state = STATE[ps.state] || 'IDLE';
    const file = ps.filename || '';
    noteState(state, file);
    const m = file ? mergeMeta(await meta(file), sdcardMeta(st.virtual_sdcard, file)) : null;
    lastMeta = m;
    const jobIdValue = SHOWS_JOB.includes(state) && file ? await jobId(file) : null;
    return { ...buildState(st, state, file, m, jobIdValue), result: await history.end(state, jobIdValue) };
  }

  const poller = createPoller({ iface: 'moonraker', getConfig, configured: isConfigured, poll, onReport, log,
    getSpool: (s) => getSpool?.() || (s.filament_type ? { type: String(s.filament_type).split(/[;,]/)[0] } : null) });

  return {
    ...poller,
    /** Prints in Moonraker's history that started since then (ms), newest first. @param {number} sinceMs @returns {Promise<any[]>} */
    async history(sinceMs) {
      const answer = await get(`/server/history/list?since=${Math.floor(sinceMs / MS_PER_S)}&limit=50&order=desc`);
      return Array.isArray(answer?.jobs) ? answer.jobs : [];
    },
    /** New connection (other address, printer restarted): discard everything remembered. */
    restart() {
      history.forget();
      objs = null; multi = null; cfsMemo.last = null; metaCache = new Map(); jobIds = new Map(); failedAt.clear(); lastState = null; poller.restart();
    },
    /**
     * Loads the G-code file of the job from Moonraker – the one being printed, otherwise the newest with this name.
     * @param {{ name: string, refetch?: boolean }} job job
     * @param {string} dir target folder
     * @returns {Promise<string>} file name in the target folder
     */
    async fetchFile(job, dir) {
      const file = (!job.refetch && (poller.raw().print || {}).gcode_file) || await findFile(job.name); // refetch: the printer holds another file now
      if (!file) throw new Error(`Keine Druckdatei für „${job.name}“ in Moonraker gefunden`);
      const r = await http.request(`/server/files/gcodes/${encPath(file)}`, { raw: true, timeout: DOWNLOAD_TIMEOUT_MS, accept: '*/*' });
      return downloadSlim(r, file, dir, { waste: feat?.('waste') });
    },
    /**
     * Fetches a camera image – address from the camera list, otherwise the default address, only at the printer itself.
     * Gives only live video (Creality K2), a LiveOnlyError comes instead of "HTTP 404".
     * @returns {Promise<Buffer>} image
     */
    async snapshot() {
      try { return await stillImage(cam); } catch (e) { throw await liveOnlyOr(e, base(), cam.hints()); }
    },
    meta: () => lastMeta,
    /** Fetch object list and camera check once more (the diagnosis cuts into them). @returns {void} */
    rediscover() { rediscoverAt = 1; cameraCheck(cam).catch(() => {}); }, // the check must never disturb the recording
  };
  /**
   * Find the newest G-code file with this job name.
   * @param {string} name
   * @returns {Promise<string|null>} path
   */
  async function findFile(name) {
    const l = await get('/server/files/list?root=gcodes').catch(() => []); // file list not readable: then "nicht gefunden"
    const want = String(name || '').toLowerCase();
    const jobName = (f) => String(f.path || '').split('/').pop().replace(/\.(b?gcode|gco|g)$/i, '').toLowerCase();
    const files = Array.isArray(l) ? l : [];
    const hit = files.filter((f) => jobName(f) === want).sort((a, b) => (b.modified || 0) - (a.modified || 0))[0];
    return hit ? hit.path : null;
  }
}
/**
 * Returns true if an address is entered (API key is optional)
 * @param {{ ip?: string }} c printer settings
 * @returns {boolean} true if an address is entered (API key is optional)
 */
export const isConfigured = (c) => !!String(c.ip || '').trim();
