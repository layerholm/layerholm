// Socket guards for the HTTP server (s12d3-1): close a connection whose request body is still unread after the answer,
// close a client that does not read its answer, and cap the connections of one address.
// Shared source for the app and the gateway (gateway/lib/socket-guard.js is an identical copy, kept equal by shared/sync-check.mjs).

/** A client that takes no byte of a pending answer for this long loses its connection (slow read). */
export const WRITE_STALL_MS = 120000;
/** After an early answer, a client still sending its body keeps the connection at most this long. */
export const BODY_GRACE_MS = 1000;
/** @param {unknown} ip address as the socket reports it @returns {string} without the IPv4-in-IPv6 prefix, lower case */
const plain = (ip) => String(ip || '').trim().replace(/^::ffff:/, '').toLowerCase();

/**
 * Close the connection when the answer is done but the request body is not (otherwise a client can keep the socket open for ever by
 * sending the body at 1 KB/s after an early 401/403/404), and when a client does not read a pending answer for stallMs.
 * A request that is still being handled without pending output (backup, export) is not touched: only socket.writableLength counts.
 * @param {import('node:net').Server} server HTTP or HTTPS server
 * @param {number} [stallMs] time without any socket activity while output is pending
 * @returns {void}
 */
export function guardStalledSockets(server, stallMs = WRITE_STALL_MS) {
  const busy = new WeakSet();
  server.on('request', (/** @type {import('node:http').IncomingMessage} */ req, /** @type {import('node:http').ServerResponse} */ res) => {
    const socket = req.socket;
    busy.add(socket);
    socket.setTimeout(stallMs);
    res.once('close', () => busy.delete(socket));
    res.once('finish', () => {
      if (req.complete) return;
      // Node reads and drops the rest of the body by itself and keeps the connection; closing right away would send a TCP reset on
      // Linux while body bytes are unread, and the client would lose the answer. Only a body that is still not complete after a
      // grace period (a client sending 1 KB/s after an early 401/403/421) costs the connection.
      req.resume();
      setTimeout(() => { if (!req.complete) socket.destroy(); }, BODY_GRACE_MS).unref();
    });
  });
  // a server listener for 'timeout' replaces Node's default (destroy); an idle connection between requests or before the first one still goes
  server.on('timeout', (/** @type {import('node:net').Socket} */ socket) => { if (!busy.has(socket) || socket.writableLength > 0) socket.destroy(); });
}

/**
 * Cap the connections of one address. The caller exempts the own machine and the registered proxies: behind a proxy every client has the proxy's address.
 * @param {import('node:net').Server} server HTTP, HTTPS or TLS server
 * @param {{ max?: number, exempt?: (ip: string) => boolean }} [options] max = 0 (the default) switches the cap off
 * @returns {void}
 */
export function limitPerAddress(server, { max = 0, exempt = () => false } = {}) {
  if (!max) return;
  /** @type {Map<string, number>} */
  const counts = new Map();
  server.on('connection', (/** @type {import('node:net').Socket} */ socket) => {
    const ip = plain(socket.remoteAddress);
    if (!ip || exempt(ip)) return;
    const n = (counts.get(ip) || 0) + 1;
    if (n > max) { socket.destroy(); return; }
    counts.set(ip, n);
    socket.once('close', () => { const left = (counts.get(ip) || 1) - 1; if (left) counts.set(ip, left); else counts.delete(ip); });
  });
}
