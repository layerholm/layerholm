// Find Bambu Lab printers on the home network, without the cloud.
// The printers announce themselves every few seconds via SSDP (UDP): as a broadcast to port 2021 and to 239.255.255.250:1990.
// The announcement contains the IP (Location), serial number (USN), model code (DevModel.bambu.com) and the name on the printer.
// We listen for a while and additionally nudge them with a search request (M-SEARCH). Nothing is sent to the printers
// that would change them. Note: in a Docker container on a bridge network broadcasts do not arrive (then enter the IP by hand).
import dgram from 'node:dgram';
import net from 'node:net';
import http from 'node:http';
import os from 'node:os';
import { PRINTER_TYPES } from './printer-types.js';
import { jsonOr } from '../util/util.js';
import { CrealitySocket } from '../http/ws-frame.js';
import { cutText } from '../../shared/cut-text.js';

// Model code from the announcement → model in Layerholm (unknown ones stay empty, then the user picks it)
const MODELS = {
  '3DPrinter-X1-Carbon': 'X1C', '3DPrinter-X1': 'X1C', BL_P001: 'X1C', C13: 'X1E',
  C11: 'P1P', C12: 'P1S', N1: 'A1M', N2S: 'A1', O1D: 'H2D', O1S: 'H2S', O1C: 'H2C', O1C2: 'H2C',
};
/**
 * Model in Layerholm for the code from the SSDP announcement.
 * @param {string|null|undefined} code Model code from the announcement
 * @returns {string|null} Model in Layerholm
 */
export const bambuModel = (code) => MODELS[String(code || '').trim().replace(/-P/, '_P')] || null;

/** Port of the broadcast announcements (Bambu specific) */
const SSDP_PORT_BROADCAST = 2021;
/** Port of the multicast announcements to 239.255.255.250 */
const SSDP_PORT_MULTICAST = 1990;
const SSDP_PORTS = [SSDP_PORT_BROADCAST, SSDP_PORT_MULTICAST];
const SSDP_MULTICAST = '239.255.255.250';
const SEARCH_SOCKET_LIFETIME_MS = 800;
const LISTS_MIN_MS = 2000;
const LISTS_MAX_MS = 15000;
/** Default for how long to wait for announcements */
const LISTS_DEFAULT_MS = 6000;
const SSDP_SEARCH = Buffer.from(
  'M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1990\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: urn:bambulab-com:device:3dprinter:1\r\n\r\n',
);
/** longest accepted printer name (characters) */
const MAX_NAME_LENGTH = 60;
/** at most this many own networks are scanned */
const MAX_SUBNETS = 2;
/** read responses of the web interfaces at most this large (bytes) */
const MAX_HTTP_BODY = 65536;
/** wait time for a read request to a web interface (ms) */
const HTTP_PROBE_TIMEOUT_MS = 1500;
/** wait time for the state of a Creality printer over WebSocket (ms) */
const CREALITY_PROBE_TIMEOUT_MS = 2500;
/** this many characters of the page content are searched for the Prusa model */
const PRUSA_MODEL_SCAN_CHARS = 4000;
/** default ports: Moonraker, web interface (80, 5000 = OctoPrint without proxy), Creality WebSocket */
const DEFAULT_PROBE_PORTS = { moonraker: PRINTER_TYPES.moonraker.port, web: [80, 5000], creality: PRINTER_TYPES.creality.port };
/** wait time per port check (ms); on a home network devices answer quickly */
const PORT_TIMEOUT_MS = 600;
/** this many port checks run at the same time */
const PORT_PARALLEL = 96;
/**
 * Found Bambu printer.
 * @typedef {{ ip: string, serial: string, model_code: string, model: string|null, name: string, lan_only: boolean, signal: string|null }} FoundBambu
 */
/**
 * Found printer of another maker.
 * @typedef {{ iface: string, ip: string, name: string, model: string|null, hint: string }} FoundPrinter
 */

/**
 * Sort order by IP address (numeric).
 * @param {{ ip: string }} a first entry
 * @param {{ ip: string }} b second entry
 * @returns {number}
 */
const byIp = (a, b) => a.ip.localeCompare(b.ip, 'de', { numeric: true });

/**
 * Close the socket, ignore errors (already closed).
 * @param {{ close: () => void }} s Socket
 * @returns {void}
 */
const closeQuietly = (s) => { try { s.close(); } catch { /* already closed */ } };

