// Bambu printers: empty slots, message limits and a silent printer

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { mergeBambu, summarize, messageLimit, RAW_MAX } from '../../layerholm/lib/printers/printer-state.js';
import net from 'node:net';
import { createBambu } from '../../layerholm/lib/printers/bambu.js';
import tls from 'node:tls';
import { fakeBambu, redirectPorts } from '../fake-bambu.mjs';
import { certificateCheck } from '../../layerholm/lib/printers/printer-certificate.js';

// ---------- bambu ams empty ----------
// How a Bambu printer says that a slot is empty, and what must not be read that way. No official description of the messages: the forms
// are those of the Home Assistant integration greghesp/ha-bambulab (pybambu/models.py, const.py AMSTrayStateFlags).

/** A loaded slot. @param {string} id @param {object} [more] */
const spool = (id, more = {}) => ({ id, tray_type: 'PLA', tray_color: 'FF0000FF', tray_sub_brands: 'PLA Basic', remain: 80, ...more });
/** Full report: AMS 2 Pro (0) and a second one (1) with four spools each, AMS HT (128), external spool. */
const full = () => ({ print: { ams: { tray_exist_bits: 'ff', ams: [
  { id: '0', tray: ['0', '1', '2', '3'].map((i) => spool(i)) }, { id: '1', tray: ['0', '1', '2', '3'].map((i) => spool(i)) },
  { id: '128', tray: [spool('0')] }] }, vt_tray: spool('254'), vir_slot: [spool('254'), spool('255')] } });
/** State after the full report and further messages. @param {...any} messages */
const after = (...messages) => messages.reduce((raw, m) => mergeBambu(raw, m), mergeBambu({}, full()));
/** A partial message about one slot. @param {string} unit @param {object} tray */
const part = (unit, tray) => ({ print: { ams: { ams: [{ id: unit, tray: [tray] }] } } });
/** Empty slots as "unit:slot". @param {Record<string, any>} raw */
const empties = (raw) => summarize(raw).ams.flatMap((a) => a.trays.filter((t) => t.empty).map((t) => `${a.id}:${t.slot}`));

test('emptied slot: bare id, state without spool bit, in AMS 2 Pro, second AMS and AMS HT', () => {
  assert.deepEqual(empties(after()), []);
  for (const [unit, id, slot] of [['0', '2', 3], ['1', '0', 1], ['128', '0', 1]]) {
    for (const gone of [{ id }, { id, state: 10 }, { id, state: 0 }]) assert.deepEqual(empties(after(part(unit, gone))), [`${unit}:${slot}`], JSON.stringify([unit, gone]));
  }
});

test('emptied slot: a full report after pushall with a bare entry, and only the bit mask', () => {
  const again = full();
  again.print.ams.ams[0].tray[1] = /** @type {any} */ ({ id: '1' });
  again.print.ams.tray_exist_bits = 'fd';
  assert.deepEqual(empties(after(again)), ['0:2']);
  assert.deepEqual(empties(after({ print: { ams: { tray_exist_bits: 'df' } } })), ['1:2']); // bit 5 = second AMS, second slot
});

test('a short message never empties a loaded slot', () => {
  const messages = [part('0', { id: '2', remain: 70 }), part('0', { id: '2', state: 11 }), part('0', { id: '2', state: 3 }),
    { print: { ams: { ams: [{ id: '0', humidity: '3' }] } } }, { print: { ams: { tray_now: '2' } } },
    { print: { ams: { tray_exist_bits: '0' } } }, { print: { vt_tray: { id: '254', remain: 10 } } }];
  for (const m of messages) {
    const raw = after(m);
    assert.deepEqual(empties(raw), [], JSON.stringify(m));
    assert.equal(summarize(raw).ams[0].trays[2].type, 'PLA', JSON.stringify(m));
    assert.ok(summarize(raw).ext.every((e) => !e.empty), JSON.stringify(m));
  }
});

test('spool without any data but with its bit set: empty of type, marked present', () => {
  const tray = summarize(after(part('0', { id: '1' }), { print: { ams: { tray_exist_bits: 'ff' } } })).ams[0].trays[1];
  assert.equal(tray.present, true);
  assert.equal(tray.type, '');
});

test('external spool: bare id and blank material empty it (vir_slot and vt_tray)', () => {
  const h2 = summarize(after({ print: { vir_slot: [{ id: '255' }] } })).ext;
  assert.deepEqual(h2.map((e) => e.empty), [false, true]);
  /** Older models: one external holder, no vir_slot. */
  const older = () => { const m = full(); delete (/** @type {any} */ (m.print)).vir_slot; return mergeBambu({}, m); };
  for (const gone of [{ id: '254' }, { id: '254', tray_type: '', tray_color: '00000000' }]) {
    assert.equal(summarize(mergeBambu(older(), { print: { vt_tray: gone } })).ext[0].empty, true);
  }
});

