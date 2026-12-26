// bt11-4 (Q21): outage alarm of the guest gateway. If the gateway does not answer for longer than the threshold, exactly one message goes out; the return brings an
// all-clear; with the feature switched off or without a gateway everything stays quiet. Counter-check: without lib/gateway/gateway-outage.js (cb36c8b) the import fails, test red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OUTAGE_THRESHOLD_MIN, createOutageChecker, startOutageAlarm } from '../../layerholm/lib/gateway/gateway-outage.js';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, setFeatures, waitUntil } from '../helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

const MIN = 60000;

/**
 * Checker with a controllable clock and connection.
 * @param {{ an?: boolean }} [opt]
 * @returns {{ probe: () => void, reported: string[], t: { ms: number }, z: { connected: boolean|null }, an: { value: boolean } }}
 */
function layout(opt = {}) {
  const t = { ms: 0 };
  const z = { connected: /** @type {boolean|null} */ (false) };
  const an = { value: opt.an ?? true };
  /** @type {string[]} */ const report = [];
  const check = createOutageChecker({ status: () => (z.connected === null ? null : { connected: z.connected }), featOn: () => an.value,
    reportOutage: (kind, min) => report.push(`${kind}:${min}`), now: () => t.ms });
  return { probe: check, reported: report, t, z, an };
}

test('Ausfall unter der Schwelle: still; ab der Schwelle genau eine Meldung, auch bei weiteren Prüfungen', () => {
  const a = layout();
  a.probe();
  a.t.ms = (OUTAGE_THRESHOLD_MIN - 1) * MIN; a.probe();
  assert.deepEqual(a.reported, []);
  a.t.ms = OUTAGE_THRESHOLD_MIN * MIN; a.probe();
  a.t.ms = 30 * MIN; a.probe();
  assert.deepEqual(a.reported, ['outage:10']);
});

test('Rückkehr: genau eine Entwarnung; danach ein neuer Ausfall löst wieder aus', () => {
  const a = layout();
  a.probe(); a.t.ms = 11 * MIN; a.probe();
  a.z.connected = true; a.t.ms = 12 * MIN; a.probe(); a.t.ms = 13 * MIN; a.probe();
  assert.deepEqual(a.reported, ['outage:11', 'recovered:0']);
  a.z.connected = false; a.t.ms = 14 * MIN; a.probe(); a.t.ms = 25 * MIN; a.probe();
  assert.deepEqual(a.reported, ['outage:11', 'recovered:0', 'outage:11']);
});

test('kurze Aussetzer zählen nicht: die Verbindung zurück vor der Schwelle setzt die Uhr zurück', () => {
  const a = layout();
  a.probe(); a.t.ms = 9 * MIN; a.probe();
  a.z.connected = true; a.t.ms = 9.5 * MIN; a.probe();
  a.z.connected = false; a.t.ms = 10 * MIN; a.probe(); a.t.ms = 19 * MIN; a.probe();
  assert.deepEqual(a.reported, []);
});

test('Funktion aus oder Pforte nicht eingerichtet: nie eine Meldung', () => {
  const a = layout({ an: false });
  a.probe(); a.t.ms = 60 * MIN; a.probe();
  const b = layout();
  b.z.connected = null; b.probe(); b.t.ms = 60 * MIN; b.probe();
  assert.deepEqual([...a.reported, ...b.reported], []);
});

test('startOutageAlarm: Meldung über die Meldungsart „pforte“ und Ereignisprotokoll, ohne Namen', async () => {
  /** @type {Array<[string, string|null, Record<string, any>]>} */ const reported = [];
  /** @type {string[]} */ const log = [];
  const t = { ms: 0 };
  /** Record message. @param {string} kind @param {string|null} id @param {Record<string, any>} n @returns {boolean} */
  const notify = (kind, id, n) => { reported.push([kind, id, n]); return true; };
  /** Record event. @param {'info'|'warn'} s @param {string} text @returns {void} */
  const onEvent = (s, text) => { log.push(`${s}:${text}`); };
  const a = startOutageAlarm({ status: () => ({ connected: false }), featOn: () => true, intervalMs: 3600000, now: () => t.ms,
    notify, event: onEvent });
  try {
    a.probe(); t.ms = 11 * MIN; a.probe();
    assert.equal(reported.length, 1);
    assert.equal(reported[0][0], 'gateway');
    assert.equal(reported[0][1], null, 'ohne Schlüssel: ein späterer zweiter Ausfall wird nicht unterdrückt');
    assert.equal(reported[0][2].urgent, true);
    assert.match(log[0], /^warn:Gast-Pforte: .*seit über 11 Minuten/);
  } finally { a.stop(); }
});

// source guard: the label of the switchable message kind is a fixed text
test('the message kind "gateway" is among the notifications, so it can be switched off alone', () => {
  const kind = fs.readFileSync(new URL('../../layerholm/lib/mail/notifications.js', import.meta.url), 'utf8');
  assert.match(kind, /^ {2}gateway: 'Gast-Pforte seit über 10 Minuten/m);
});

/** Preload for the app: the 30 s check of the alarm runs every 100 ms and each run lets three minutes pass. */
const FAST_CLOCK = `const real = Date.now, every = globalThis.setInterval;
let ahead = 0;
Date.now = () => real() + ahead;
globalThis.setInterval = (run, ms, ...rest) => (ms === 30000 ? every(() => { ahead += 180000; run(...rest); }, 100) : every(run, ms, ...rest));
`;

/** The log entry of an outage as the alarm words it, up to the number of minutes. @returns {string} */
function outageEntry() {
  let clock = 0;
  const texts = [];
  /** The message over the channels does not matter here. @returns {void} */
  const notify = () => {};
  const alarm = startOutageAlarm({ status: () => ({ connected: false }), featOn: () => true, notify, event: (_, t) => texts.push(t), intervalMs: 3600000, now: () => clock });
  alarm.probe();
  clock = (OUTAGE_THRESHOLD_MIN + 1) * 60000;
  alarm.probe();
  alarm.stop();
  return texts[0].split(/\d+/)[0];
}

test('the running app writes the outage of a gateway that does not answer into its log', async () => {
  const dir = tempDir('lh-outage-');
  fs.writeFileSync(path.join(dir, 'clock.mjs'), FAST_CLOCK);
  fs.writeFileSync(path.join(dir, 'key.json'), JSON.stringify({ key: 'ab'.repeat(32) }));
  const silent = net.createServer((socket) => socket.destroy());
  await new Promise((done) => silent.listen(0, '127.0.0.1', () => done(null)));
  const env = { GATEWAY_URL: `http://127.0.0.1:${/** @type {any} */ (silent.address()).port}`, GATEWAY_KEY_FILE: path.join(dir, 'key.json') };
  const s = await startServer({ env, args: [`--import=${pathToFileURL(path.join(dir, 'clock.mjs')).href}`] });
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'), { readOnly: true });
  try {
    const call = client(s.H);
    await call('POST', 'auth/setup', { name: 'chef', password: 'a long test password 1' }, 'chef');
    await setFeatures(call, { guest_gateway: true }, 'chef');
    /** The message in the event log. @returns {any} */
    const logged = () => db.prepare("SELECT 1 FROM app_log WHERE level = 'warn' AND instr(text, ?) > 0").get(entry);
    const entry = outageEntry();
    assert.ok(await waitUntil(() => !!logged(), 15000), s.log().slice(-500));
  } finally { db.close(); await s.stop(); silent.close(); }
});
