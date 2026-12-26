// Shelly Cloud: the key goes in the body of the request. A redirect must not carry it to another server. The cloud address is replaced by a
// stand-in on 127.0.0.1 that answers with a redirect; the real fetch follows (or not) with the options the app passes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createShellyCloud } from '../../layerholm/lib/power/shelly-cloud.js';

/**
 * The other server and a first one that redirects to it.
 * @param {string[]} arrived collects what reaches the other server
 * @returns {Promise<{ other: http.Server, first: http.Server }>}
 */
async function redirecting(arrived) {
  const other = http.createServer(async (req, res) => {
    let text = '';
    for await (const c of req) text += c;
    arrived.push(`${req.url} ${text}`);
    res.end('{}');
  });
  await new Promise((ok) => other.listen(0, '127.0.0.1', () => ok(null)));
  const first = http.createServer((req, res) => {
    req.resume();
    res.writeHead(307, { location: `http://127.0.0.1:${/** @type {any} */ (other.address()).port}${req.url}` });
    res.end();
  });
  await new Promise((ok) => first.listen(0, '127.0.0.1', () => ok(null)));
  return { other, first };
}

test('Shelly Cloud: a redirect takes neither the key nor the request to another server', async () => {
  const arrived = [];
  const { other, first } = await redirecting(arrived);
  const realFetch = globalThis.fetch, realTimeout = globalThis.setTimeout, realLog = console.log;
  /** The cloud address is the stand-in. */
  globalThis.fetch = (url, init) => realFetch(String(url).replace('https://shelly-1-eu.shelly.cloud', `http://127.0.0.1:${/** @type {any} */ (first.address()).port}`), init);
  // the pause of one second between two requests passes at once
  globalThis.setTimeout = /** @type {any} */ ((done, ms, ...rest) => realTimeout(done, ms === 1000 ? 0 : ms, ...rest));
  /** Keeps the import lines out of the test output. */
  console.log = () => {};
  try {
    const cloud = createShellyCloud({ db: new DatabaseSync(':memory:'), getSettings: () => ({ shelly_cloud_server: 'shelly-1-eu.shelly.cloud', shelly_cloud_key: 'k-secret' }),
      HttpError: Error, outlets: new Map(), powerConfig: () => ({ map: { '192.0.2.5#0': 'printer:1' } }),
      /** Stand-in: answers without the network. */
      shellyGet: async () => ({ mac: 'AA:BB:CC:00:11:22' }) }, { setSetting: () => {} });
    const tested = await cloud.cloudTest();
    assert.equal(tested.ok, false);
    assert.doesNotMatch(String(tested.error), /k-secret/);
    assert.deepEqual(arrived, [], 'nothing reaches the other server');
  } finally {
    globalThis.fetch = realFetch; globalThis.setTimeout = realTimeout; console.log = realLog;
    first.closeAllConnections(); first.close(); other.closeAllConnections(); other.close();
  }
});
