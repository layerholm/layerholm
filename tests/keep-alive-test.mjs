// Test servers keep idle connections open (tests/keep-alive-preload.mjs): a test process that stands still for 7 s (more than the Node
// default of 5 s) can still POST over its pooled connection. Control: with the old 5 s the same POST fails with "fetch failed".
import { ok, startServer, client } from './helpers.mjs';

const STILL_S = 7;

/**
 * GET, stand still for a while (blocks the event loop like long synchronous work), then POST over the same connection.
 * @param {Record<string, string>} env environment of the server
 * @returns {Promise<string>} result
 */
async function afterStill(env) {
  const s = await startServer({ env });
  try {
    const api = client(s.H);
    await api('GET', 'auth/state');
    for (const end = Date.now() + STILL_S * 1000; Date.now() < end;) { /* stand still */ }
    const r = await api('POST', 'auth/setup', { name: 'chef', password: 'secret123' });
    return `Status ${r.status}`;
  } catch (e) {
    return `${/** @type {Error} */ (e).message}`;
  } finally {
    await s.stop();
  }
}

const withFix = await afterStill({});
ok(withFix === 'Status 200', `nach ${STILL_S} s Stillstand geht die POST-Anfrage durch (${withFix})`);
const control = await afterStill({ LAYERHOLM_TEST_KEEPALIVE_MS: '5000' });
ok(control === 'fetch failed', `Gegenprobe: mit 5 s scheitert sie (${control})`);
