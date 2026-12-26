// Starting up the HTTP server: create the server, shutdown and safety net for errors, WebSocket, open the port, own HTTPS.
// Entry points: createHttpServer(handleRequest) and the functions attachUpgrade, installProcessGuards, openPort, startHttps.
// Called in this order by server.js, after the database, the modules and the request chain (lib/http/request-chain.js) are in place.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { clientIp, isExternalIp, isTrustedProxyAddress } from '../auth/auth.js';
import { guardStalledSockets, limitPerAddress, WRITE_STALL_MS } from '../../shared/socket-guard.js';
import { dataFolderState } from '../backup/docker-data.js';
import { openWithRetry, portProblem } from '../../shared/port-open.js';
import { errorText } from '../util/util.js';

/** @typedef {import('../core/types.js').AppRequest} AppRequest Request */
/** @typedef {import('../core/core.js').CoreApi} Core Core */

// Otherwise Node aborts every request including its body after 5 min - a migration package (up to 50 GB) over WLAN/VPN takes longer.
// During a migration, its own idle timeout (lib/backup/migration.js) protects against slow trickling; against hanging headers
// headersTimeout still applies (Node default 60 s).
const REQUEST_TIMEOUT_MS = 6 * 3600 * 1000;
/** Errors within this time (milliseconds) count towards the upper limit */
const ERROR_WINDOW_MS = 60000;
/** this many unexpected errors per time window, after that the service exits */
const ERROR_AT_MOST = 20;
/** Refresh of the certificates: every twelve hours */
const CERTIFICATE_RELOAD_MS = 12 * 3600000;
/** A connection that has not sent a single request byte after this long is closed (s12d2-1): without it empty connections stay open for ever. */
const CONNECT_IDLE_MS = 30000;
/** So many connections at once; more are refused. A home workshop needs a few dozen (browsers, printers, scale, camera streams). */
const MAX_CONNECTIONS = 1024;
/** At most so many connections from one address (s12d3-1). Proxies and the own machine are exempt; behind an unlisted proxy all clients share one address. */
const MAX_PER_ADDRESS = 200;
/** Port of the own HTTPS in the Home Assistant add-on when "https" is on there */
const ADDON_HTTPS_PORT = 8443;

/**
 * Close connections that never send a request, and cap the number of connections. Before the first request the timer is a plain idle
 * timer. Afterwards uploads, long answers (downloads, camera stream) and a WebSocket keep running as long as they need (the limits for the
 * body stay with requestTimeout and the module that reads it); only a connection with unread output pending is closed.
 * Details in shared/socket-guard.js (s12d3-1).
 * @param {import('node:net').Server} server HTTP, HTTPS or TLS server
 * @param {{ event?: string, idleMs?: number, maxConnections?: number, stallMs?: number, maxPerAddress?: number }} [options]
 *   event = 'secureConnection' for a TLS server, maxPerAddress = 0 switches the cap per address off
 * @returns {void}
 */
export function guardIdleSockets(server, { event = 'connection', idleMs = CONNECT_IDLE_MS, maxConnections = MAX_CONNECTIONS,
  stallMs = WRITE_STALL_MS, maxPerAddress = MAX_PER_ADDRESS } = {}) {
  server.maxConnections = maxConnections;
  server.on(event, (/** @type {import('node:net').Socket} */ socket) => { socket.setTimeout(idleMs); });
  guardStalledSockets(server, stallMs);
  limitPerAddress(server, { max: maxPerAddress, exempt: isTrustedProxyAddress });
  server.on('upgrade', (/** @type {import('node:http').IncomingMessage} */ req) => { req.socket.setTimeout(0); });
}

/**
 * Create the HTTP server with the entry point as callback (without opening it).
 * @param {(req: AppRequest, res: any) => Promise<any>} handleRequest entry point (lib/http/request-chain.js)
 * @param {{ idleMs?: number, maxConnections?: number, stallMs?: number, maxPerAddress?: number }} [limits] limits for connections (tests)
 * @returns {import('node:http').Server}
 */
export function createHttpServer(handleRequest, limits = {}) {
  const server = http.createServer({ requestTimeout: REQUEST_TIMEOUT_MS }, /** @type {any} */ (handleRequest));
  guardIdleSockets(server, limits);
  return server;
}

