// Local TLS broker (audit run 7, A2-705): a third-party program (ffmpeg for the RTSPS camera on port 322) does not check the
// printer's certificate. Before, the app checked beforehand over its OWN connection and then let ffmpeg connect itself -
// an ARP spoofer could pass the first connection on to the real printer and answer the second one (with the access code) itself.
// Now ffmpeg connects only to this broker on 127.0.0.1 (random port); for each connection the broker sets up the TLS connection
// to the printer itself and checks its certificate with the same rule as MQTT/FTPS/camera 6000
// (toCheck, lib/printers/printer-certificate.js, TOFU per printer). Only after the check has passed is anything forwarded at all;
// with a wrong or unknown certificate both sides are disconnected without sending a single byte from ffmpeg to the other end.
// Lifetime: tied to the call (close() in finally), plus a maximum duration, an idle limit per connection and
// at most connectionsMax accepted connections (after that the broker stops listening).
import net from 'node:net';
import tls from 'node:tls';
import { toCheck } from '../printers/printer-certificate.js';
import { newState, IDLE_CODE } from '../camera/camera-reason.js';

/** Only this address - other computers on the network cannot reach the broker */
export const BROKER_ADDRESS = '127.0.0.1';
/** ffmpeg needs exactly one connection for RTSP over TCP */
const CONNECTIONS_MAX = 1;
/** Maximum duration in case the caller forgets to close (ms) */
const LIFETIME_MS = 60000;
/** Idle limit per connection (ms) */
const IDLE_MS = 15000;

/**
 * Pass both directions through unchanged (without knowledge of the protocol).
 * @param {import('node:net').Socket} client
 * @param {import('node:net').Socket} printer
 * @returns {void}
 */
export function passThrough(client, printer) { client.pipe(printer); printer.pipe(client); }

/**
 * @typedef {{ host: string, port: number, forward?: (client: import('node:net').Socket, printer: import('node:net').Socket) => void,
 *   connectionsMax?: number, lifetimeMs?: number, idleMs?: number }} BrokerOptions
 * @typedef {{ port: number, close: () => Promise<void>, error: () => Error|null, state: () => import('../camera/camera-reason.js').State }} TlsBroker
 */

/**
 * Error for "printer is silent" (idle limit), recognizable by the code.
 * @param {number} port
 * @returns {Error}
 */
const idleError = (port) => Object.assign(new Error(`Drucker (Port ${port}) antwortet nicht`), { code: IDLE_CODE });

/**
 * One accepted connection from ffmpeg: TLS to the printer, check the certificate, only then forward.
 * @param {import('node:net').Socket} client still paused (pauseOnConnect)
 * @param {Required<BrokerOptions>} o
 * @param {Set<import('node:net').Socket>} openSockets all open sockets (to close them)
 * @param {import('../camera/camera-reason.js').State} z observation: connected, closed by the printer, first error (for error diagnosis)
 * @returns {void}
 */
function accept(client, o, openSockets, z) {
  const printer = tls.connect({ host: o.host, port: o.port, rejectUnauthorized: false });
  for (const s of [client, printer]) { openSockets.add(s); s.on('close', () => openSockets.delete(s)); }
  client.on('error', () => printer.destroy()); // ffmpeg disconnected - the reason is in its output
  client.on('close', () => printer.destroy());
  printer.once('secureConnect', () => { z.connected = true; });
  printer.on('error', (e) => { z.error ??= e; client.destroy(); });
  printer.on('close', () => { if (!client.destroyed) z.closed = true; client.destroy(); });
  // Silence is the most common reason why ffmpeg sees only EOF: both sides report it the same way so that the reason is kept
  /** Silence: remember the reason, disconnect both sides. @returns {void} */
  const idle = () => { z.error ??= idleError(o.port); client.destroy(); printer.destroy(); };
  client.setTimeout(o.idleMs, idle);
  printer.setTimeout(o.idleMs, idle);
  toCheck(printer, o.host, o.port, () => { o.forward(client, printer); client.resume(); });
}

/**
 * Start the broker: listens on 127.0.0.1 on a random port.
 * @param {BrokerOptions} options host/port = printer
 * @returns {Promise<TlsBroker>} port = local port for ffmpeg; error() = first error toward the printer (e.g. certificate)
 */
export async function tlsBrokerStart(options) {
  const o = { forward: passThrough, connectionsMax: CONNECTIONS_MAX, lifetimeMs: LIFETIME_MS, idleMs: IDLE_MS, ...options };
  /** @type {Set<import('node:net').Socket>} */
  const active = new Set();
  const z = newState();
  let accepted = 0;
  const server = net.createServer({ pauseOnConnect: true }, (client) => {
    if (++accepted > o.connectionsMax) { client.destroy(); return; }
    if (accepted === o.connectionsMax) server.close(); // accept no more
    accept(client, o, active, z);
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(0, BROKER_ADDRESS, () => ok(undefined)); });
  /** Close everything (can be called several times). @returns {Promise<void>} */
  const closeAll = async () => {
    clearTimeout(timeLimit);
    for (const s of active) s.destroy();
    if (server.listening) await new Promise((ok) => server.close(() => ok(undefined)));
  };
  const timeLimit = setTimeout(closeAll, o.lifetimeMs);
  timeLimit.unref();
  return { port: /** @type {import('node:net').AddressInfo} */ (server.address()).port, close: closeAll, error: () => z.error, state: () => z };
}
