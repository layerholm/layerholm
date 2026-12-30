// Sensors from Home Assistant on a printer: what a state reads like, when a dash stands instead, one request for all printers,
// never waiting for Home Assistant, and who may see and set up. Home Assistant is a stand-in on 127.0.0.1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { valueText } from '../../layerholm/lib/power/sensor-words.js';
import { createStatesCache, readingOf, sensorsOf, REFRESH_MS, ANSWER_MAX_MS } from '../../layerholm/lib/power/printer-sensors.js';
import { startServer, client, setFeatures, lineRead, waitUntil } from '../helpers.mjs';
import { startFakeHaStates, haState, FAKE_HA_TOKEN } from '../fake-ha-states.mjs';

const ON_OFF = [['binary_sensor.d', 'on', 'door', 'Offen'], ['binary_sensor.d', 'off', 'window', 'Zu'], ['binary_sensor.s', 'on', 'smoke', 'Rauch'],
  ['input_boolean.x', 'off', undefined, 'Aus'], ['binary_sensor.u', 'on', 'something_new', 'An']];

test('a state as a person reads it', () => {
  for (const [entity, state, device_class, word] of ON_OFF) assert.equal(valueText(String(entity), { state, attributes: { device_class } }), word);
  assert.equal(valueText('sensor.t', { state: '23.456', attributes: { unit_of_measurement: '°C' } }), '23,46 °C');
  assert.equal(valueText('sensor.t', { state: '21.50', attributes: { unit_of_measurement: '°C' } }), '21,50 °C');
  assert.equal(valueText('sensor.p', { state: '1234', attributes: {} }), '1.234');
  assert.equal(valueText('sensor.w', { state: 'printing', attributes: {} }), 'printing');
});

const NOW = Date.now();
/** Reading of one state. @param {string} entity @param {object|null} state @param {Record<string, any>} [more] */
const read = (entity, state, more = {}) => readingOf({ entity, label: 'L' }, { states: new Map(state ? [[entity, state]] : []), error: null, ...more }, NOW);

test('dash with the reason instead of a missing value, a steady value stays', () => {
  const old = 7.5 * 3600e3;
  assert.deepEqual(read('sensor.t', haState('sensor.t', '21', { unit_of_measurement: '°C' }, 120e3)), { label: 'L', text: '21 °C', reason: null, age_s: 120 });
  assert.equal(read('sensor.t', haState('sensor.t', 'unavailable')).reason, 'nicht verfügbar');
  assert.equal(read('sensor.t', haState('sensor.t', 'unknown')).reason, 'kein Wert bekannt');
  assert.equal(read('sensor.t', haState('sensor.t', '')).reason, 'kein Wert bekannt');
  assert.equal(read('sensor.gone', null).reason, 'gibt es in Home Assistant nicht');
  assert.deepEqual(read('sensor.t', haState('sensor.t', '21', {}, old)), { label: 'L', text: '21', reason: null, age_s: old / 1000 }, 'the same number for hours');
  assert.equal(read('binary_sensor.d', haState('binary_sensor.d', 'off', { device_class: 'door' }, old)).text, 'Zu', 'a door reports only on change, too');
  assert.equal(read('sensor.t', haState('sensor.t', '21'), { error: 'Home Assistant nicht erreichbar' }).text, null);
});

test('stored entries: nothing but known sensors, at most four', () => {
  const list = ['sensor.a', 'switch.b', 'binary_sensor.c', 'sensor.d', 'sensor.e', 'sensor.f'].map((entity) => ({ entity, label: '' }));
  assert.deepEqual(sensorsOf({ ha_sensors: JSON.stringify(list) }).map((s) => s.entity), ['sensor.a', 'binary_sensor.c', 'sensor.d', 'sensor.e']);
  for (const broken of [null, 'x', '{}', '[null]']) assert.deepEqual(sensorsOf({ ha_sensors: broken }), []);
});