/**
 * Attach the WebSocket only for the Spoolman interface (Moonraker reports consumption only while it is connected).
 * @param {object} deps
 * @param {import('node:http').Server} deps.server Server
 * @param {Core} deps.core Core (spoolmanApi)
 * @param {(req: AppRequest) => boolean} deps.hostAllowed host check (lib/http/request-security.js)
 * @returns {void}
 */
export function attachUpgrade({ server, core, hostAllowed }) {
  server.on('upgrade', (req, socket) => {
    // aborted connections (client gone, network gone) are normal - without a handler the error would end the process
    socket.on('error', () => {});
    // Spoolman WebSocket only under a known host name (DNS rebinding, see hostAllowed)
    try {
      /** @type {AppRequest} */ (req).isExternal = isExternalIp(clientIp(req));
      if (!hostAllowed(/** @type {AppRequest} */ (req)) || !core.spoolmanApi.upgrade(req, socket)) socket.destroy();
    } catch { socket.destroy(); /* broken handshake: close the connection */ }
  });
}

/**
 * On shutdown (systemctl stop/restart) book the consumption of the Spoolman interface that was still collected.
 * @param {Core} core Core (spoolmanApi)
 * @returns {void}
 */
function installShutdown(core) {
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.once(sig, () => {
      try { core.spoolmanApi.flush(); } catch (e) { console.error('Verbrauch beim Beenden nicht gebucht:', /** @type {Error} */ (e).message); }
      process.exit(0);
    });
  }
}

/**
 * Safety net: a forgotten error in a background task is logged but does not end the whole service.
 * Likewise an error in an event callback (printer message, socket): into the log instead of a crash - a spoofed device
 * could otherwise end the service on every connect (audit run 8, A8c-02). If very many occur in a short time, the state is
 * no longer trustworthy: then exit (the service restarts).
 * @param {Core} core Core (event log)
 * @returns {void}
 */
function installErrorNet(core) {
  process.on('unhandledRejection', (/** @type {any} */ reason) => console.error('Unbehandelter Fehler:', reason && reason.stack ? reason.stack : reason));
  /** @type {number[]} */
  const errorTimes = [];
  process.on('uncaughtException', (err) => {
    console.error('Unerwarteter Fehler:', err && err.stack ? err.stack : err);
    const text = String(err && err.message ? err.message : err).slice(0, 300);
    try { core.logEvent('error', 'Server', `Unerwarteter Fehler abgefangen: ${text}`); } catch { /* log itself broken */ }
    const now = Date.now();
    errorTimes.push(now);
    while (errorTimes.length && now - errorTimes[0] > ERROR_WINDOW_MS) errorTimes.shift();
    if (errorTimes.length > ERROR_AT_MOST) { console.error('Zu viele unerwartete Fehler. Der Dienst wird neu gestartet'); process.exit(1); }
  });
}

/**
 * Set up shutdown and the safety net.
 * @param {Core} core Core
 * @returns {void}
 */
export function installProcessGuards(core) {
  installShutdown(core);
  installErrorNet(core);
}

/**
 * Open the port and write the start line; if the data in the Docker container is not on its own volume, the start warns.
 * A port that does not open ends the process with 1 after a few tries, so that systemd and the Windows service start it again.
 * @param {object} deps
 * @param {import('node:http').Server} deps.server Server
 * @param {Core} deps.core Core (event log)
 * @param {number} deps.port Port
 * @param {string[]} deps.hosts addresses the server binds to (the first carries the server, each further one a separate inlet, e.g. ::1 next to 127.0.0.1)
 * @param {string} deps.version version (VERSION file or "development")
 * @param {string} deps.dbFile database file (for the start line)
 * @param {string} deps.dataDir data folder
 * @returns {void}
 */
