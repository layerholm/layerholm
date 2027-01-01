// Spoolman-compatible interface (/api/v1/…): Klipper/Moonraker, OctoPrint-Spoolman, OrcaSlicer, Home-Assistant-
// Spoolman programs and others can address Layerholm like a Spoolman server – read the spool list and report consumption.
// Only from the home network (private addresses), on request only from certain devices; without login, because the
// Spoolman programs know none. Booking is collected (once per minute, one entry per spool and day).
// If a print that Layerholm booked itself is currently running on the reporting printer, nothing is deducted twice.
import crypto from 'node:crypto';
import { varietyWhere } from './varieties.js';
import net from 'node:net';
import { clientIp } from '../auth/outside.js';
import { DEFAULT_SPOOL_G, errorText, isSampleSize } from '../util/util.js';
import { isOn } from '../core/features.js';
import { spoolCharge } from './spool-booking.js';
import { WS_GUID, WS_OP, wsFrame, parseWsFrame, wsTaxFrameOk, wsMayReply } from '../http/ws-frame.js';
import { settingSet } from '../core/setting-save.js';
import { multicolorNameNow } from '../core/terms.js';
import { isPrinterDevice } from '../printers/printer-address.js';
import { allOrNothing } from '../db/all-or-nothing.js';
import { noteJobUse } from './job-use.js';

/** Density of PLA in g/cm³ – also applies to materials that match no rule */
const PLA_DENSITY = 1.24;
/** @type {Array<[RegExp, number]>} */
const DENSITY = [[/tpu|tpe|flex/i, 1.21], [/petg|pet\b|pctg/i, 1.27], [/asa/i, 1.07], [/abs/i, 1.04], [/\bpc\b|polycarbon/i, 1.2],
  [/pa\d*|nylon|paht|ppa/i, 1.14], [/pva|bvoh/i, 1.23], [/hips/i, 1.04], [/pp\b/i, 0.9], [/pla/i, PLA_DENSITY]];
/** Density of a material in g/cm³ (default PLA 1.24). @param {string|null|undefined} mat @returns {number} */
const densityOf = (mat) => (DENSITY.find(([re]) => re.test(String(mat || ''))) || [null, PLA_DENSITY])[1];

/** FNV-1a (32 Bit): start value */
const FNV_OFFSET_BASE = 2166136261;
/** FNV-1a (32 Bit): multiplier */
const FNV_PRIME = 16777619;
/** Stable number from a text (variety, manufacturer) – Spoolman needs whole numbers as ID (FNV-1a, positive, never 0). @param {unknown} s @returns {number} */
const idOf = (s) => {
  let hash = FNV_OFFSET_BASE;
  for (const c of Buffer.from(String(s).toLowerCase(), 'utf8')) { hash ^= c; hash = Math.imul(hash, FNV_PRIME); }
  return (hash >>> 1) || 1;
};

/**
 * Date/time of the app (YYYY-MM-DD or "YYYY-MM-DD hh:mm:ss" in UTC) as an ISO timestamp.
 * @param {string|null|undefined} t
 * @returns {string|undefined} undefined for an empty or invalid value
 */