test('one request for everything, not again within the interval, nothing old shown', async (t) => {
  const ha = await startFakeHaStates([haState('sensor.a', '1')]);
  t.after(ha.stop);
  let now = 1000;
  const cache = createStatesCache(() => ({ ha_url: ha.url, ha_token: FAKE_HA_TOKEN }), () => now);
  const first = cache.read();
  assert.deepEqual([first.pending, first.states], [true, null]);
  cache.read();
  await first.done;
  assert.deepEqual([ha.hits, cache.read().states?.size, cache.read().pending], [1, 1, false]);
  now += REFRESH_MS - 1;
  cache.read();
  assert.equal(ha.hits, 1, 'still fresh');
  now += 1;
  await cache.read().done;
  assert.equal(ha.hits, 2);
  now += ANSWER_MAX_MS;
  assert.deepEqual([cache.read().pending, cache.read().states], [true, null], 'nobody looked for two minutes');
});

test('a broken Home Assistant gives the reason and keeps nobody waiting', async (t) => {
  const ha = await startFakeHaStates([haState('sensor.a', '1')]);
  t.after(ha.stop);
  let now = 0;
  const settings = { ha_url: ha.url, ha_token: FAKE_HA_TOKEN };
  const cache = createStatesCache(() => settings, () => now);
  /** Ask and wait for the next answer. */
  const next = async () => { now += REFRESH_MS; await cache.read().done; return cache.read(); };
  assert.equal((await next()).states?.size, 1);
  ha.states = [haState('sensor.a', '1', { friendly_name: 'Raum' })];
  await next();
  ha.mode = 500;
  assert.equal(readingOf({ entity: 'sensor.a', label: '' }, await next(), Date.now()).label, 'Raum', 'the name stays, not the value');
  assert.deepEqual(await next().then((a) => [a.states, a.error]), [null, 'Home Assistant antwortet mit 500'], 'the value of before is gone');
  ha.mode = 401;
  assert.equal((await next()).error, 'Zugangsschlüssel von Home Assistant ungültig');
  ha.mode = 'hang';
  now += ANSWER_MAX_MS;
  assert.equal(cache.read().pending, true, 'returns at once');
  settings.ha_url = 'http://127.0.0.1:1';
  assert.equal(cache.read().states, null, 'another address: nothing of the old one');
});

test('without a connection there is no request', () => {
  assert.equal(createStatesCache(() => ({})).read().error, 'Home Assistant ist nicht verbunden');
});

const STATES = [haState('sensor.room', '22.5', { unit_of_measurement: '°C', friendly_name: 'Raum <b>x</b>' }),
  haState('binary_sensor.door', 'on', { device_class: 'door', friendly_name: 'Tür' }), haState('switch.lamp', 'on')];

/** Server with an admin, a stand-in Home Assistant and printers. @param {number} [count] */
async function setup(count = 1) {
  const ha = await startFakeHaStates(STATES);
  const S = await startServer({ keepData: true });
  const call = client(S.H);
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await call('PUT', 'settings', { ha_url: ha.url, ha_token: FAKE_HA_TOKEN });
  const ids = [];
  for (let i = 0; i < count; i += 1) ids.push((await call('POST', 'printers', { name: `P${i}` })).body.id);
  /** End server and stand-in. */
  const stop = async () => { ha.stop(); await S.stop(); };
  return { S, call, ids, ha, stop };
}
/** A client signed in as a new account of this kind. @param {any} S @param {any} admin @param {string} userRole */
async function signedIn(S, admin, userRole) {
  const name = `${userRole}-account`, password = `${userRole}-passphrase-9876`;
  const own = client(S.H);
  await admin('POST', 'users', { name, password, role: userRole });
  await own('POST', 'auth/login', { name, password });
  return own;
}
/** Values once Home Assistant has answered. @param {any} call @returns {Promise<any>} */
async function values(call) {
  let answer;
  await waitUntil(async () => { answer = (await call('GET', 'printer/sensors')).body; return !answer.pending; });
  return answer.printers;
}
const PICK = [{ entity: 'binary_sensor.door', label: 'Werkstatt' }, { entity: 'sensor.room', label: '' }];

test('off by default; chosen in the order given, one request for all printers', async () => {
  const { call, ids, ha, stop } = await setup(3);
  try {
    assert.equal((await call('POST', 'printer/sensors', { id: ids[0], sensors: PICK })).status, 403);
    assert.deepEqual((await call('GET', 'printer/sensors')).body, { pending: false, printers: {} });
    assert.equal(ha.hits, 0);
    await setFeatures(call, { printer_sensors: true });
    for (const id of ids) assert.equal((await call('POST', 'printer/sensors', { id, sensors: PICK })).status, 200);
    const all = await values(call);
    assert.deepEqual(all[ids[2]].map((r) => [r.label, r.text]), [['Werkstatt', 'Offen'], ['Raum <b>x</b>', '22,5 °C']]);
    await values(call);
    assert.equal(ha.hits, 1);
    await setFeatures(call, { printer_sensors: false });
    assert.deepEqual((await call('GET', 'printer/sensors')).body.printers, {});
  } finally { await stop(); }
});

