// Starting up the HTTP server: create the server, shutdown and safety net for errors, WebSocket, open the port. The own HTTPS is in
// lib/http/https-server.js.
// Entry points: createHttpServer(handleRequest) and the functions attachUpgrade, installProcessGuards, openPort.
// Called in this order by server.js, after the database, the modules and the request chain (lib/http/request-chain.js) are in place.
import http from 'node:http';
import net from 'node:net';
import { comesFromOutside, isTrustedProxyAddress } from '../auth/outside.js';
import { guardStalledSockets, limitPerAddress, WRITE_STALL_MS } from '../../shared/socket-guard.js';
import { dataFolderState } from '../backup/docker-data.js';
import { openWithRetry } from '../../shared/port-open.js';
import { errorText } from '../util/util.js';

/** @typedef {import('../core/types.js').AppRequest} AppRequest Request */
/** @typedef {import('../core/core.js').CoreApi} Core Core */

// Otherwise Node aborts every request including its body after 5 min - a migration package (up to 50 GB) over WLAN/VPN takes longer.
// During a migration, its own idle timeout (lib/backup/migration.js) protects against slow trickling; against hanging headers
// headersTimeout still applies (Node default 60 s).
export const REQUEST_TIMEOUT_MS = 6 * 3600 * 1000;
/** Errors within this time (milliseconds) count towards the upper limit */
const ERROR_WINDOW_MS = 60000;
/** this many unexpected errors per time window, after that the service exits */
const ERROR_AT_MOST = 20;
/** A connection that has not sent a single request byte after this long is closed (s12d2-1): without it empty connections stay open for ever. */
const CONNECT_IDLE_MS = 30000;
/** So many connections at once; more are refused. A home workshop needs a few dozen (browsers, printers, scale, camera streams). */
const MAX_CONNECTIONS = 1024;
/** At most so many connections from one address (s12d3-1). Proxies and the own machine are exempt; behind an unlisted proxy all clients share one address. */
const MAX_PER_ADDRESS = 200;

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
      /** @type {AppRequest} */ (req).isExternal = comesFromOutside(req);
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
