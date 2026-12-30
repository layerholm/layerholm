// Values from Home Assistant that are empty, "unknown" or "unavailable" are no value: nothing may be stored or shown as 0.
// Home Assistant is a stand-in for fetch, nothing leaves the computer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createStockHumidity } from '../../layerholm/lib/inventory/stock-humidity.js';
import { createPv } from '../../layerholm/lib/power/pv.js';
import { createPowerSources, suggestHaOutlets } from '../../layerholm/lib/power/powersrc.js';
import { sensorPrice } from '../../layerholm/lib/power/tariff.js';
import { haSaid } from '../../layerholm/lib/util/util.js';
import { nameKey } from '../../layerholm/lib/util/name-key.js';

const HA = { ha_url: 'http://ha.invalid:8123', ha_token: 'test' };
const NO_VALUES = ['', ' ', 'unknown', 'unavailable', null];
/** Settings that name the stand-in. @returns {typeof HA} */
const settings = () => HA;

/** Home Assistant answers each entity with its state. @param {any} t test @param {(entity: string) => [any, string?]} of state and unit */
function answering(t, of) {
  t.mock.method(globalThis, 'fetch', async (/** @type {string} */ url) => {
    const entity = decodeURIComponent(String(url).split('/').pop() || ''), [state, unit] = of(entity);
    return Response.json({ entity_id: entity, state, attributes: { unit_of_measurement: unit } });
  });
}

/** One storage location with the sensor box. @returns {DatabaseSync} */
function store() {
  const db = new DatabaseSync(':memory:');
  db.function('namekey', (v) => nameKey(v));
  db.function('sortkey', (v) => String(v ?? ''));
  db.exec(`CREATE TABLE locations (id INTEGER PRIMARY KEY, name TEXT, parent_id INTEGER, is_dry INTEGER, sort INTEGER, position INTEGER);
    CREATE TABLE loc_sensors (location TEXT PRIMARY KEY, entity TEXT, max_rh REAL);
    CREATE TABLE humidity_log (location TEXT NOT NULL, ts TEXT NOT NULL, rh REAL, temp REAL);
    INSERT INTO loc_sensors VALUES ('Box', 'sensor.box_humidity', 40)`);
  return db;
}
/** Answer, body and messages of the route are of no interest here. */
const QUIET = {
  /** Nothing is sent. */
  send: () => { },
  /** No body. */
  readBody: async () => ({}),
  /** No message. */
  notifyQuietly: () => { },
};
/** Query all sensors once. @param {DatabaseSync} db @returns {Promise<any[]>} the logged readings */
async function poll(db) {
  const area = createStockHumidity(/** @type {any} */ ({ db, getSettings: settings, HttpError: Error, featOn: () => true, ...QUIET }));
  await area.handleRoutes({ method: 'POST' }, {}, 'refresh');
  return db.prepare('SELECT rh, temp FROM humidity_log').all().map((r) => [r.rh, r.temp]);
}

test('humidity: no value is never logged as 0 %, nor an empty temperature as 0 degrees', async (t) => {
  for (const nothing of NO_VALUES) {
    answering(t, () => [nothing]);
    assert.deepEqual(await poll(store()), [], `humidity „${nothing}“`);
    answering(t, (entity) => [entity.endsWith('humidity') ? '50' : nothing]);
    assert.deepEqual(await poll(store()), [[50, null]], `temperature „${nothing}“`);
  }
});

test('solar surplus: an empty grid sensor is no 0 W', async (t) => {
  /** Solar surplus switched on, with the grid sensor. */
  const solar = () => ({ ...HA, pv_enabled: 1, ha_grid_entity: 'sensor.grid' });
  const pv = createPv({ getSettings: solar });
  for (const nothing of NO_VALUES) {
    answering(t, () => [nothing, 'W']);
    assert.equal((await pv.poll())?.w, null, `„${nothing}“`);
  }
});

test('power and energy: an empty sensor is no reading of 0', async (t) => {
  /** The meter as last stored: 5 kWh. */
  const stored = () => 5000;
  const sources = createPowerSources({ getSettings: settings, getMeter: stored });
  for (const nothing of NO_VALUES) {
    answering(t, () => [nothing, 'W']);
    await assert.rejects(() => sources.read('ha:sensor.power'), /keine Leistung/, `power „${nothing}“`);
    answering(t, (entity) => (entity === 'sensor.power' ? ['100', 'W'] : [nothing, 'kWh']));
    const [reading] = await sources.read('ha:sensor.power|sensor.energy');
    assert.ok(reading.wh >= 5000, `energy „${nothing}“ keeps the meter (${reading.wh})`);
    const list = suggestHaOutlets(/** @type {any} */ ([{ entity_id: 'sensor.plug_power', state: nothing, attributes: { unit_of_measurement: 'W' } }]));
    assert.equal(list.outlets[0].watts, null, `suggestion „${nothing}“`);
  }
});

test('outlet: a switch that Home Assistant cannot reach is not shown as off while the printer draws power', async (t) => {
  const sources = createPowerSources({ getSettings: settings, getMeter: () => 0 });
  for (const [state, watts, on] of [['unavailable', '120', true], ['unknown', '120', true], ['unavailable', '0', false], ['off', '120', false], ['on', '0', true]]) {
    answering(t, (entity) => (entity.startsWith('switch.') ? [state] : [watts, 'W']));
    const [reading] = await sources.read('ha:sensor.power|switch.plug');
    assert.equal(reading.on, on, `switch „${state}“, ${watts} W`);
  }
});

test('an empty value is named as such, a word is quoted', () => {
  assert.equal(haSaid(''), 'Sensor meldet keinen Wert');
  assert.equal(haSaid(null), 'Sensor meldet keinen Wert');
  assert.equal(haSaid('unknown'), 'Sensor meldet „unknown“ statt einer Zahl');
  assert.throws(() => sensorPrice({ state: ' ' }), /^Error: Sensor meldet keinen Wert$/);
});