test('input is checked and the table API cannot write the column', async () => {
  const { S, call, ids: [id], stop } = await setup();
  try {
    await setFeatures(call, { printer_sensors: true });
    const bad = [[{ entity: 'switch.lamp', label: '' }], [...PICK, ...PICK], [{ entity: 'sensor.room', label: 'x'.repeat(31) }],
      [PICK[0], PICK[0]], 'sensor.room', Array(5).fill(PICK[0])];
    for (const sensors of bad) assert.equal((await call('POST', 'printer/sensors', { id, sensors })).status, 400, JSON.stringify(sensors).slice(0, 60));
    assert.equal((await call('POST', 'printer/sensors', { id: 999, sensors: [] })).status, 404);
    await call('PUT', `printers/${id}`, { ha_sensors: '[{"entity":"sensor.room"}]' });
    assert.equal(lineRead(S.data, 'SELECT ha_sensors FROM printers WHERE id = ?', id).ha_sensors, null);
    await call('POST', 'printer/sensors', { id, sensors: [PICK[0]] });
    await call('POST', 'printer/sensors', { id, sensors: PICK });
    await call('POST', 'printer/sensors', { id, sensors: [] });
    const logged = JSON.stringify((await call('GET', 'log')).body);
    assert.ok(logged.includes('P0: 1 Sensor aus Home Assistant') && logged.includes('P0: 2 Sensoren aus Home Assistant'), 'one and several in words');
    assert.equal(lineRead(S.data, 'SELECT ha_sensors FROM printers WHERE id = ?', id).ha_sensors, null);
  } finally { await stop(); }
});

test('view only sees the values and changes nothing; the access key stays on the server', async () => {
  const { S, call, ids: [id], stop } = await setup();
  try {
    await setFeatures(call, { printer_sensors: true });
    await call('POST', 'printer/sensors', { id, sensors: PICK });
    const viewer = await signedIn(S, call, 'view'), hand = await signedIn(S, call, 'workshop');
    assert.equal((await values(viewer))[id].length, 2);
    for (const other of [viewer, hand]) {
      assert.equal((await other('POST', 'printer/sensors', { id, sensors: [] })).status, 403);
      assert.equal((await other('GET', `printer/sensor-choices?id=${id}`)).status, 403);
    }
    const choices = await call('GET', `printer/sensor-choices?id=${id}`);
    assert.deepEqual(choices.body.choices.map((c) => c.entity), ['sensor.room', 'binary_sensor.door'], 'by name, no switches');
    for (const answer of [choices, await viewer('GET', 'printer/sensors'), await call('GET', 'settings')]) assert.ok(!answer.text.includes(FAKE_HA_TOKEN));
  } finally { await stop(); }
});

test('the list to choose from asks again after a failure', async () => {
  const { call, ids: [id], ha, stop } = await setup();
  try {
    await setFeatures(call, { printer_sensors: true });
    ha.mode = 500;
    assert.equal((await call('GET', `printer/sensor-choices?id=${id}`)).body.error, 'Home Assistant antwortet mit 500');
    ha.mode = 'ok';
    assert.equal((await call('GET', `printer/sensor-choices?id=${id}`)).body.choices.length, 2);
  } finally { await stop(); }
});

test('a hanging Home Assistant does not hold up the values', async () => {
  const { call, ids: [id], ha, stop } = await setup();
  try {
    await setFeatures(call, { printer_sensors: true });
    await call('POST', 'printer/sensors', { id, sensors: PICK });
    ha.mode = 'hang';
    const from = Date.now();
    const answer = (await call('GET', 'printer/sensors')).body;
    assert.ok(Date.now() - from < 2000, `answered after ${Date.now() - from} ms`);
    assert.deepEqual([answer.pending, answer.printers[id][0].text, answer.printers[id][0].reason], [true, null, 'noch keine Antwort']);
    assert.equal((await call('GET', 'printer/list')).status, 200);
  } finally { await stop(); }
});