/**
 * Read the SSDP announcement of a Bambu printer; null if it is not one.
 * @param {Buffer} buf received packet
 * @param {{ address: string }} rinfo Sender
 * @returns {FoundBambu|null}
 */
function parseSsdp(buf, rinfo) {
  const text = buf.toString('utf8');
  if (!/bambu/i.test(text)) return null;
  const headers = {};
  for (const line of text.split(/\r?\n/)) { const m = /^([^:]+):\s*(.*)$/.exec(line); if (m) headers[m[1].trim().toLowerCase()] = m[2].trim(); }
  const serial = String(headers.usn || '').replace(/^uuid:/i, '').trim();
  if (!/^[0-9A-Z]{8,20}$/i.test(serial)) return null;
  const ip = /^\d{1,3}(\.\d{1,3}){3}$/.test(headers.location || '') ? headers.location : rinfo.address;
  const code = headers['devmodel.bambu.com'] || '';
  return {
    ip, serial, model_code: code, model: bambuModel(code), name: cutText((headers['devname.bambu.com'] || ''), MAX_NAME_LENGTH),
    lan_only: /lan/i.test(headers['devconnect.bambu.com'] || ''), signal: headers['devsignal.bambu.com'] || null,
  };
}

/**
 * Listen on both SSDP ports (busy ports are skipped).
 * @param {(buf: Buffer, rinfo: dgram.RemoteInfo) => void} onMessage Receiver per packet
 * @returns {dgram.Socket[]}
 */
function listsForAnnouncements(onMessage) {
  const sockets = [];
  for (const port of SSDP_PORTS) {
    try {
      const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      s.on('message', onMessage);
      s.on('error', () => closeQuietly(s));
      s.bind(port, () => { if (port === SSDP_PORT_MULTICAST) { try { s.addMembership(SSDP_MULTICAST); } catch { /* without multicast */ } } });
      sockets.push(s);
    } catch { /* port busy, the other one usually suffices */ }
  }
  return sockets;
}

/** Search request: some printers answer immediately instead of waiting for the next announcement. @returns {void} */
function sendSearch() {
  try {
    const socket = dgram.createSocket('udp4');
    socket.on('error', () => closeQuietly(socket));
    socket.bind(() => {
      try {
        socket.setBroadcast(true);
        socket.send(SSDP_SEARCH, SSDP_PORT_MULTICAST, SSDP_MULTICAST, () => {}); // send errors do not matter, listening is enough
        socket.send(SSDP_SEARCH, SSDP_PORT_BROADCAST, '255.255.255.255', () => {});
      } catch { /* sending not possible, then just listen */ }
      setTimeout(() => closeQuietly(socket), SEARCH_SOCKET_LIFETIME_MS);
    });
  } catch { /* no UDP possible, then just listen */ }
}

let running = null;
/**
 * Find Bambu printers on the home network via their SSDP announcements.
 * @param {number} [ms] how long to listen (2–15 s)
 * @returns {Promise<FoundBambu[]>}
 */
export function discoverBambu(ms = LISTS_DEFAULT_MS) {
  if (running) return running; // two simultaneous searches share the ports
  running = new Promise((resolve) => {
    const found = new Map();
    const sockets = listsForAnnouncements((buf, rinfo) => {
      const printer = parseSsdp(buf, rinfo);
      if (printer) found.set(printer.serial, printer);
    });
    sendSearch();
    setTimeout(() => {
      sockets.forEach(closeQuietly);
      running = null;
      resolve([...found.values()].sort(byIp));
    }, Math.max(LISTS_MIN_MS, Math.min(LISTS_MAX_MS, ms)));
  });
  return running;
}

// ---------- Other printers on the home network: Klipper (Moonraker), OctoPrint, PrusaLink, Creality K1/K2 ----------
// These do not announce themselves. So we query every address in the own home network (/24) once:
// first only "is the port open?" (7125 Moonraker, 80/5000 web interface, 9999 Creality), then for open ports
// a single read request that reveals what runs there. Nothing is changed and nothing is printed.
// Private networks only (10.x, 172.16–31.x, 192.168.x), at most two, only on a button press.
/**
 * Is the address in a private network?
 * @param {string} ip IPv4 address
 * @returns {boolean} true for private IPv4 addresses (10.x, 172.16–31.x, 192.168.x)
 */
export const isPrivateIp = (ip) => /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

/**
 * Own private networks (/24), at most two, Docker bridge last.
 * @returns {Array<{ prefix: string, self: string }>} prefix "192.168.178", self = own address in it
 */
