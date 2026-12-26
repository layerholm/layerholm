// Unit test: import of old power data from the Shelly Cloud, with a stand-in for fetch. The vendor documents only the key, the server and the limit of
// one request per second (https://shelly-api-docs.shelly.cloud/cloud-control-api/). The statistics paths the app tries and their answers are NOT
// documented, so the answer shape here is an assumption of the app and unchecked against the real cloud.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createShellyCloud } from '../../layerholm/lib/power/shelly-cloud.js';

const realFetch = globalThis.fetch, realTimeout = globalThis.setTimeout;
/** The pause between two requests (one per second) passes at once. @param {() => void} done @returns {any} */
globalThis.setTimeout = /** @type {any} */ ((done) => setImmediate(done));
test.after(() => { globalThis.fetch = realFetch; globalThis.setTimeout = realTimeout; });
/** Keeps the import lines out of the test output. */
console.log = () => {};

/** The importer with one Shelly outlet on an empty power log. */
function build() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE power_log (hour TEXT, key TEXT, role TEXT, wh REAL, printing_wh REAL, UNIQUE (hour, key))');
  const cloud = createShellyCloud({ db, getSettings: () => ({ shelly_cloud_server: 'shelly-1-eu.shelly.cloud', shelly_cloud_key: 'k-secret' }),
    HttpError: class extends Error {}, keyOf: () => '192.0.2.5#0', outlets: new Map(), powerConfig: () => ({ map: { '192.0.2.5#0': 'printer' } }),
    /** Settings are not saved here. */
    shellyGet: async () => ({ mac: 'AA:BB:CC:00:11:22' }) }, { setSetting: () => {} });
  return { db, cloud };
}
/** Run an import to its end. @param {ReturnType<typeof build>['cloud']} cloud */
async function importAll(cloud) {
  await cloud.cloudImport('2026-12-20');
  while (cloud.publicCloud().running) await new Promise((r) => setImmediate(r));
  return cloud.publicCloud();
}
const FAILURES = [
  ['not reachable', () => Promise.reject(new TypeError('fetch failed')), /nicht erreichbar/],
  ['too slow', () => Promise.reject(new DOMException('aborted', 'TimeoutError')), /keine Antwort/],
  ['wrong key', () => Response.json({ isok: false, errors: { invalid_auth_key: 'x' } }, { status: 401 }), /Schlüssel stimmt nicht/],
  ['rate limit', () => new Response('{}', { status: 429 }), /Zu viele Anfragen/],
  ['login page', () => new Response('<html>Anmelden</html>'), /Unverständliche Antwort/],
  ['no data', () => Response.json({ isok: true, data: {} }), /keine Verbrauchsdaten/],
  /** A body whose connection breaks while it is read. */
  ['connection cut', () => new Response(new ReadableStream({ start(c) { c.error(new Error('terminated')); } })), /mittendrin abgebrochen/],
];
for (const [name, answer, words] of FAILURES) {
  test(`Shelly Cloud, ${name}: said in words, nothing written, the next try works`, async () => {
    const { db, cloud } = build();
    /** Stand-in: fails the given way. */
    globalThis.fetch = async () => answer();
    const tested = await cloud.cloudTest();
    assert.equal(tested.ok, false);
    assert.match(tested.error, words);
    assert.doesNotMatch(tested.error, /fetch failed|terminated|k-secret/);
    const state = await importAll(cloud);
    assert.match(state.log.join(), words);
    assert.match(state.done, /^0,0 kWh übernommen · 1 Dose/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM power_log').get().n, 0);
    /** Stand-in: the cloud is back. */
    globalThis.fetch = async () => Response.json({ data: { interval: 'hour', history: [{ datetime: '2026-12-21 10:00:00', consumption: 5 }] } });
    assert.match((await importAll(cloud)).done, /kWh übernommen$/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM power_log').get().n, 1);
  });
}