// ---------- bambu limits ----------
// Unit tests: size limits for Bambu printer messages (lib/printers/printer-state.js messageLimit, overall limit of live.raw in lib/printers/bambu.js).
// A device posing as a printer must not fill the memory with large values, deep nesting or ever new keys.
// Fake printer unencrypted via BAMBU_PLAIN on 127.0.0.1, no real device.

test('messageLimit: Texte gekürzt, zu tief und Prototyp-Schlüssel weg, Riesenmeldung verworfen', () => {
  const nested = {}; let p = nested;
  for (let i = 0; i < 40; i++) { p.x = {}; p = p.x; }
  const r = messageLimit(JSON.parse(`{"print":{"long":"${'a'.repeat(100000)}","__proto__":{"evil":1},"deep":${JSON.stringify(nested)},"n":5}}`));
  assert.ok(r);
  assert.equal(r.notice.print.long.length, 16 * 1024);
  assert.equal(r.notice.print.n, 5);
  assert.equal(Object.getPrototypeOf(r.notice.print), Object.prototype, 'kein fremder Prototyp');
  assert.ok(!('evil' in r.notice.print));
  assert.ok(JSON.stringify(r.notice.print.deep).length < 200, 'nesting capped');
  const huge = { print: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`k${i}`, 'x'.repeat(16000)])) };
  assert.equal(messageLimit(huge), null, '200 × 16 KB > 1 MB');
  assert.equal(messageLimit([1, 2]), null);
  assert.equal(messageLimit('text'), null);
});

/**
 * MQTT length field.
 * @param {number} n Length
 * @returns {Buffer}
 */
const varLen = (n) => { const out = []; do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; out.push(d); } while (n); return Buffer.from(out); };
/**
 * PUBLISH packet.
 * @param {string} topic topic
 * @param {unknown} obj content (as JSON)
 * @returns {Buffer}
 */
function publish(topic, obj) {
  const t = Buffer.from(topic), p = Buffer.from(JSON.stringify(obj));
  const body = Buffer.concat([Buffer.from([t.length >> 8, t.length & 255]), t, p]);
  return Buffer.concat([Buffer.from([0x30]), varLen(body.length), body]);
}

/**
 * Fake printer: after login 40 messages with 50 new, large keys each, finally the real state RUNNING.
 * @param {string} SERIES serial number
 * @returns {net.Server}
 */
function flutPrinter(SERIES) {
  return net.createServer((s) => {
    s.once('data', async () => {
      s.write(Buffer.from([0x20, 2, 0, 0]));
      s.write(publish(`device/${SERIES}/report`, { print: { gcode_state: 'IDLE', nozzle_temper: 25 } }));
      for (let m = 0; m < 40; m++) {
        const print = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`z${m}_${i}`, 'a'.repeat(15000)]));
        if (!s.write(publish(`device/${SERIES}/report`, { print }))) await new Promise((r) => s.once('drain', r));
      }
      s.write(publish(`device/${SERIES}/report`, { print: { gcode_state: 'RUNNING' } }));
    });
    s.on('error', () => {});
  });
}

test('immer neue Schlüssel: live.raw bleibt unter 2 × RAW_MAX, der echte Stand kommt wieder', async () => {
  const SERIES = '01P00A000000777';
  const srv = flutPrinter(SERIES);
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(undefined)));
  process.env.BAMBU_PLAIN = String(/** @type {net.AddressInfo} */ (srv.address()).port);
  const b = createBambu({ getConfig: () => ({ id: 1, ip: '127.0.0.1', serial: SERIES, code: '12345678', enabled: true }),
    log: /** @type {any} */ ({ log() {}, warn() {}, error() {} }) });
  b.start();
  try {
    for (let i = 0; i < 1200 && /** @type {any} */ (b.raw()).print?.gcode_state !== 'RUNNING'; i++) await new Promise((r) => setTimeout(r, 50));
    const size = JSON.stringify(b.raw()).length;
    assert.equal(/** @type {any} */ (b.raw()).print.gcode_state, 'RUNNING', 'letzte Meldung angekommen');
    assert.ok(size <= 2 * RAW_MAX, `live.raw ${Math.round(size / 1024)} KB (40 × 750 KB gesendet)`);
  } finally { b.stop(); srv.close(); delete process.env.BAMBU_PLAIN; }
});

// ---------- bambu silent ----------
// A Bambu printer that accepts the connection and the subscription but never sends (wrong serial number): the app asks for the full state
// once more and then says "connected, but no data" instead of "connected". A late or partial answer never raises the notice, and it goes
// away with the first message. Also: two commands within one millisecond keep their own sequence_id and get their own answer.
// Real connection against the stand-in (tests/fake-bambu.mjs); the minute timers are mocked.

const HOST = '127.0.0.1';
/** A log that says nothing. */
const QUIET = { log() {}, warn() {}, error() {} };
let current = null;
redirectPorts(mock, () => current?.ports || {});

