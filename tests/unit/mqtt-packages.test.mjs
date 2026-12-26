// Unit tests: shared MQTT packets (lib/printers/mqtt-packets.js) for Bambu printers and Home Assistant. Run: node --test tests/unit/
// The expected bytes come from the state before the merge (f9eaa09, one copy each in bambu.js and homeassistant.js);
// plus everything Home Assistant receives via MQTT and REST as check values (counterparts in the test, client ID hidden).
// The check values of the Home Assistant captures were recalculated: entities, topics and client ID start with layerholm (earlier capture: different start, otherwise the same).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import crypto from 'node:crypto';
import { mqttString, packet, publishPacket, subscribePacket } from '../../layerholm/lib/printers/mqtt-packets.js';
import { createHomeAssistant } from '../../layerholm/lib/power/homeassistant.js';

/**
 * sha256 (hex, shortened to 16 characters).
 * @param {Buffer} b
 * @returns {string}
 */
const checksum = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);

test('Pakete byte-genau wie vorher: Zeichenkette, PUBLISH mit/ohne retain, SUBSCRIBE, lange Längenfelder', () => {
  assert.equal(mqttString('Grüße/ä').toString('hex'), '000a4772c3bcc39f652fc3a4');
  assert.equal(publishPacket('layerholm/status', 'online', true).toString('hex'), '31180010' + Buffer.from('layerholm/status').toString('hex') + '6f6e6c696e65');
  assert.equal(publishPacket('device/1/request', 'x').toString('hex'), '301300106465766963652f312f7265717565737478');
  assert.equal(subscribePacket(1, 'homeassistant/status').toString('hex'), '821900010014686f6d65617373697374616e742f73746174757300');
  assert.equal(checksum(publishPacket('t', 'y'.repeat(200), true)), '4516c99d7aeaf4a2');
  assert.equal(checksum(publishPacket('t', 'z'.repeat(20000))), 'd7481bc1681c19cd');
  assert.equal(checksum(publishPacket('t', 'w'.repeat(3000000))), '85ea80dfbd2425cb');
  assert.equal(packet(0xc0, Buffer.alloc(0)).toString('hex'), 'c000');
});

test('Zeichenkette über 65 535 Byte wird abgelehnt statt ein kaputtes Längenfeld zu schicken', () => {
  assert.throws(() => mqttString('a'.repeat(65536)), RangeError);
  assert.equal(mqttString('a'.repeat(65535)).length, 65537);
});

const SENSORS = [
  { id: 'stock_pla', name: 'Lager PLA', state: 12.5, unit: 'kg', icon: 'mdi:printer-3d', state_class: 'measurement', attrs: { a: 1 } },
  { id: 'printer_on', name: 'Drucker an', state: true, binary: true, device_class: 'running' },
  { id: 'name_only', name: 'Nur Name', state: 'x', attrs: { icon: 'überschrieben' } },
  { id: 'umlaut', name: 'Größe ä', state: null, unit: '%', device_class: 'battery' },
];

/**
 * Run Home Assistant against a test counterpart and record everything that arrives.
 * @param {'mqtt'|'rest'} mode
 * @param {number} expected wait for this many bytes (at most 60 s, a passing test does not wait longer than needed)
 * @returns {Promise<Buffer>}
 */
async function record(mode, expected) {
  const data = [];
  const srv = mode === 'mqtt'
    ? net.createServer((s) => { s.on('data', (d) => { data.push(d); if (data.length === 1) s.write(Buffer.from([0x20, 2, 0, 0])); }); s.on('error', () => { /* Testende */ }); })
    : http.createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { data.push(Buffer.from(`${q.method} ${q.url}\n${b}\n`)); r.end('{}'); }); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(null)));
  const port = /** @type {import('node:net').AddressInfo} */ (srv.address()).port;
  const settings = { ha_export: { enabled: true, mode, host: '127.0.0.1', port, user: 'u', interval: 60 }, ha_mqtt_pass: 'p',
    ha_url: `http://127.0.0.1:${port}`, ha_token: 't', ui: { features: { homeassistant: true } } };
  const ha = createHomeAssistant({ db: /** @type {any} */ ({ prepare: () => ({ run() {} }) }), getSettings: () => settings, HttpError: /** @type {any} */ (Error),
    collect: () => SENSORS, version: '9.9' });
  ha.restart();
  for (let i = 0; i < 1200 && Buffer.concat(data).length < expected; i++) await new Promise((ok) => setTimeout(ok, 50));
  ha.stop(); srv.close(); srv.closeAllConnections?.();
  return Buffer.from(Buffer.concat(data).toString('latin1').replace(/layerholm-[0-9a-f]{6,}/g, 'layerholm-XXXXXX'), 'latin1');
}

test('Home Assistant über MQTT: CONNECT, online, Discovery und Zustände byte-genau wie vorher', async () => {
  const b = await record('mqtt', 2447);
  assert.equal(b.length, 2447);
  assert.equal(checksum(b), '8a74014cac6e9a20');
});

test('Themen und Client-Kennung beginnen mit layerholm', async () => {
  const b = (await record('mqtt', 2400)).toString('latin1');
  assert.ok(b.includes('layerholm/status'), 'Themen');
  assert.ok(b.includes('layerholm-XXXXXX'), 'Client-Kennung');
});

test('Home Assistant: fremder Broker kündigt ein 256-MB-Paket an → Verbindung wird beendet (Grenzen wie bei Bambu, A2-04)', async () => {
  let closed = false;
  const srv = net.createServer((s) => {
    s.once('data', () => {
      s.write(Buffer.from([0x20, 2, 0, 0])); // CONNACK
      s.write(Buffer.from([0x30, 0xff, 0xff, 0xff, 0x7f, 0, 1])); // PUBLISH with a length field of 256 MB, then only small pieces
    });
    s.on('close', () => { closed = true; });
    s.on('error', () => { /* Testende */ });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(null)));
  const port = /** @type {import('node:net').AddressInfo} */ (srv.address()).port;
  const settings = { ha_export: { enabled: true, mode: 'mqtt', host: '127.0.0.1', port, user: 'u', interval: 60 }, ha_mqtt_pass: 'p',
    ui: { features: { homeassistant: true } } };
  const ha = createHomeAssistant({ db: /** @type {any} */ ({ prepare: () => ({ run() {} }) }), getSettings: () => settings, HttpError: /** @type {any} */ (Error),
    collect: () => SENSORS, version: '9.9' });
  ha.restart();
  for (let i = 0; i < 1200 && !closed; i++) await new Promise((ok) => setTimeout(ok, 50));
  ha.stop(); srv.close(); srv.closeAllConnections?.();
  assert.ok(closed, 'die App beendet die Verbindung, statt auf 256 MB zu warten');
});

test('Home Assistant über REST: Attribute byte-genau wie vorher', async () => {
  const b = await record('rest', 645);
  assert.equal(b.length, 645);
  assert.equal(checksum(b), 'c46889383c44bff9');
});
