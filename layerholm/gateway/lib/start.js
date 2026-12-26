// Start and stop the gateway: database, key, nonce store and the two listeners (guest port, internal sync port).
// Entry point: startGateway(config) → { ports, stop }. Used by server.js and by the tests.
// The gateway never opens a connection to the app itself - it only listens here.
import http from 'node:http';
import { startCleanup } from './cleanup.js';
import { openDb } from './db.js';
import { createHandler } from './handler.js';
import { createLog } from './log.js';
import { loadKey } from './keys.js';
import { createNonceStorage } from './signature.js';
import { guardStalledSockets, limitPerAddress } from './socket-guard.js';
import { openWithRetry } from './port-open.js';

const HEAD_TIMEOUT_MS = 15000;
const REQUEST_TIMEOUT_MS = 30000;
/** An upload may take this long in total (50 MB over a weak mobile network takes minutes); if it stalls, an idle deadline aborts it (files.js) */
const UPLOAD_DEADLINE_MS = 30 * 60000;
const KEEPALIVE_MS = 5000;
/** A connection without a single byte of request is closed after this time (s12d2-1). */
const CONNECT_IDLE_MS = 15000;
/** This many connections at the same time per port; more are turned away, so empty connections do not use up the process's files. */
const MAX_CONNECTIONS_PUBLIC = 300;
const MAX_CONNECTIONS_INTERNAL = 64;
/** At most so many connections from one address on the guest port (s12d3-1). Proxies from GATEWAY_PROXY_ADDRESSES and the own machine are exempt. */
const MAX_PER_ADDRESS = 60;
const HEAD_MAX_BYTES = 8192;
const MS_PER_SECOND = 1000;

/**
 * Start an HTTP server with tight deadlines on a port.
 * @param {http.RequestListener} handler
 * @param {number} port 0 = chosen by the system
 * @param {string} host
 * @param {{ requestDeadlineMs?: number, maxConnections?: number, idleMs?: number, stallMs?: number, maxPerAddress?: number, exempt?: string[],
 *   portName?: string, hostName?: string, openTries?: number }} [limits]
 *   requestDeadlineMs = deadline for the whole request body (uploads need longer than JSON), maxConnections = simultaneous connections,
 *   idleMs = deadline for a connection without a request, stallMs = deadline for a reader that does not pick up a finished response,
 *   maxPerAddress = connections per address (0 = off), exempt = addresses of registered proxies (no limit per address),
 *   portName/hostName = names of the settings in the message for a port that does not open, openTries = further tries (tests)
 * @returns {Promise<http.Server>}
 */
function startListening(handler, port, host, { requestDeadlineMs = REQUEST_TIMEOUT_MS, maxConnections = MAX_CONNECTIONS_PUBLIC, idleMs = CONNECT_IDLE_MS,
  stallMs = undefined, maxPerAddress = 0, exempt = [], portName = 'GATEWAY_PORT', hostName = 'GATEWAY_HOST', openTries = undefined } = {}) {
  const srv = http.createServer({ maxHeaderSize: HEAD_MAX_BYTES }, handler);
  srv.headersTimeout = HEAD_TIMEOUT_MS;
  srv.requestTimeout = requestDeadlineMs;
  srv.keepAliveTimeout = KEEPALIVE_MS;
  // Empty connections: headersTimeout counts only from the first byte. The deadline applies only until the first request; after that
  // uploads and long responses run undisturbed (the body deadlines are above and in files.js). After the response,
  // guardStalledSockets closes connections with an unread body or an unclaimed response (s12d3-1).
  srv.maxConnections = maxConnections;
  srv.on('connection', (socket) => { socket.setTimeout(idleMs); });
  guardStalledSockets(srv, stallMs);
  const proxies = new Set(['127.0.0.1', '::1', ...exempt].map((a) => a.replace(/^::ffff:/, '').toLowerCase()));
  limitPerAddress(srv, { max: maxPerAddress, exempt: (ip) => proxies.has(ip) });
  return openWithRetry(srv, { port, host, portName, hostName, tries: openTries }).then(() => srv);
}

/**
 * Close the server (running connections are ended).
 * @param {http.Server} srv
 * @returns {Promise<void>}
 */
function closeServer(srv) {
  return new Promise((resolve) => { srv.close(() => resolve()); srv.closeAllConnections(); });
}

/**
 * Port on which a server is actually listening (for port 0 the one chosen by the system).
 * @param {http.Server} srv
 * @returns {number}
 */
function portFrom(srv) {
  return /** @type {import('node:net').AddressInfo} */ (srv.address()).port;
}

/**
 * Limits for the guest port: deadline for the body, idle and write backlog, connections per address (registered proxies excepted).
 * @param {ReturnType<typeof import('./config.js').loadConfig>} config
 * @param {{ idleMs?: number, stallMs?: number, maxPerAddress?: number }} opt Values from tests
 * @returns {Parameters<typeof startListening>[3]}
 */
function guestLimits(config, opt) {
  return { requestDeadlineMs: config.files || config.clamd || !config.imageScan ? UPLOAD_DEADLINE_MS : REQUEST_TIMEOUT_MS, idleMs: opt.idleMs, stallMs: opt.stallMs,
    maxPerAddress: opt.maxPerAddress ?? MAX_PER_ADDRESS, exempt: config.proxy ? config.proxyAddresses : [] };
}

/** Limits for the internal port. @param {{ idleMs?: number, stallMs?: number }} opt @returns {Parameters<typeof startListening>[3]} */
function internalLimits(opt) {
  return { maxConnections: MAX_CONNECTIONS_INTERNAL, idleMs: opt.idleMs, stallMs: opt.stallMs, portName: 'GATEWAY_SYNC_PORT', hostName: 'GATEWAY_SYNC_HOST' };
}

/**
 * Start the gateway.
 * @param {ReturnType<typeof import('./config.js').loadConfig>} config
 * @param {{ dbFile?: string, nowSec?: () => number, idleMs?: number, stallMs?: number, maxPerAddress?: number }} [opt] dbFile ':memory:', fixed clock and short deadlines for tests
 * @returns {Promise<{ ports: { guests: number, internal: number }, stop: () => Promise<void> }>}
 * @throws {Error} if the key is missing or a port is taken (the database is then closed again)
 */
export async function startGateway(config, opt = {}) {
  const { version, key } = loadKey(config.keyFile);
  const db = openDb(opt.dbFile || config.dbFile, { aside: config.dbAside });
  const nowSec = opt.nowSec || (() => Math.floor(Date.now() / MS_PER_SECOND));
  // Nonces in memory (bt2d2-06); requests with a timestamp before the start count as a replay
  const h = createHandler({ db, config, key, keyVersion: version, nonces: createNonceStorage(config.windowSec, nowSec()), nowSec });
  /** @type {http.Server[]} */
  const openSockets = [];
  try {
    openSockets.push(await startListening(h.isPublic, config.port, config.host, guestLimits(config, opt)));
    openSockets.push(await startListening(h.internal, config.syncPort, config.syncHost, internalLimits(opt)));
  } catch (e) {
    await Promise.all(openSockets.map(closeServer));
    db.close();
    throw e;
  }
  const stopCleanup = startCleanup({ db, nowSec, log: createLog(), filesFolder: config.files ? config.filesFolder : null });
  /** Close both listeners, then the database. */
  const stop = async () => {
    stopCleanup();
    await Promise.all(openSockets.map(closeServer));
    db.close();
  };
  return { ports: { guests: portFrom(openSockets[0]), internal: portFrom(openSockets[1]) }, stop };
}
