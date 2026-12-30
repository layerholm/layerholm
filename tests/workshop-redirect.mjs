// Preload for the test server of the large workshop (tests/helpers-workshop.mjs): Bambu printers are dialled on fixed ports,
// so every invented printer gets its own loopback address and this sends "address:port" to its stand-in. Loopback only.
import tls from 'node:tls';

const MAP = JSON.parse(process.env.LAYERHOLM_WORKSHOP_REDIRECT || '{}');
const connect = tls.connect;
/** tls.connect that sends a listed "address:port" to its stand-in. */
tls.connect = /** @type {typeof tls.connect} */ (function redirected(/** @type {any} */ options, /** @type {any[]} */ ...rest) {
  const to = MAP[`${options?.host}:${options?.port}`];
  return connect.call(tls, to ? { ...options, host: '127.0.0.1', port: to } : options, ...rest);
});