export function openPort({ server, core, port, hosts, version, dbFile, dataDir }) {
  const [host, ...more] = hosts;
  // further addresses (only this PC: ::1 next to 127.0.0.1): separate inlet, the connections go to the same server; if IPv6 is missing, only the first stays
  for (const other of more) {
    const extra = net.createServer((socket) => server.emit('connection', socket));
    extra.on('error', (e) => console.log(`Hinweis: ${other} nicht belegt (${errorText(e)})`));
    extra.listen(port, other);
    extra.unref();
  }
  /** The port is open: start line and the Docker warning. @returns {void} */
  const opened = () => {
    const open = host === '0.0.0.0';
    console.log(`Layerholm ${version} läuft auf http://${open ? 'localhost' : host}:${port}${open ? '' : '  (nur dieser Rechner)'}  (Daten: ${dbFile})`);
    const dataState = dataFolderState({ dataDir });
    if (dataState.warn) {
      console.log(`WARNUNG: ${dataState.text}`);
      try { core.logEvent('warn', 'Docker', dataState.text); } catch { /* log itself broken */ }
    }
  };
  openWithRetry(server, { port, host }).then(opened, (e) => { console.error(`FEHLER: Layerholm startet nicht. ${errorText(e)}`); process.exit(1); });
}

/**
 * Settings for the own HTTPS: HTTPS_PORT + TLS_CERT + TLS_KEY (PEM files); in the Home Assistant add-on the options
 * "https", "certfile", "keyfile" (certificates from /ssl).
 * @param {NodeJS.ProcessEnv} env environment
 * @returns {{ port: number, cert: string, key: string }|null} null if no HTTPS is set up
 */
function httpsConfig(env) {
  let port = Number(env.HTTPS_PORT || 0), cert = env.TLS_CERT || '', key = env.TLS_KEY || '';
  try {
    const o = JSON.parse(fs.readFileSync('/data/options.json', 'utf8'));
    if (o && o.https) {
      port = port || ADDON_HTTPS_PORT;
      cert = cert || path.join('/ssl', o.certfile || 'fullchain.pem');
      key = key || path.join('/ssl', o.keyfile || 'privkey.pem');
    }
  } catch { /* not Home Assistant */ }
  return port && cert && key ? { port, cert, key } : null;
}

/**
 * Own HTTPS - for installations without a proxy in front (Home Assistant add-on, Windows, Docker): passes requests and WebSocket
 * on to the HTTP server and reloads renewed certificates (e.g. Let's Encrypt in Home Assistant) every twelve hours.
 * @param {object} deps
 * @param {import('node:http').Server} deps.server HTTP server that answers the requests
 * @param {string} deps.host address the server binds to
 * @param {NodeJS.ProcessEnv} [deps.env] environment (default: that of the process)
 * @returns {void}
 */
export function startHttps({ server, host, env = process.env }) {
  const cfg = httpsConfig(env);
  if (!cfg) return;
  try {
    const opts = () => ({ cert: fs.readFileSync(cfg.cert), key: fs.readFileSync(cfg.key) });
    const tls = https.createServer({ ...opts(), requestTimeout: REQUEST_TIMEOUT_MS }, (req, res) => server.emit('request', req, res));
    guardIdleSockets(tls, { event: 'secureConnection' });
    tls.on('upgrade', (req, socket, head) => server.emit('upgrade', req, socket, head));
    // failed TLS handshakes (scanners, wrong protocol) are normal and no reason for messages
    tls.on('tlsClientError', () => {});
    // the app keeps running over HTTP; without this handler the safety net would only print a stack
    tls.on('error', (e) => console.error(`HTTPS nicht gestartet. ${portProblem(e, { port: cfg.port, host, portName: 'HTTPS_PORT', hostName: 'HOST' })}`));
    tls.listen(cfg.port, host, () => console.log(`HTTPS auf Port ${cfg.port} (Zertifikat: ${cfg.cert})`));
    // pick up renewed certificates (e.g. Let's Encrypt in Home Assistant)
    setInterval(() => {
      try { tls.setSecureContext(opts()); } catch (e) { console.error('HTTPS: Zertifikat nicht lesbar –', /** @type {Error} */ (e).message); }
    }, CERTIFICATE_RELOAD_MS).unref();
  } catch (e) { console.error(`HTTPS nicht gestartet: ${/** @type {Error} */ (e).message} (Zertifikat ${cfg.cert}, Schlüssel ${cfg.key})`); }
}