export function localSubnets() {
  const out = [];
  const addresses = Object.values(os.networkInterfaces()).flatMap((list) => list || []);
  for (const a of addresses) {
    // some Node versions (18.0–18.3) report the family as the number 4
    if (a.family !== 'IPv4' && /** @type {string|number} */ (a.family) !== 4) continue;
    if (a.internal || !isPrivateIp(a.address)) continue;
    const prefix = a.address.split('.').slice(0, 3).join('.');
    if (!out.some((x) => x.prefix === prefix)) out.push({ prefix, self: a.address });
  }
  // Docker bridge (172.17.x) last, no printers live there
  return out.sort((a, b) => (a.prefix.startsWith('172.17.') ? 1 : 0) - (b.prefix.startsWith('172.17.') ? 1 : 0)).slice(0, MAX_SUBNETS);
}
/**
 * Network named by the user ("192.168.178.0/24" or "192.168.178") → prefix, private only.
 * @param {string|null|undefined} s Input
 * @returns {string|null} prefix of three numbers or null
 */
export function parseSubnet(s) {
  const m = /^\s*(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\.\d{1,3})?(?:\/24)?\s*$/.exec(String(s || ''));
  if (!m || [m[1], m[2], m[3]].some((x) => Number(x) > 255)) return null;
  const prefix = `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}`;
  return isPrivateIp(`${prefix}.1`) ? prefix : null;
}

/**
 * Does the port accept connections? (Connection setup only, no data is sent.)
 * @param {string} ip Address
 * @param {number} port Port
 * @param {number} ms Time limit
 * @returns {Promise<boolean>} true if the port accepts connections
 */
