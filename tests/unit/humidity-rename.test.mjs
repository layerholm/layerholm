// Humidity values after renaming a storage location: the last reading stands under the new name at once, and a query that is
// still running logs under the new name. Home Assistant is a stand-in for fetch, nothing leaves the computer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createStockHumidity } from '../../layerholm/lib/inventory/stock-humidity.js';
import { renamePlaceCopies } from '../../layerholm/lib/db/location-names.js';
import { nameKey } from '../../layerholm/lib/util/name-key.js';

/** Database with one storage location that has a sensor. @returns {DatabaseSync} */
function store() {
  const db = new DatabaseSync(':memory:');
  db.function('namekey', (v) => nameKey(v));
  db.function('sortkey', (v) => String(v ?? ''));
  db.exec(`CREATE TABLE locations (id INTEGER PRIMARY KEY, name TEXT, parent_id INTEGER, is_dry INTEGER, sort INTEGER, position INTEGER);
    CREATE TABLE loc_sensors (location TEXT PRIMARY KEY, entity TEXT, max_rh REAL);
    CREATE TABLE humidity_log (location TEXT NOT NULL, ts TEXT NOT NULL, rh REAL, temp REAL);
    INSERT INTO locations (id, name) VALUES (1, 'Box Alt')`);
  return db;
}

/** The area with its routes. @param {DatabaseSync} db @param {any[]} told notifications */
function humidity(db, told) {
  /** The connection to Home Assistant, never reached. */
  const settings = () => ({ ha_url: 'http://ha.invalid:8123', ha_token: 'test' });
  const area = createStockHumidity(/** @type {any} */ ({ db, getSettings: settings, HttpError: Error, featOn: () => true,
    /** Keeps the answer of the route. */
    send: (res, _status, body) => { res.body = body; }, readBody: async (req) => req.body, notifyQuietly: (...a) => told.push(a) }));
  /** Call a route. @returns {Promise<any>} */
  const call = async (method, action, body) => { const res = /** @type {any} */ ({}); await area.handleRoutes({ method, body }, res, action); return res.body; };
  return { ...area, call };
}

/** Run with Home Assistant answering 71 %. @param {() => void} beforeAnswer runs while the query is on its way @param {() => Promise<void>} run */
async function withSensor(beforeAnswer, run) {
  const real = globalThis.fetch;
  /** Stand-in for Home Assistant. */
  globalThis.fetch = async (url) => {
    beforeAnswer();
    return Response.json({ entity_id: decodeURIComponent(String(url).split('/').pop()), state: '71' });
  };
  try { await run(); } finally { globalThis.fetch = real; }
}

/** Rename the place as the app does. @param {DatabaseSync} db @param {string} [name] new name */
function rename(db, name = 'Box Neu') {
  renamePlaceCopies(db, 'Box Alt', name);
  db.prepare('UPDATE locations SET name = ?').run(name);
}

test('the last reading stands under the new name at once, without another query', async () => {
  const db = store();
  await withSensor(() => { }, async () => {
    const area = humidity(db, []);
    await area.call('PUT', 'sensors', { location: 'Box Alt', entity: 'sensor.box_humidity', max_rh: 40 });
    rename(db);
    assert.deepEqual(area.statusList().map((s) => [s.loc, s.rh]), [['Box Neu', 71]]);
    const view = await area.call('GET', '');
    assert.deepEqual(view.sensors.map((s) => [s.location, s.rh, s.week.length]), [['Box Neu', 71, 1]]);
  });
});

test('a query that runs while the place is renamed logs and notifies under the new name', async () => {
  const db = store(), told = [];
  let renaming = false;
  await withSensor(() => { if (renaming) { renaming = false; rename(db); } }, async () => {
    const area = humidity(db, told);
    await area.call('PUT', 'sensors', { location: 'Box Alt', entity: 'sensor.box_humidity', max_rh: 40 });
    told.length = 0;
    renaming = true;
    await area.call('POST', 'refresh');
    assert.deepEqual(db.prepare('SELECT DISTINCT location FROM humidity_log').all().map((r) => r.location), ['Box Neu']);
    assert.match(told.at(-1)[2].text, /^Box Neu: 71 %/);
    assert.deepEqual(area.statusList().map((s) => s.loc), ['Box Neu']);
  });
});
