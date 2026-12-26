// Home Assistant: sensors over MQTT and REST, add-on repository

import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { createHomeAssistant } from '../../layerholm/lib/power/homeassistant.js';
import { exporterOf } from './ha-exporter.mjs';
import { publishPacket, readRemainingLength } from '../../layerholm/lib/printers/mqtt-packets.js';
import http from 'node:http';
import { createPv } from '../../layerholm/lib/power/pv.js';
import { mqttPackets } from '../fake-bambu.mjs';
import { waitUntil } from '../helpers.mjs';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// ---------- ha mqtt ----------
// Home Assistant over MQTT against a small broker on this machine: the sensors are announced and sent, Home Assistant's restart gets them
// again, a vanished sensor is removed (and only that one), "off" says goodbye, and wrong input or a password of "-" is handled.

/** Wait until the condition holds (at most 3 s). @param {() => boolean} fn */
const until = async (fn) => { for (let i = 0; i < 300 && !fn(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(fn(), String(fn)); };

/** Broker stand-in: answers CONNECT and records what is published. */
async function broker() {
  const b = { got: [], socket: null, packets: [], connects: 0 };
  b.server = net.createServer((s) => {
    b.socket = s;
    let buffer = Buffer.alloc(0);
    s.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (let r = readRemainingLength(buffer); r && buffer.length >= r.start + r.len; r = readRemainingLength(buffer)) {
        const type = buffer[0] >> 4, body = buffer.subarray(r.start, r.start + r.len);
        b.packets.push({ type, body: Buffer.from(body) });
        if (type === 1) { b.connects++; s.write(Buffer.from([0x20, 2, 0, 0])); }
        if (type === 3) { const n = body.readUInt16BE(0); b.got.push({ topic: body.subarray(2, 2 + n).toString(), msg: body.subarray(2 + n).toString() }); }
        buffer = buffer.subarray(r.start + r.len);
      }
    });
    s.on('error', () => {});
  });
  await new Promise((r) => b.server.listen(0, '127.0.0.1', () => r(undefined)));
  b.port = /** @type {any} */ (b.server.address()).port;
  return b;
}

const SENSORS = [{ id: 'stock', name: 'Bestand', state: 3, unit: 'Stk' }, { id: 'ams', name: 'AMS', state: true, binary: true }];

test('sensors are announced, sent again after a restart of Home Assistant, a vanished one is removed', async () => {
  const b = await broker();
  let list = SENSORS;
  const { ha, db } = exporterOf(() => list);
  try {
    const saved = ha.save({ enabled: true, mode: 'mqtt', host: '127.0.0.1', port: b.port, pass: 's3cret', user: 'u' });
    assert.ok(!JSON.stringify(saved).includes('s3cret'), 'the password never goes back');
    await until(() => b.got.some((m) => m.topic === 'layerholm/ams/state'));
    /** Topics received so far. */
    const topics = () => b.got.map((m) => m.topic);
    assert.ok(topics().includes('homeassistant/sensor/layerholm/stock/config') && topics().includes('homeassistant/binary_sensor/layerholm/ams/config'));
    assert.equal(b.got.find((m) => m.topic === 'layerholm/stock/state').msg, '3');
    assert.equal(b.got.find((m) => m.topic === 'layerholm/status').msg, 'online');
    assert.ok(b.packets[0].body.includes('s3cret'), 'the broker gets the password in CONNECT');
    list = [SENSORS[0]];
    await restartAndGoodbye(b, ha);
  } finally { ha.stop(); b.server.close(); db.close(); }
});

/**
 * Home Assistant restarts after a sensor vanished; then the export is switched off.
 * @param {any} b broker stand-in
 * @param {any} ha export under test
 */
async function restartAndGoodbye(b, ha) {
  b.got.length = 0;
  b.socket.write(publishPacket('homeassistant/status', 'online'));
  await until(() => b.got.some((m) => m.topic === 'layerholm/stock/state'));
  const removed = b.got.filter((m) => m.msg === '' && m.topic.endsWith('/config')).map((m) => m.topic);
  assert.deepEqual(removed, ['homeassistant/binary_sensor/layerholm/ams/config']);
  b.got.length = 0;
  b.socket.write(publishPacket('other/status', 'online'));
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(b.got.length, 0, 'another topic is not answered');
  ha.stop();
  await until(() => b.packets.some((p) => p.type === 14));
  assert.ok(b.got.some((m) => m.topic === 'layerholm/status' && m.msg === 'offline'));
}