const iso = (t) => {
  if (!t) return undefined;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(t) ? `${t}T12:00:00Z` : /Z|[+-]\d\d:?\d\d$/.test(t) ? t : `${String(t).replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};

/** First whole number in a text (e.g. temperature from "210–230 °C"). @param {unknown} t @returns {number|undefined} */
const firstNum = (t) => { const m = /\d+/.exec(String(t || '')); return m ? Number(m[0]) : undefined; };

/** Empty spool weight as Spoolman gets it; a sample without a spool has 0. @param {Record<string, any>} s @returns {number|undefined} */
const emptyWeightOf = (s) => s.tare_g || (isSampleSize(s.weight_g) ? 0 : undefined);

/** Remove empty fields (undefined, null, ''). @template {Record<string, unknown>} T @param {T} o @returns {Partial<T>} */
const clean = (o) => /** @type {Partial<typeof o>} */ (Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')));

/** Private address (home network, localhost, link-local, ULA)? Public addresses never get access. @param {string|null|undefined} ip @returns {boolean} */
export function isPrivateIp(ip) {
  const a = String(ip || '').replace(/^::ffff:/, '');
  if (!net.isIP(a)) return false; // a name that merely starts like a private address is not one
  if (a === '::1' || /^127\./.test(a)) return true;
  if (/^10\./.test(a) || /^192\.168\./.test(a) || /^172\.(1[6-9]|2\d|3[01])\./.test(a) || /^169\.254\./.test(a)) return true;
  return /^(fc|fd|fe80)/i.test(a);
}

const DEFAULT_REGISTERED = '2024-01-01T00:00:00Z';
const FILAMENT_DIAMETER = 1.75;
const FLUSH_INTERVAL_MS = 60000;      // book consumption collected once per minute
const MAX_USE_GRAMS = 20000;          // reject implausible reports
const MAX_JSON_BODY = 1e5;
const MAX_WS_FRAME = 1e6;
const WS_PING_MS = 60000;             // check this often whether WebSocket counterparts are still alive
const WS_COUNTERPARTS_MAX = 32;       // simultaneous WebSocket connections (printer/Moonraker) – more are rejected
const SPOOLMAN_VERSION = '0.22.1';    // this is how Layerholm identifies itself to the Spoolman programs
const API_PREFIX_LENGTH = '/api/v1'.length + 1;
/** mm³ per cm³ (filament length from weight and density) */
const MM3_PER_CM3 = 1000;
/** This many recently seen devices are shown by the settings page */
const MAX_SHOWN_CLIENTS = 10;
/** Released devices: IPv4 address or IPv6 address (only digits/letters a–f and colons) */
const ALLOWED_IP_PATTERN = /^\d{1,3}(\.\d{1,3}){3}$|^[0-9a-f]*:[0-9a-f:]*$/i;

/**
 * Dependencies of createSpoolman (from server.js via the core).
 * @typedef {object} SpoolmanDeps
 * @property {import('../core/types.js').Db} db database
 * @property {import('../core/types.js').GetSettingsFn} getSettings read settings
 * @property {(table: string, id: number) => object|undefined} getRow read a row by table and id
 * @property {(spool: object) => number|null} effRemaining remaining amount of a spool
 * @property {Function} logUsage consumption into the log
 * @property {() => string} today today's date (YYYY-MM-DD)
 * @property {string} [version] program version (for /api/v1/info)
 */

/** A color code as Spoolman writes it (no "#", upper case). @param {string} hex @returns {string|undefined} */
const spoolmanHex = (hex) => (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex) ? hex.toUpperCase() : undefined);
/**
 * All colors of a roll with several, as Spoolman lists them (nothing for one color). Spoolman always names a direction with them; the app
 * does not know whether the colors run side by side or one after the other, so it says the common one. color_hex stays: many readers know only that.
 * @param {string} hex
 * @param {string|null} more
 * @returns {{ multi_color_hexes?: string, multi_color_direction?: string }}
 */
function spoolmanColors(hex, more) {
  if (!spoolmanHex(hex) || !more) return {};
  return { multi_color_hexes: [hex, ...more.split(',')].map((c) => spoolmanHex(c.replace('#', ''))).join(','), multi_color_direction: 'coaxial' };
}

/**
 * Data in Spoolman format: spools, filaments (varieties) and manufacturers from the spool table.
 * @param {Pick<SpoolmanDeps, 'db' | 'getRow' | 'effRemaining'> & { pending: Map<number, number> }} deps
 *   pending = grams not yet booked per spool (the same map as in createSpoolman)
 */
function createSpoolmanData({ db, getRow, effRemaining, pending }) {
  /**
   * Variety data (temperatures, notes) for a spool.
   * @param {import('../core/types.js').DbRow} s spool
   * @returns {import('../core/types.js').DbRow | undefined}
   */
  const sortRow = (s) => db.prepare(`SELECT * FROM sorts WHERE ${varietyWhere()}`).get(s.manufacturer, s.material, s.color || '');
  /**
   * Key "manufacturer|material|color" of a spool – deliberately in the spelling of the spool (not the variety key): from it the
   * filament number is formed that slicers stored via the Spoolman interface; it must stay stable.
   * @param {import('../core/types.js').DbRow} s spool
   * @returns {string}
   */
  const filamentKey = (s) => `${s.manufacturer}|${s.material}|${s.color || ''}`;
  /**
   * Manufacturer in Spoolman format.
   * @param {string} name maker name
   * @returns {object}
   */
  const vendorOf = (name) => ({ id: idOf(`v|${name}`), registered: DEFAULT_REGISTERED, name, extra: {} });
  /**
   * Filament (variety) of a spool in Spoolman format.
   * @param {import('../core/types.js').DbRow} s spool
   * @returns filament without empty fields
   */
  function filamentOf(s) {
    const sortInfo = sortRow(s);
    const hex = String(s.color_hex || '').replace('#', '');
    return clean({
      id: idOf(`f|${filamentKey(s)}`), registered: iso(s.created_at) || DEFAULT_REGISTERED,
      name: [s.material, s.color].filter(Boolean).join(' ') || s.material, vendor: vendorOf(s.manufacturer), material: s.material,
      price: s.price || undefined, density: densityOf(s.material), diameter: FILAMENT_DIAMETER, weight: s.weight_g || DEFAULT_SPOOL_G,
      spool_weight: emptyWeightOf(s), color_hex: spoolmanHex(hex), ...spoolmanColors(hex, s.more_colors),
      settings_extruder_temp: sortInfo ? firstNum(sortInfo.nozzle_temp) : undefined, settings_bed_temp: sortInfo ? firstNum(sortInfo.bed_temp) : undefined,
      comment: sortInfo && sortInfo.notes ? sortInfo.notes : undefined, extra: {},
    });
  }
  /**
   * Name of an AMS unit.
   * @param {number} id AMS-ID
   * @returns {string | null}
   */
  const amsName = (id) => { const unit = id ? getRow('ams_units', id) : null; return unit ? unit.name : null; };
  /**
   * Spool in Spoolman format (remaining weight minus consumption not yet booked, lengths, location).
   * @param {import('../core/types.js').DbRow} s spool
   * @returns spool without empty fields
   */
  function spoolOf(s) {
    const filament = filamentOf(s);
    const full = s.weight_g || DEFAULT_SPOOL_G;
    let remaining = effRemaining(s);
    if (remaining != null) remaining = Math.max(0, remaining - (pending.get(s.id) || 0)); // consumption not yet booked already counts
    const used = remaining != null ? Math.max(0, full - remaining) : 0;
    const area = Math.PI * (filament.diameter / 2) ** 2; // mm²
    /**
     * Grams → millimeters of filament.
     * @param {number} g grams
     * @returns {number}
     */
    const lengthOf = (g) => Math.round((g / filament.density / area) * MM3_PER_CM3 * 10) / 10;
    return clean({
      id: s.id, registered: iso(s.created_at) || DEFAULT_REGISTERED, first_used: iso(s.opened_at), last_used: iso(s.opened_at),
      filament, price: s.price || undefined, remaining_weight: remaining != null ? Math.round(remaining * 10) / 10 : undefined, initial_weight: full,
      spool_weight: emptyWeightOf(s), used_weight: Math.round(used * 10) / 10,
      remaining_length: remaining != null ? lengthOf(remaining) : undefined, used_length: lengthOf(used),
      location: s.ams_unit_id ? `${amsName(s.ams_unit_id) || multicolorNameNow()} Fach ${s.ams_slot}` : s.location || undefined,
      comment: s.notes || undefined, archived: s.status === 'empty', extra: {},
    });
  }
  /**
   * Spools without a pattern, on request also empty ones.
   * @param {boolean} archived include empty ones
   * @returns {import('../core/types.js').DbRow[]}
   */
  const spoolRows = (archived) => db.prepare(`SELECT * FROM spools WHERE COALESCE(is_sample, 0) = 0 ${archived ? '' : "AND status <> 'empty'"} ORDER BY id`).all();
  return { vendorOf, filamentOf, spoolOf, spoolRows };
}

/** A report still counts for a print this long after its end (Moonraker sends the rest a few seconds later) */
const AFTER_END_MS = 60000;
/** An open job of a switched-off printer entry counts only while the printer was heard this recently */
const HEARD_MS = 15 * 60000;

/** Jobs that are running or have just ended, with the address of their printer. @param {import('../core/types.js').Db} db */
const currentJobs = (db) => db.prepare(`SELECT p.ip, j.id, j.print_id FROM printer_jobs j JOIN printers p ON p.id = j.printer_id
  WHERE (j.ended_at IS NULL AND (p.active = 1 OR j.seen_at >= ?)) OR j.ended_at >= ?`)
  .all(new Date(Date.now() - HEARD_MS).toISOString(), new Date(Date.now() - AFTER_END_MS).toISOString());

/**
 * Where a report belongs. Already in a print Layerholm booked (null) while every current job of the reporting device is booked; with
 * another, unbooked job on the same device (other port) only the spools of the booked print are. Else the unbooked jobs it may be from.
 * @param {import('../core/types.js').Db} db
 * @param {string} ip address of the reporting device
 * @param {number} spoolId reported spool
 * @returns {Promise<number[]|null>} job ids (empty = no job of this device), null = do not deduct
 */
async function jobsOfReport(db, ip, spoolId) {
  const addresses = [...new Set(currentJobs(db).map((j) => j.ip))];
  const mine = await Promise.all(addresses.map((address) => isPrinterDevice(address, ip)));
  // read again: a booking may have happened while the name was looked up, and from here on nothing waits
  const here = currentJobs(db).filter((j) => mine[addresses.indexOf(j.ip)]);
  const booked = here.filter((j) => j.print_id), open = here.filter((j) => !j.print_id).map((j) => j.id);
  /** Is the spool part of this job's print? */
  const inPrint = (job) => !!db.prepare('SELECT 1 FROM print_items WHERE print_id = ? AND spool_id = ?').get(job.print_id, spoolId);
  return booked.length && (!open.length || booked.some(inPrint)) ? null : open;
}

/**
 * Consumption: collect reported grams and book once per minute (timer starts on creation).
 * @param {Pick<SpoolmanDeps, 'db' | 'getRow' | 'effRemaining' | 'logUsage' | 'today'> & { pending: Map<number, number>,
 *   broadcast: (type: string, s: import('../core/types.js').DbRow | undefined) => void }} deps
 *   pending = grams not yet booked per spool (the same map as in createSpoolman); broadcast = change to the WebSocket counterparts
 */
function createSpoolmanConsumption({ db, getRow, effRemaining, logUsage, today, pending, broadcast }) {
  /**
   * Book the collected consumption of a spool (a new spool then counts as opened).
   * @param {import('../core/types.js').DbRow} s spool
   * @param {number} g grams
   * @param {number} [logged] grams for the usage log, if other than g
   */
  function bookUsage(s, g, logged = g) {
    const after = spoolCharge(db, s, g, effRemaining(s) ?? null, today());
    if (!(logged > 0)) return;
    // one entry per spool and day: continue the last one if it comes from here
    const last = db.prepare('SELECT * FROM usage_log WHERE spool_id = ? ORDER BY id DESC LIMIT 1').get(s.id);
    if (last && last.source === 'spoolman' && last.date === today() && !last.print_id) {
      db.prepare('UPDATE usage_log SET delta_g = ?, remaining_after = ? WHERE id = ?').run(Math.round((last.delta_g - logged) * 100) / 100, after, last.id);
    } else logUsage(s.id, today(), -logged, after, 'spoolman');
  }
  /** Book the collected consumption of all spools and report it to the WebSocket counterparts. */
  function flush() {
    for (const [id, g] of [...pending]) {
      pending.delete(id);
      const s = getRow('spools', id);
      if (!s || !(g > 0)) continue;
      bookUsage(s, g);
      broadcast('updated', getRow('spools', id));
    }
  }
  const flushTimer = setInterval(() => { try { flush(); } catch (e) { console.error('Spoolman-Schnittstelle:', errorText(e)); } }, FLUSH_INTERVAL_MS);
  flushTimer.unref?.();
  /**
   * A report: without a job it is collected; during a print not booked yet it is deducted at once and remembered for the booking.
   * Logged is what the spool really lost (all of it while the remainder is unknown): the booking brings the whole print into the log.
   * @param {number} id spool
   * @param {number} g grams
   * @param {number[]} jobs
   */
  function take(id, g, jobs) {
    if (!jobs.length) { pending.set(id, (pending.get(id) || 0) + g); return; }
    allOrNothing(db, () => {
      const s = getRow('spools', id), before = effRemaining(s);
      const grams = before === null ? g : Math.min(before, g);
      bookUsage(s, g, grams);
      const line = db.prepare("SELECT id FROM usage_log WHERE spool_id = ? AND source = 'spoolman' ORDER BY id DESC LIMIT 1").get(id);
      noteJobUse(db, { spool: id, line: line?.id ?? 0, grams, jobs });
    });
    broadcast('updated', getRow('spools', id));
  }
  return { flush, take };
}

/**
 * WebSocket for /api/v1 (Moonraker reports only while connected); the ping timer starts on creation.
 * @param {{ allowed: (req: import('node:http').IncomingMessage) => boolean, remoteIp: (req: import('node:http').IncomingMessage) => string,
 *   seen: Map<string, { at: string, what: string }>, spoolOf: (s: import('../core/types.js').DbRow) => object }} deps
 *   seen = recently seen devices (the same map as in createSpoolman)
 */
function createSpoolmanWebSocket({ allowed, remoteIp, seen, spoolOf }) {
  const clients = new Set();
  /** Close all WebSocket connections. */
  function closeAllClients() {
    for (const ws of clients) { try { ws.end(); } catch { /* already closed – nothing to do */ } }
  }
  /**
   * Send the change of a spool to all WebSocket counterparts.
   * @param {string} type event (e.g. “updated”)
   * @param {import('../core/types.js').DbRow | undefined} s spool
   */
  function broadcast(type, s) {
    if (!clients.size || !s) return;
    const msg = JSON.stringify({ type, resource: 'spool', date: new Date().toISOString(), payload: spoolOf(s) });
    for (const ws of clients) { try { ws.write(wsFrame(WS_OP.TEXT, msg)); } catch { /* connection already closed – the close handler cleans up */ } }
  }
  /** Answer incoming frames: ping → pong, text → "healthy", close → close. */
  function onWsData(socket, state, chunk) {
    state.alive = true; // something arrived (also a pong) – the counterpart is alive
    state.buf = Buffer.concat([state.buf, chunk]);
    while (state.buf.length >= 2) {
      const frame = parseWsFrame(state.buf, MAX_WS_FRAME);
      if ('incomplete' in frame) return;
      if ('tooLarge' in frame) { socket.destroy(); return; }
      state.buf = state.buf.subarray(frame.consumed);
      if (!answerFrame(socket, frame)) return;
    }
  }
  /** Answer one frame; false after close or protocol violation (then read nothing more). */
  function answerFrame(socket, frame) {
    // fragmented/oversized control frame or a counterpart that does not pick up replies: disconnect instead of buffering
    // client frames must be masked (RFC 6455)
    if (!frame.masked || !wsTaxFrameOk(frame) || !wsMayReply(socket)) { socket.destroy(); return false; }
    if (frame.op === WS_OP.CLOSE) {
      try { socket.end(wsFrame(WS_OP.CLOSE, '')); } catch { /* socket already closed – nothing to do */ }
      return false;
    }
    if (frame.op === WS_OP.PING) socket.write(wsFrame(WS_OP.PONG, frame.data));
    else if (frame.op === WS_OP.TEXT) socket.write(wsFrame(WS_OP.TEXT, JSON.stringify({ status: 'healthy' })));
    return true;
  }
  /**
   * Accept the WebSocket login (upgrade) for /api/v1.
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:net').Socket} socket
   * @returns {boolean} true = answered (accepted or rejected)
   */
  function upgrade(req, socket) {
    const url = new URL(req.url, 'http://localhost');
    if (!/^\/api\/v1(\/(spool|filament|vendor))?\/?$/.test(url.pathname)) return false;
    if (!allowed(req)) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return true; }
    if (clients.size >= WS_COUNTERPARTS_MAX) { socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n'); return true; } // printers are few
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return true; }
    const accept = crypto.createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.setNoDelay(true);
    socket.setKeepAlive(true, WS_PING_MS); // TCP keepalive: the operating system also notices dead connections
    clients.add(socket);
    seen.set(remoteIp(req), { at: new Date().toISOString(), what: 'verbunden (WebSocket)' });
    const state = { buf: Buffer.alloc(0), alive: true };
    wsState.set(socket, state);
    socket.on('data', (chunk) => onWsData(socket, state, chunk));
    const bye = () => { clients.delete(socket); wsState.delete(socket); };
    socket.on('close', bye); socket.on('error', bye);
    return true;
  }
  // Ping/Pong: a printer that leaves the network without logging off (power off) would otherwise leave its connection in
  // clients forever. A ping every minute; if nothing came back since the last ping, the connection is disconnected.
  /** @type {Map<import('node:net').Socket, { buf: Buffer, alive: boolean }>} */
  const wsState = new Map();
  /** Keeps the WebSocket connections of the Spoolman clients open. @returns {void} */
  function pingClients() {
    for (const [socket, state] of wsState) {
      if (!state.alive) { socket.destroy(); continue; }
      state.alive = false;
      try { socket.write(wsFrame(WS_OP.PING, '')); } catch { socket.destroy(); }
    }
  }
  const pingTimer = setInterval(pingClients, WS_PING_MS);
  pingTimer.unref?.();
  return { closeAllClients, broadcast, upgrade };
}

/**
 * HTTP responses of the Spoolman interface: spools, filaments, manufacturers, report consumption.
 * @param {Pick<SpoolmanDeps, 'getRow'> & { data: ReturnType<typeof createSpoolmanData>,
 *   report: (ip: string, spoolId: number, grams: number) => Promise<void>, version: string }} deps report = consumption a device sent
 */
function createSpoolmanRoutes({ getRow, data, report, version }) {
  const { vendorOf, filamentOf, spoolOf, spoolRows } = data;
  /**
   * Send a JSON response (never cache).
   * @param {import('node:http').ServerResponse} res
   * @param {number} status HTTP-Status
   * @param {unknown} body content
   * @param {Record<string, string>} [headers] additional header lines
   */
  const sendJson = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  };
  /**
   * Read the JSON body (too large → abort the connection).
   * @param {import('node:http').IncomingMessage} req
   * @returns {Promise<any>} content; null = no valid JSON
   */
  const readJson = (req) => new Promise((resolve) => {
    let text = '';
    req.on('data', (c) => { text += c; if (text.length > MAX_JSON_BODY) req.destroy(); });
    req.on('end', () => { try { resolve(text ? JSON.parse(text) : {}); } catch { resolve(null); } }); // null = no valid JSON
  });
  /**
   * Send a list with Spoolman pages (offset/limit) and total count in x-total-count.
   * @param {import('node:http').ServerResponse} res
   * @param {unknown[]} arr whole list
   * @param {URL} url request URL
   */
  const listOut = (res, arr, url) => {
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0), limit = Number(url.searchParams.get('limit')) || 0;
    sendJson(res, 200, limit > 0 ? arr.slice(offset, offset + limit) : arr.slice(offset), { 'x-total-count': String(arr.length) });
  };
  // filters like Spoolman (the common ones)
  /** Does the value contain the search text (case-insensitive)? An empty search text always matches. @param {unknown} v @param {unknown} q @returns {boolean} */
  const like = (v, q) => !q || String(v || '').toLowerCase().includes(String(q).toLowerCase());
  /** Answer to /api/v1/info, as Spoolman gives it. @returns {object} */
  const SERVER_INFO = () => ({
    version: SPOOLMAN_VERSION, debug_mode: false, automatic_backups: true, data_dir: '/var/lib/layerholm', logs_dir: '/var/lib/layerholm',
    backups_dir: '/var/lib/layerholm/backups', db_type: 'sqlite', external_db_name: null, git_commit: version || null, update_available: false,
  });

  /** GET /spool: spool list with the common Spoolman filters. @param {import('node:http').ServerResponse} res @param {URL} url */
  function listSpools(res, url) {
    const archived = /^(1|true)$/i.test(url.searchParams.get('allow_archived') || '');
    /** Search parameter. @param {string} key @returns {string | null} */
    const q = (key) => url.searchParams.get(key);
    const arr = spoolRows(archived).map(spoolOf).filter((s) => like(s.filament.name, q('filament.name')) && like(s.filament.material, q('filament.material'))
      && like(s.filament.vendor && s.filament.vendor.name, q('vendor.name'))
      && like(s.location, q('location')) && (!q('filament.id') || String(q('filament.id')).split(',').map(Number).includes(s.filament.id)));
    listOut(res, arr, url);
  }
  /**
   * PUT /spool/<id>/use: consumption as weight (g) or length (mm) – booking is collected in flush().
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {import('../core/types.js').DbRow} s spool
   * @param {string} ip reporting device
   * @returns {Promise<void>}
   */
  async function useSpool(req, res, s, ip) {
    const body = await readJson(req);
    if (!body) return sendJson(res, 400, { message: 'Invalid JSON' });
    const hasLength = body.use_length != null, hasWeight = body.use_weight != null;
    if (hasLength === hasWeight) {
      return sendJson(res, 400, { message: hasLength ? 'Only specify either use_weight or use_length.' : 'Either use_weight or use_length must be specified.' });
    }
    const filament = filamentOf(s);
    const g = hasWeight ? Number(body.use_weight) : (Number(body.use_length) * Math.PI * (filament.diameter / 2) ** 2 * filament.density) / MM3_PER_CM3;
    if (!Number.isFinite(g) || Math.abs(g) > MAX_USE_GRAMS) return sendJson(res, 400, { message: 'Invalid amount' });
    if (g > 0) await report(ip, s.id, g);
    return sendJson(res, 200, spoolOf(getRow('spools', s.id)));
  }
  /**
   * /spool/<id>[/use]: read a spool, report consumption; changes from outside are not taken over.
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {number} id spool ID
   * @param {string | undefined} sub subpath (“use”)
   * @param {string} ip reporting device
   * @returns {Promise<void>}
   */
  async function spoolRoute(req, res, id, sub, ip) {
    const m = req.method;
    const s = getRow('spools', id);
    if (!s || s.is_sample) return sendJson(res, 404, { message: `No spool with ID ${id} found.` });
    if (m === 'GET' && !sub) return sendJson(res, 200, spoolOf(s));
    if (m === 'PUT' && sub === 'use') return useSpool(req, res, s, ip);
    if (m === 'PATCH' && !sub) return sendJson(res, 200, spoolOf(s)); // changes from outside: Layerholm stays in charge
    return sendJson(res, 405, { message: 'Layerholm: wird hier nicht unterstützt, in Layerholm ändern' });
  }
  /**
   * GET /filament[/<id>]: filaments (derived from the spools), filtered by manufacturer, material, name.
   * @param {import('node:http').ServerResponse} res
   * @param {URL} url
   * @param {number | null} id Filament-ID
   */
  function filamentRoute(res, url, id) {
    const map = new Map();
    for (const s of spoolRows(true)) { const filament = filamentOf(s); if (!map.has(filament.id)) map.set(filament.id, filament); }
    if (id) return map.has(id) ? sendJson(res, 200, map.get(id)) : sendJson(res, 404, { message: `No filament with ID ${id} found.` });
    const arr = [...map.values()].filter((f) => like(f.vendor && f.vendor.name, url.searchParams.get('vendor.name'))
      && like(f.material, url.searchParams.get('material')) && like(f.name, url.searchParams.get('name')));
    return listOut(res, arr, url);
  }
  /**
   * GET /vendor[/<id>]: manufacturers (derived from the spools), filtered by name.
   * @param {import('node:http').ServerResponse} res
   * @param {URL} url
   * @param {number | null} id manufacturer ID
   */
  function vendorRoute(res, url, id) {
    const names = [...new Set(spoolRows(true).map((s) => s.manufacturer))].sort((x, y) => x.localeCompare(y));
    const arr = names.map(vendorOf);
    if (id) { const v = arr.find((x) => x.id === id); return v ? sendJson(res, 200, v) : sendJson(res, 404, { message: `No vendor with ID ${id} found.` }); }
    return listOut(res, arr.filter((v) => like(v.name, url.searchParams.get('name'))), url);
  }
  return { sendJson, SERVER_INFO, listSpools, spoolRoute, filamentRoute, vendorRoute };
}

/**
 * Spoolman-compatible interface (HTTP /api/v1/… and WebSocket).
 * Creates in sequence: data in Spoolman format, consumption (timer), WebSocket (ping timer) and the HTTP responses.
 * @param {SpoolmanDeps} deps
 * @returns {{ handle: Function, upgrade: Function, publicConfig: () => object, save: Function, flush: () => void }}
 */
export function createSpoolman({ db, getSettings, getRow, effRemaining, logUsage, today, version = '' }) {
  /**
   * Save the setting.
   * @param {string} key key
   * @param {unknown} value value (as JSON)
   */
  const setKey = (key, value) => settingSet(db, key, value);
  /**
   * Current setting: switched on, really active (also with Settings › Features on), released addresses.
   * @returns {{ enabled: boolean, active: boolean, allow: string[] }}
   */
  const cfg = () => {
    const stored = getSettings().spoolman_api;
    const config = stored && typeof stored === 'object' ? stored : {};
    const featureOn = isOn(getSettings(), 'spoolman'); // Settings > Features
    return { enabled: !!config.enabled, active: !!config.enabled && featureOn, allow: Array.isArray(config.allow) ? config.allow : [] };
  };
  /** @type {Map<string, { at: string, what: string }>} */
  const seen = new Map(); // address → { at, what } (for the display "last reported")
  /** Setting including recently seen devices (for the settings page). @returns {object} */
  const publicConfig = () => ({
    ...cfg(),
    clients: [...seen.entries()].map(([ip, v]) => ({ ip, ...v })).sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_SHOWN_CLIENTS),
  });
  /**
   * Save the setting from the form; when switching off, disconnect all WebSocket connections.
   * @param {import('../core/types.js').JsonBody} body { enabled, allow (list or text) }
   * @param {import('../core/types.js').HttpErrorClass} HttpError
   * @returns {object} new setting (like publicConfig)
   */
  function save(body, HttpError) {
    const given = { ...cfg(), ...body }; // what was not sent stays
    const allow = String(Array.isArray(given.allow) ? given.allow.join(',') : given.allow || '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
    for (const ip of allow) if (!ALLOWED_IP_PATTERN.test(ip)) throw new HttpError(400, `Adresse „${ip}“ ungültig. Erlaubt sind nur IP-Adressen, z. B. 192.168.178.60`);
    setKey('spoolman_api', { enabled: !!given.enabled, allow });
    if (!given.enabled) webSocket.closeAllClients();
    return publicConfig();
  }
  /**
   * Sender: behind a trusted proxy the address from X-Forwarded-For (same rule as the login).
   * @param {import('node:http').IncomingMessage} req
   * @returns {string}
   */
  const remoteIp = (req) => clientIp(req);
  /**
   * Reject requests from a browser coming from a foreign site (cross-site, also WebSocket) – Klipper/Moonraker,
   * OctoPrint and slicers send neither Origin nor Sec-Fetch-Site; a web page in a home-network browser does.
   * @param {import('node:http').IncomingMessage} req
   * @returns {boolean} true = foreign site
   */
  const isCrossSite = (req) => {
    if (req.headers['sec-fetch-site'] === 'cross-site') return true;
    const origin = req.headers.origin;
    if (!origin) return false;
    try { return new URL(origin).host !== req.headers.host; } catch { return true; } // unreadable origin: better reject
  };
  /**
   * May this device access? (interface active, private address, no foreign site, released if applicable)
   * @param {import('node:http').IncomingMessage} req
   * @returns {boolean}
   */
  const allowed = (req) => {
    const config = cfg(), ip = remoteIp(req);
    if (!config.active || !isPrivateIp(ip)) return false;
    if (isCrossSite(req)) return false;
    return !config.allow.length || config.allow.includes(ip);
  };

  /** @type {Map<number, number>} */
  const pending = new Map(); // spool → grams not yet booked (data, consumption and routes share it)
  const data = createSpoolmanData({ db, getRow, effRemaining, pending });
  // broadcast is looked up only when booking: the WebSocket part is created after the consumption timer (order as always).
  const consumption = createSpoolmanConsumption({ db, getRow, effRemaining, logUsage, today, pending, broadcast: (type, s) => webSocket.broadcast(type, s) });
  const { spoolOf, spoolRows } = data;
  const webSocket = createSpoolmanWebSocket({ allowed, remoteIp, seen, spoolOf });
  /** Consumption a device sent: left out if a booked print has it already. */
  const report = async (ip, id, g) => {
    const jobs = await jobsOfReport(db, ip, id);
    if (jobs) consumption.take(id, g, jobs);
  };
  const routes = createSpoolmanRoutes({ getRow, data, report, version });
  const { sendJson } = routes;

  /** 403 with reason: device not released or interface off. @param {import('node:http').ServerResponse} res */
  function sendForbidden(res) {
    const message = cfg().active
      ? 'Layerholm: dieses Gerät ist nicht freigegeben (Einstellungen › Spoolman-Schnittstelle)'
      : 'Layerholm: Spoolman-Schnittstelle ist aus (Einstellungen › Spoolman-Schnittstelle)';
    sendJson(res, 403, { message });
  }

  /**
   * Routes under /api/v1 – deliberately a list that is read from top to bottom.
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {URL} url
   * @returns {Promise<boolean>} true = answered
   */
  async function handle(req, res, url) {
    const p = url.pathname.replace(/(?<!\/)\/+$/, '');
    if (!(p === '/api/v1' || p.startsWith('/api/v1/'))) return false;
    if (!allowed(req)) { sendForbidden(res); return true; }
    const [resource, idPart, sub] = p.slice(API_PREFIX_LENGTH).split('/').filter(Boolean);
    const m = req.method;
    const id = idPart && /^\d+$/.test(idPart) ? Number(idPart) : null;
    const ip = remoteIp(req);
    seen.set(ip, { at: new Date().toISOString(), what: `${m} ${p}` });
    if (!resource || resource === 'health') return sendJson(res, 200, { status: 'healthy' }), true;
    if (resource === 'info') return sendJson(res, 200, routes.SERVER_INFO()), true;
    if (resource === 'spool' && m === 'GET' && !idPart) return routes.listSpools(res, url), true;
    if (resource === 'spool' && id) return await routes.spoolRoute(req, res, id, sub, ip), true;
    if (resource === 'filament' && m === 'GET') return routes.filamentRoute(res, url, id), true;
    if (resource === 'vendor' && m === 'GET') return routes.vendorRoute(res, url, id), true;
    if (resource === 'material' && m === 'GET') return sendJson(res, 200, [...new Set(spoolRows(true).map((s) => s.material))].sort()), true;
    if (resource === 'location' && m === 'GET') return sendJson(res, 200, [...new Set(spoolRows(false).map((s) => spoolOf(s).location).filter(Boolean))].sort()), true;
    if (resource === 'setting' && m === 'GET') return sendJson(res, 200, {}), true;
    return sendJson(res, m === 'GET' ? 404 : 405, { message: 'Layerholm: wird hier nicht unterstützt' }), true;
  }
  return { handle, upgrade: webSocket.upgrade, publicConfig, save, flush: consumption.flush };
}
