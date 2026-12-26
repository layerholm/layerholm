// Preload (--import) for test servers (app and gateway): idle keep-alive connections stay open for 60 s instead of the Node default of 5 s.
// A test process that stands still for more than 5 s (busy machine, long synchronous work) would otherwise send its next request over a
// connection the server has already closed, and a POST fails with "fetch failed" (ECONNRESET). Test environment only, not the app.
// LAYERHOLM_TEST_KEEPALIVE_MS sets another value (tests/keep-alive-test.mjs uses 5000 as the control).
import http from 'node:http';
import https from 'node:https';

const KEEP_ALIVE_MS = Number(process.env.LAYERHOLM_TEST_KEEPALIVE_MS) || 60000;

for (const lib of [http, https]) {
  const create = lib.createServer;
  /**
   * createServer with a longer idle keep-alive.
   * @this {any}
   * @param {...any} args Arguments of createServer
   * @returns {any}
   */
  /** @type {any} */ (lib).createServer = function patched(/** @type {any[]} */ ...args) {
    const server = create.apply(this, /** @type {any} */ (args));
    server.keepAliveTimeout = KEEP_ALIVE_MS;
    return server;
  };
}
