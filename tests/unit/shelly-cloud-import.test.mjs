// Import of old consumption from the Shelly Cloud (electricity costs): only hours before the own recording are written, nothing is
// overwritten, kWh is turned into Wh, one outlet that fails does not stop the others, and the key never comes back to the browser.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createShellyCloud } from '../../layerholm/lib/power/shelly-cloud.js';
import { setTimeZone } from '../../layerholm/lib/util/util.js';
import { HttpError } from './http-fakes.mjs';

/** Import part with a database, settings and a stand-in cloud. */
function world() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE power_log (hour TEXT NOT NULL, key TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', wh REAL NOT NULL DEFAULT 0,
      printing_wh REAL NOT NULL DEFAULT 0, PRIMARY KEY (hour, key))`);
  const settings = {};
  const cloud = createShellyCloud(/** @type {any} */ ({ db, HttpError, getSettings: () => settings, keyOf: () => null,
    powerConfig: () => ({ map: { '10.0.0.1#0': 'printer:1', '10.0.0.2#0': 'dryer', '10.0.0.3#0': 'other', 'switch.ha:1#0': 'printer:2' } }),
    outlets: new Map([['10.0.0.1#0', { wh: 12000 }]]), // the lifetime counter says: the cloud values are kWh
    /** No outlet is read here. */
    shellyGet: async (ip) => { if (ip === '10.0.0.2') throw new Error('nicht erreichbar'); return { mac: 'AA:BB:CC' }; } }),
  /** Store one setting. */
  { setSetting: (k, v) => { settings[k] = v; } });
  return { db, settings, cloud };
}

test('server and key: only Shelly Cloud servers, the key is not shown, "-" deletes it', () => {
  const { cloud, settings, db } = world();
  assert.throws(() => cloud.saveCloud({ server: 'http://192.168.1.1' }), (e) => e.status === 400);
  const saved = cloud.saveCloud({ server: 'https://shelly-136-eu.shelly.cloud/', key: ' s3cret ' });
  assert.deepEqual([saved.server, saved.key_set, JSON.stringify(saved).includes('s3cret')], ['shelly-136-eu.shelly.cloud', true, false]);
  cloud.saveCloud({ key: '' });
  assert.equal(settings.shelly_cloud_key, 's3cret', 'an empty field keeps the key');
  db.exec("INSERT INTO settings VALUES ('shelly_cloud_key', '\"s3cret\"')");
  cloud.saveCloud({ key: '-' });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'shelly_cloud_key'").get().n, 0);
});

test('import without access data is refused', async () => {
  const { cloud } = world();
  await assert.rejects(cloud.cloudImport('2026-12-01'), (e) => e.status === 400 && /Server und Schlüssel/.test(e.message));
});

/** Answer of the stand-in cloud: local hours. */
const HOURS = [{ datetime: '2026-12-18 09:00:00', consumption: 1.5 }, { datetime: '2026-12-19 11:00:00', consumption: 1.5 },
  { datetime: '2026-12-20 12:00:00', consumption: 9 }, { datetime: '2026-12-18 10:00:00', missing: true }];

/**
 * Import with a stand-in for the cloud and a fake clock, until it has finished.
 * @param {any} cloud import under test
 * @param {{ data?: any[], now?: string, from?: string }} [case_] answer of the cloud, time of the fake clock, first day asked for
 * @returns {Promise<string[]>} addresses asked
 */
async function runImport(cloud, { data = HOURS, now = '2026-12-21T12:00:00Z', from = '2026-12-17' } = {}) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = /** @type {any} */ (async (url) => {
    asked.push(String(url));
    return new Response(JSON.stringify({ interval: 'hour', data }));
  });
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse(now) });
  try {
    await cloud.cloudImport(from);
    await assert.rejects(cloud.cloudImport(from), (e) => e.status === 409);
    for (let i = 0; i < 50 && cloud.publicCloud().running; i++) await pass();
  } finally { globalThis.fetch = real; mock.timers.reset(); }
  return asked;
}

/** Let the pending work run, then move the fake clock past the pause between two queries. */
async function pass() {
  for (let k = 0; k < 10; k++) await new Promise((r) => setImmediate(r));
  mock.timers.tick(1200);
}

test('import writes only the time before the own recording and keeps what is there', async () => {
  const { db, cloud } = world();
  cloud.saveCloud({ server: 'shelly-1-eu.shelly.cloud', key: 'k' });
  db.exec(`INSERT INTO power_log (hour, key, role, wh) VALUES ('2026-12-20T10', '10.0.0.1#0', 'printer:1', 77),
    ('2026-12-19T10', '10.0.0.1#0', 'printer:1', 55)`);
  const asked = await runImport(cloud);
  const state = cloud.publicCloud();
  assert.equal(state.running, false);
  assert.match(state.done, /1 Dose\(n\) mit Fehler/);
  const rows = db.prepare('SELECT key, wh, hour FROM power_log ORDER BY hour').all().map((r) => `${r.key} ${r.wh}`);
  // own hours stay (55 and 77 Wh); of the cloud only what lies before the first own hour, in Wh; missing values and hours after it are dropped
  assert.deepEqual(rows, ['10.0.0.1#0 1500', '10.0.0.1#0 55', '10.0.0.1#0 77']);
  assert.ok(asked.every((u) => u.includes('id=aabbcc')), 'only the Shelly outlet is asked, not "other" and not Home Assistant');
});

test('a local hour of the cloud is read with the offset of that hour on the days the clocks change', async () => {
  setTimeZone('Europe/Berlin');
  for (const [day, now, utc] of [['2027-03-28', '2027-03-30', '2027-03-28T00'], ['2027-10-31', '2027-11-02', '2027-10-30T23']]) {
    const { db, cloud } = world();
    cloud.saveCloud({ server: 'shelly-1-eu.shelly.cloud', key: 'k' });
    await runImport(cloud, { data: [{ datetime: `${day} 01:00:00`, consumption: 1 }], now: `${now}T12:00:00Z`, from: day });
    assert.equal(db.prepare('SELECT hour FROM power_log LIMIT 1').get()?.hour, utc, day);
  }
});