test('wrong input is refused and changes nothing; "-" deletes the password, empty keeps it', () => {
  const { ha, db } = exporterOf(() => []);
  /** Stored settings as text. */
  const stored = () => db.prepare('SELECT key, value FROM settings ORDER BY key').all().map((r) => `${r.key}=${r.value}`);
  for (const body of [{ host: 'ein host' }, { port: 70000 }, { user: 'a b' }, { interval: 5 }, { enabled: true, host: '' }, { mode: 'rest', enabled: true }]) {
    assert.throws(() => ha.save(body), (e) => e.status === 400, JSON.stringify(body));
  }
  assert.deepEqual(stored(), []);
  ha.save({ pass: 's3cret' });
  ha.save({ pass: '' });
  assert.ok(stored().some((s) => s.startsWith('ha_mqtt_pass=')));
  ha.save({ pass: '-' });
  assert.ok(!stored().some((s) => s.startsWith('ha_mqtt_pass=')));
  ha.stop();
});

// ---------- ha standin ----------
// Home Assistant as it really answers, for the sensor export (MQTT discovery and REST) and the readers of single states.
// Sources: home-assistant.io/integrations/mqtt and /integrations/sensor.mqtt (discovery, default_entity_id; object_id stops working in
// 2026.4), contributors.home-assistant.io/core/internals/rest-api (GET /api/ answers {"message": "API running."}, 200/201 on states).

const SENSORS_HA_STANDIN = [{ id: 'stock_pla', name: 'Lager PLA', state: 12, unit: 'kg' }, { id: 'ams', name: 'AMS', state: true, binary: true }];

/** Export part with settings in memory. @param {Record<string, any>} ha stored ha_export @param {Record<string, any>} [more] further settings */
function exporter(ha, more = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  /** Stored settings plus what the export saved. */
  const settings = () => ({ ha_export: ha, ui: { features: { homeassistant: true } }, ...more,
    ...Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(String(r.value))])) });
  /** Settings in memory; refusals carry the message only. */
  return createHomeAssistant({ db, getSettings: settings, HttpError: /** @type {any} */ (class extends Error { constructor(s, m) { super(m); } }),
    collect: () => SENSORS_HA_STANDIN });
}