/** Wait for a condition without timers (they are mocked). @param {() => unknown} met */
async function until(met) {
  for (const end = performance.now() + 10000; !met();) {
    assert.ok(performance.now() < end, 'condition not met in 10 s');
    await new Promise((ok) => setImmediate(ok));
  }
}
/** Let what is on the wire arrive. */
const settle = async () => { const end = performance.now() + 200; await until(() => performance.now() > end); };

/** Stand-in and a connected app side, with mocked setTimeout. @param {import('node:test').TestContext} t */
async function connected(t) {
  const p = await fakeBambu();
  current = p;
  await new Promise((ok) => { const s = tls.connect({ host: HOST, port: p.ports[8883], rejectUnauthorized: false }, () => {
    certificateCheck(s, HOST, 8883, true); s.destroy(); ok(null); }); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const cfg = { id: 1, enabled: true, ip: HOST, serial: p.serial, code: p.code };
  const bambu = createBambu({ getConfig: () => cfg, log: QUIET });
  t.after(async () => { bambu.stop(); await p.stop(); });
  bambu.start();
  /** Requests for the full state so far. */
  const pushalls = () => p.requests.filter((r) => r.pushing?.command === 'pushall').length;
  await until(() => bambu.live().status === 'connected' && pushalls() === 1);
  return { p, bambu, cfg, pushalls };
}

test('no message at all: a second request after a minute, the notice after three, gone with the first message', async (t) => {
  const { p, bambu, pushalls } = await connected(t);
  t.mock.timers.tick(59_999);
  await settle();
  assert.equal(pushalls(), 1);
  t.mock.timers.tick(1);
  await until(() => pushalls() === 2);
  t.mock.timers.tick(119_999);
  assert.equal(bambu.live().silent, false);
  t.mock.timers.tick(1);
  assert.deepEqual([bambu.live().silent, bambu.live().status], [true, 'connected']);
  await assert.rejects(bambu.commandAnswered({ print: { command: 'pause' } }), /sendet keine Daten.*Seriennummer/);
  assert.throws(() => bambu.command({ print: { command: 'pause' } }), /sendet keine Daten/);
  p.report({ gcode_state: 'IDLE', msg: 1 });
  await until(() => bambu.live().silent === false);
  assert.equal(bambu.command({ print: { command: 'pause' } }), true);
});

test('a slow printer that answers the second request, or sends only a part, never raises the notice', async (t) => {
  const { p, bambu, pushalls } = await connected(t);
  t.mock.timers.tick(60_000);
  await until(() => pushalls() === 2);
  p.report({ bed_temper: 24 });
  await until(() => bambu.live().last_msg_at);
  t.mock.timers.tick(3_600_000);
  await settle();
  assert.equal(bambu.live().silent, false);
  assert.equal(pushalls(), 2, 'no further requests once something arrived');
});

test('switched off or connected anew: the notice is gone and the watch starts again', async (t) => {
  const { bambu, cfg, pushalls } = await connected(t);
  t.mock.timers.tick(180_000);
  assert.equal(bambu.live().silent, true);
  bambu.restart();
  assert.equal(bambu.live().silent, false);
  await until(() => bambu.live().status === 'connected' && pushalls() >= 2);
  cfg.enabled = false;
  bambu.restart();
  t.mock.timers.tick(3_600_000);
  assert.deepEqual([bambu.live().silent, bambu.live().status], [false, 'off']);
});

test('two commands in the same millisecond: each has its own sequence_id and gets its own answer', async (t) => {
  const { p, bambu } = await connected(t);
  p.answer = (r) => (r.print ? { print: { command: r.print.command, sequence_id: r.print.sequence_id,
    result: r.print.command === 'pause' ? 'fail' : 'success', reason: 'busy' } } : null);
  t.mock.method(Date, 'now', () => 1_700_000_000_000);
  const paused = bambu.commandAnswered({ print: { command: 'pause' } }).then(() => 'ok', (e) => e.message);
  const resumed = bambu.commandAnswered({ print: { command: 'resume' } }).then(() => 'ok', (e) => e.message);
  await settle();
  t.mock.timers.tick(5000);
  assert.match(await paused, /abgelehnt \(busy\)/);
  assert.equal(await resumed, 'ok');
  const ids = p.requests.filter((r) => r.print).map((r) => r.print.sequence_id);
  assert.equal(new Set(ids).size, ids.length, ids.join());
});

test('P3C/H3C: a print from an external slot numbered 247 to 253 counts as external, AMS ids stay as they are', () => {
  /** What is loaded according to the active nozzle. @param {number} ams */
  const loaded = (ams) => summarize({ print: { device: { extruder: { state: 0, info: [{ id: 0, snow: ams << 8 }] } } } }).nozzles[0].loaded;
  assert.deepEqual(loaded(247), { ams: 247, slot: 1, ext: true });
  assert.deepEqual(loaded(253), { ams: 253, slot: 1, ext: true });
  assert.equal(loaded(128).ext, false);
  assert.equal(loaded(1).ext, false);
});