function portOpen(ip, port, ms) {
  return new Promise((ok) => {
    const s = net.connect({ host: ip, port });
    const done = (v) => { s.removeAllListeners(); s.destroy(); ok(v); };
    s.setTimeout(ms, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}
/**
 * One GET request, response at most 64 KB, no redirects.
 * @param {string} ip Address
 * @param {number} port Port
 * @param {string} path Path
 * @param {number} [ms] Time limit without data; twice this for the whole request
 * @returns {Promise<{ status: number|undefined, headers: object, body: string }|null>} null on a network error
 */
export function httpGet(ip, port, path, ms = HTTP_PROBE_TIMEOUT_MS) {
  return new Promise((ok) => {
    const headers = { accept: 'application/json, text/html;q=0.9', 'user-agent': 'Layerholm-Druckersuche' };
    const req = http.get({ host: ip, port, path, timeout: ms, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; if (body.length > MAX_HTTP_BODY) res.destroy(); });
      res.on('end', () => ok({ status: res.statusCode, headers: res.headers, body }));
      res.on('close', () => ok({ status: res.statusCode, headers: res.headers, body }));
    });
    // `timeout` only counts silence: a device that keeps sending a byte now and then would hold the search for ever
    const deadline = setTimeout(() => req.destroy(), ms * 2);
    req.on('close', () => clearTimeout(deadline));
    req.on('timeout', () => req.destroy());
    req.on('error', () => ok(null));
  });
}
/**
 * Read text as JSON without throwing errors.
 * @param {string} t Text
 * @returns {any} JSON or null if the text is none
 */
const json = (t) => jsonOr(t, null);

/**
 * Name from a foreign source: without control characters and angle brackets, at most 60 characters.
 * @param {unknown} s Text from the device
 * @returns {string}
 */
const clean = (s) => cutText(String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim(), MAX_NAME_LENGTH);

/** Fields by which the state response of a Creality printer is recognized */
const CREALITY_STATE_KEYS = ['state', 'printProgress', 'nozzleTemp', 'model', 'hostname', 'modelVersion'];

/**
 * Creality without root: WebSocket on 9999, after "get ReqPrinterPara" the state arrives as JSON (read only, like Creality Print).
 * @param {string} ip Address
 * @param {number} port Port
 * @param {number} [ms] Time limit
 * @param {new (url: string) => any} [WS] WebSocket class (replaceable for tests); default with a size limit per message
 * @returns {Promise<Record<string, any>|null>}
 */
export function crealityProbe(ip, port, ms = CREALITY_PROBE_TIMEOUT_MS, WS = CrealitySocket) {
  return new Promise((ok) => {
    let ws, done = false;
    const finish = (v) => { if (done) return; done = true; clearTimeout(timer); try { ws && ws.close(); } catch { /* already closed */ } ok(v); };
    const timer = setTimeout(() => finish(null), ms);
    try { ws = new WS(`ws://${ip}:${port}`); } catch { return finish(null); }
    /** Asks for the printer parameters after connecting; if the answer does not come, the timeout applies. */
    ws.onopen = () => {
      try { ws.send(JSON.stringify({ method: 'get', params: { ReqPrinterPara: 1 } })); } catch { /* then no answer, the timeout applies */ }
    };
    /**
     * Takes the first message that looks like a Creality printer state as the result.
     * @param {{ data: any }} ev WebSocket message (text or bytes)
     * @returns {void}
     */
    ws.onmessage = (ev) => {
      const state = json(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
      if (state && typeof state === 'object' && CREALITY_STATE_KEYS.some((k) => k in state)) finish(state);
    };
    ws.onerror = () => finish(null);
    ws.onclose = () => finish(null);
  });
}
/**
 * Creality model from model name or host name (K1, K2, K2 Plus, K2 Pro).
 * @param {string|null|undefined} m Model or host name
 * @returns {string|null}
 */
const crealityModel = (m) => {
  const s = String(m || '');
  return /K2[ _-]?Plus/i.test(s) ? 'K2PLUS' : /K2[ _-]?Pro/i.test(s) ? 'K2PRO' : /K2/i.test(s) ? 'K2' : /K1/i.test(s) ? 'K1' : null;
};

/**
 * Prusa model from title/page content.
 * @param {string|null|undefined} s Title and top of the page
 * @returns {string|null}
 */
const prusaModel = (s) => {
  const t = String(s || '').toUpperCase();
  if (/CORE ?ONE|COREONE/.test(t)) return 'CORE1';
  if (/\bXL\b|PRUSA-XL/.test(t)) return 'XL';
  if (/MINI/.test(t)) return 'MINI';
  if (/MK3(?!\.9)/.test(t)) return 'MK3';
  if (/MK4|MK3\.9/.test(t)) return 'MK4';
  return null;
};

/**
 * Address for the printer setting: port only if it differs from the usual one.
 * @param {string} ip Address
 * @param {number} port found port
 * @param {number} defaultPort usual port of the connection
 * @returns {string} "ip" or "ip:port"
 */
const withPort = (ip, port, defaultPort) => (port === defaultPort ? ip : `${ip}:${port}`);

/**
 * Detect Moonraker (GET /printer/info).
 * @param {string} ip Address
 * @param {number} port Moonraker port
 * @returns {Promise<FoundPrinter|null>}
 */
async function identifyMoonraker(ip, port) {
  const response = await httpGet(ip, port, '/printer/info');
  const info = response && json(response.body);
  if (!info || !(info.result || info.error)) return null;
  const host = info.result && clean(info.result.hostname);
  const model = crealityModel(host) || (/voron/i.test(host || '') ? 'VORON' : null);
  return {
    iface: 'moonraker', ip: withPort(ip, port, DEFAULT_PROBE_PORTS.moonraker), name: host || 'Klipper-Drucker', model,
    hint: info.error ? 'Moonraker verlangt einen API-Key' : '',
  };
}

/**
 * Web interface on port 80/5000: OctoPrint, PrusaLink or Mainsail/Fluidd (Klipper behind nginx)?
 * @param {string} ip Address
 * @param {number} port Port of the web interface
 * @param {{ status: number|undefined, headers: object, body: string }} r Response to GET /
 * @returns {FoundPrinter|null}
 */
function identifyWebResponse(ip, port, r) {
  const head = JSON.stringify(r.headers || {});
  const title = clean((/<title[^>]*>([^<]*)<\/title>/i.exec(r.body) || [])[1]);
  const address = withPort(ip, port, 80);
  if (/octoprint/i.test(r.body) || /octoprint/i.test(head) || /\/login\/?\?redirect=/i.test(String(r.headers && r.headers.location))) {
    // name of the instance is in the title ("OctoPrint" or "Werkstatt [OctoPrint]")
    const name = title.replace(/(?<!\s)\s*\[?octoprint\]?\s*/i, '') || 'OctoPrint';
    return { iface: 'octoprint', ip: address, name, model: null, hint: 'API-Key in OctoPrint anlegen' };
  }
  const prusaAuth = /printer api/i.test(String(r.headers && r.headers['www-authenticate']));
  if (/prusa/i.test(title) || /prusa ?link|prusa ?connect/i.test(r.body) || /prusa/i.test(head) || prusaAuth) {
    const model = prusaModel(title + r.body.slice(0, PRUSA_MODEL_SCAN_CHARS));
    return { iface: 'prusalink', ip: address, name: title || 'Prusa-Drucker', model, hint: 'Passwort vom Drucker-Display' };
  }
  // web interface of Klipper without open port 7125 (Moonraker behind nginx) → address with port 80
  if (/mainsail|fluidd/i.test(r.body)) return { iface: 'moonraker', ip: address, name: title || 'Klipper-Drucker', model: null, hint: '' };
  return null;
}

/**
 * What runs on this address? At most one hit; one after another, so each device gets few requests.
 * @param {string} ip Address
 * @param {Record<number, true>} open open ports
 * @param {{ moonraker: number, web: number[], creality: number }} probePorts ports to check
 * @returns {Promise<FoundPrinter[]>}
 */
async function identify(ip, open, probePorts) {
  const hits = [];
  if (open[probePorts.moonraker]) {
    const hit = await identifyMoonraker(ip, probePorts.moonraker);
    if (hit) hits.push(hit);
  }
  for (const port of probePorts.web) {
    if (!open[port] || hits.length) continue;
    const response = await httpGet(ip, port, '/');
    const hit = response && identifyWebResponse(ip, port, response);
    if (hit) hits.push(hit);
  }
  if (open[probePorts.creality] && !hits.length) {
    const state = await crealityProbe(ip, probePorts.creality);
    if (state) {
      const name = clean(state.hostname || state.model) || 'Creality-Drucker';
      hits.push({ iface: 'creality', ip, name, model: crealityModel(state.model || state.hostname), hint: '' });
    }
  }
  return hits;
}

/**
 * All addresses .1 to .254 of a network except the own one.
 * @param {{ prefix: string, self: string }} net Network
 * @returns {string[]}
 */
function subnetHosts(net) {
  const ips = [];
  for (let i = 1; i < 255; i++) {
    const ip = `${net.prefix}.${i}`;
    if (ip !== net.self) ips.push(ip);
  }
  return ips;
}

/**
 * All addresses of the networks (/24) except the own one, or the given addresses.
 * @param {string[]|null} hosts fixed addresses (test) or null
 * @param {string[]|null} prefixes networks or null (= own networks)
 * @returns {string[]}
 */
function scanTargets(hosts, prefixes) {
  if (hosts) return [...hosts];
  const nets = prefixes ? prefixes.map((p) => ({ prefix: p, self: '' })) : localSubnets();
  return nets.flatMap(subnetHosts);
}

/**
 * Check ports, `parallel` connections at the same time.
 * @param {string[]} targets Addresses
 * @param {number[]} portList Ports per address
 * @param {number} timeout Timeout per check
 * @param {number} parallel simultaneous checks
 * @returns {Promise<Map<string, Record<number, true>>>} open ports per address
 */
async function scanOpenPorts(targets, portList, timeout, parallel) {
  const jobs = targets.flatMap((ip) => portList.map((port) => /** @type {[string, number]} */ ([ip, port])));
  const open = new Map();
  let next = 0;
  /** Works through checks from the shared list until none are left. @returns {Promise<void>} */
  const worker = async () => {
    while (next < jobs.length) {
      const [ip, port] = jobs[next++];
      if (!(await portOpen(ip, port, timeout))) continue;
      if (!open.has(ip)) open.set(ip, {});
      open.get(ip)[port] = true;
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, jobs.length) }, worker));
  return open;
}

/**
 * Find Klipper, OctoPrint, PrusaLink and Creality printers on the home network (read-only requests).
 * @param {{ prefixes?: string[]|null, hosts?: string[]|null, ports?: object, timeout?: number, parallel?: number }} [options]
 *   prefixes: ['192.168.178'] or hosts: addresses (test); ports adjustable for tests
 * @returns {Promise<FoundPrinter[]>}
 */
export async function discoverOthers({ prefixes = null, hosts = null, ports = {}, timeout = PORT_TIMEOUT_MS, parallel = PORT_PARALLEL } = {}) {
  const probePorts = { ...DEFAULT_PROBE_PORTS, ...ports };
  const portList = [probePorts.moonraker, ...probePorts.web, probePorts.creality];
  const open = await scanOpenPorts(scanTargets(hosts, prefixes), portList, timeout, parallel);
  const found = [];
  await Promise.all([...open].map(async ([ip, openPorts]) => { for (const x of await identify(ip, openPorts, probePorts)) found.push(x); }));
  return found.sort(byIp);
}