/** Broker: answers CONNECT with the code (or breaks off / stays silent) and records publishes. @param {import('node:test').TestContext} t @param {number|'cut'|'silent'} answer */
async function brokerHaStandin(t, answer) {
  const published = /** @type {{ topic: string, msg: string }[]} */ ([]);
  const open = new Set();
  const srv = net.createServer((s) => {
    open.add(s);
    let buf = Buffer.alloc(0);
    s.on('error', () => { /* end of the test */ });
    s.on('data', (d) => {
      buf = mqttPackets(Buffer.concat([buf, d]), (type, body) => {
        if (type === 1 && answer === 'cut') return void s.resetAndDestroy();
        if (type === 1 && answer !== 'silent') s.write(Buffer.from([0x20, 2, 0, answer]));
        if (type === 3) published.push({ topic: body.subarray(2, 2 + body.readUInt16BE(0)).toString(), msg: body.subarray(2 + body.readUInt16BE(0)).toString() });
      });
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(null)));
  t.after(() => { for (const s of open) s.destroy(); srv.close(); });
  return { port: /** @type {net.AddressInfo} */ (srv.address()).port, published };
}

/** Home Assistant's rule for the entity ID of a discovered entity. @param {string} kind @param {Record<string, any>} config */
const entityIdOf = (kind, config) => config.default_entity_id
  || `${kind}.${`${config.device.name} ${config.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`; // object_id is ignored since 2026.4

test('MQTT-Discovery: Home Assistant vergibt genau die Entity-ID, die die App nennt', async (t) => {
  const b = await brokerHaStandin(t, 0);
  const ha = exporter({ enabled: true, mode: 'mqtt', host: '127.0.0.1', port: b.port });
  ha.restart();
  t.after(() => ha.stop());
  assert.ok(await waitUntil(() => b.published.filter((m) => m.topic.endsWith('/config')).length === 2));
  for (const m of b.published.filter((x) => x.topic.endsWith('/config'))) {
    const [, kind, node, id] = m.topic.split('/');
    assert.match(`${node}${id}`, /^[a-zA-Z0-9_-]+$/); // both topic parts before /config: only these characters
    const sensor = SENSORS_HA_STANDIN.find((s) => s.id === id);
    assert.equal(entityIdOf(kind, JSON.parse(m.msg)), ha.entityId(/** @type {any} */ (sensor)));
  }
});

for (const [answer, reason] of /** @type {const} */ ([[4, /Benutzer oder Passwort falsch/], [5, /Nicht berechtigt/], ['cut', /^Broker 127\.0\.0\.1:\d+ hat die Verbindung beendet/],
  ['silent', /antwortet nicht/]])) {
  test(`Verbindungstest MQTT: ${answer} nennt den Grund auf Deutsch`, { timeout: 30000 }, async (t) => {
    const b = await brokerHaStandin(t, answer);
    const ha = exporter({ enabled: false, mode: 'mqtt', host: '127.0.0.1', port: b.port });
    t.after(() => ha.stop());
    await assert.rejects(ha.test(), (/** @type {Error} */ e) => reason.test(e.message));
  });
}

/** Home Assistant REST stand-in. @param {import('node:test').TestContext} t @param {(q: http.IncomingMessage, r: http.ServerResponse) => void} handler */
async function rest(t, handler) {
  const srv = http.createServer(handler);
  await new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(null)));
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  return `http://127.0.0.1:${/** @type {net.AddressInfo} */ (srv.address()).port}`;
}
/** Connection test of the REST way against a stand-in. @param {string} url @param {import('node:test').TestContext} t */
function restExport(url, t) {
  const ha = exporter({ enabled: false, mode: 'rest' }, { ha_url: url, ha_token: 'tok' });
  t.after(() => ha.stop());
  return ha.test();
}

test('Verbindungstest REST: nur ein Home Assistant gilt als erreichbar', async (t) => {
  const real = await rest(t, (q, r) => (q.headers.authorization === 'Bearer tok' ? r.end('{"message":"API running."}') : (r.writeHead(401), r.end('401: Unauthorized'))));
  assert.match((await restExport(real, t)).message, /sensor\.layerholm_/);
  const router = await rest(t, (q, r) => r.end('<html>Login</html>'));
  await assert.rejects(restExport(router, t), /^Error: Home Assistant: unverständliche Antwort/);
  const other = await rest(t, (q, r) => r.end('{"status":"ok"}'));
  await assert.rejects(restExport(other, t), /^Error: Home Assistant: Unter der Adresse antwortet kein Home Assistant/);
  const denied = await rest(t, (q, r) => { r.writeHead(401); r.end(); });
  await assert.rejects(restExport(denied, t), /Token abgelehnt/);
});

test('REST-Senden an einen nicht antwortenden Home Assistant: deutscher Grund im Status', { timeout: 40000 }, async (t) => {
  const silent = await rest(t, () => {});
  const ha = exporter({ enabled: true, mode: 'rest' }, { ha_url: silent, ha_token: 'tok' });
  ha.restart();
  t.after(() => ha.stop());
  assert.ok(await waitUntil(() => /** @type {any} */ (ha.publicConfig()).status.ok === false, 25000));
  assert.equal(/** @type {any} */ (ha.publicConfig()).status.error, 'Home Assistant: keine Antwort in der vorgegebenen Zeit. Prüf die Adresse und die Verbindung.');
});

test('PV-Sensor: eine Antwort, die kein JSON ist, nennt den Grund', async (t) => {
  const url = await rest(t, (q, r) => r.end('<html>'));
  const pv = createPv({ getSettings: () => ({ ha_url: url, ha_token: 't', pv_sensor: { enabled: true, entity: 'sensor.netz' }, ui: { features: { pv: true } } }) });
  await assert.rejects(pv.test({ entity: 'sensor.netz' }), /Home Assistant: unverständliche Antwort/);
});

// ---------- ha repository ----------
// R32 E1a: The add-on repository for Home Assistant is a repository.yaml in the root (the Supervisor documentation requires this and finds
// add-ons at any depth). Control check: if the file sits in homeassistant/, without url or without name, this test is red.

/** Path in the project. @param {string} rel path from the root @returns {string} full path */
function root(rel) { return fileURLToPath(new URL(`../../${rel}`, import.meta.url)); }

test('repository.yaml liegt in der Wurzel, mit Name und Adresse des Repos', () => {
  const text = fs.readFileSync(root('repository.yaml'), 'utf8');
  assert.match(text, /^name: Layerholm$/m);
  assert.match(text, /^url: https:\/\/github\.com\/layerholm\/layerholm$/m);
  assert.ok(!fs.existsSync(root('homeassistant/repository.yaml')), 'die alte Stelle ist leer');
});

// source guard: Home Assistant reads these add-on files; no Home Assistant here, so place and slug are checked
test('das Add-on liegt unter homeassistant/layerholm mit config.yaml und Dockerfile (Supervisor findet es in beliebiger Tiefe)', () => {
  assert.match(fs.readFileSync(root('homeassistant/layerholm/config.yaml'), 'utf8'), /^slug: layerholm$/m);
  assert.ok(fs.existsSync(root('homeassistant/layerholm/Dockerfile')));
});
