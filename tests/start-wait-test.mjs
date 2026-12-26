// startServer() waits for a slow start. A busy machine needs 30 s and more to start a server (250 CPU loops, 10 parallel starts: 5 of 10
// servers took over 37 s). The old limit was 18 s per wait (36 s in all): startServer() returned isReady = false for a server that was
// still starting, and the first request of the test failed with "fetch failed" (tests/long-term-test.mjs once, chain run of 18.12.2026).
// Here the start is delayed by 40 s (sleep before server.js, tests/slow-start-preload.mjs): ready must be true and the API must answer.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ok, startServer, client, TESTS } from './helpers.mjs';

const DELAY_S = 40;
const preload = `--import=${pathToFileURL(path.join(TESTS, 'slow-start-preload.mjs')).href}`;
const t0 = Date.now();
const s = await startServer({ args: [preload], env: { LAYERHOLM_TEST_START_DELAY_S: String(DELAY_S) } });
try {
  const seconds = (Date.now() - t0) / 1000;
  ok(seconds >= DELAY_S, `der Start war wirklich verzögert (${seconds.toFixed(1)} s)`);
  ok(s.isReady, `Server nach ${seconds.toFixed(1)} s als bereit gemeldet (alte Frist: 2 × 18 s)`);
  const r = await client(s.H)('GET', 'auth/state');
  ok(r.status === 200, `erste Anfrage nach dem langsamen Start: ${r.status}`);
} catch (e) {
  ok(false, `erste Anfrage scheitert: ${/** @type {Error} */ (e).message}`);
} finally {
  await s.stop();
}
