// The clock is set back or ahead while the app runs: old readings never count as fresh (automatic switch-off), idle time is real
// time, locks and waits end on time, and a stored "last run" that lies ahead does not stop the schedules.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createAssistShared } from '../../layerholm/lib/bot/assist-shared.js';
import { createPower } from '../../layerholm/lib/power/power.js';
import { createCreality } from '../../layerholm/lib/printers/adapters/creality.js';
import { createCameraGate } from '../../layerholm/lib/camera/camera-gate.js';
import { createKeyThrottle } from '../../layerholm/lib/http/key-throttle.js';
import { startCycle } from '../../layerholm/lib/gateway/gateway-start.js';
import { completeDue } from '../../layerholm/lib/backup/backup.js';
import { isDue, planDue } from '../../layerholm/lib/billing/receipt-archive.js';
import { monoMs } from '../../layerholm/lib/util/clock.js';
import { tasmota } from '../fake-printers.mjs';
import { idleOf } from './idle.helpers.mjs';
import { waitUntil } from '../helpers.mjs';

const RealDate = Date, realMono = performance.now.bind(performance);
/** wall = how far the clock was set off, passed = time that really went by */
let wall = 0, passed = 0;
globalThis.Date = class extends RealDate {
  /** @param {...any} args */
  constructor(...args) { if (args.length === 0) super(RealDate.now() + wall + passed); else super(...args); }
  /** @returns {number} */
  static now() { return RealDate.now() + wall + passed; }
};
/** Time in the process, with what has passed. @returns {number} */
performance.now = () => realMono() + passed;
after(() => { globalThis.Date = RealDate; performance.now = realMono; });
/** Back to the true time. @returns {void} */
const reset = () => { wall = 0; passed = 0; };

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** A printer that reported idle and cold just now. @returns {Record<string, any>} */
const idleLive = () => ({ status: 'connected', since: new Date().toISOString(), since_mono: monoMs(), last_msg_at: new Date().toISOString(), msg_mono: monoMs(),
  print: { state: 'IDLE' }, nozzles: [{ temp: { cur: 25, tgt: 0 } }], bed: { cur: 25, tgt: 0 } });

test('a report from long ago is not current because the clock was set back', () => {
  reset();
  const live = idleLive(), { api } = idleOf(live);
  assert.equal(api.offBlocked(1), null, 'fresh report');
  passed = 10 * MIN;
  wall = -3 * HOUR;
  assert.match(String(api.offBlocked(1)), /nicht vollständig/);
});

test('a clock set back right after the report changes nothing: the connection is older than the report', () => {
  reset();
  wall = 2 * HOUR;
  const before = idleLive();
  wall = 0;
  const live = { ...idleLive(), since: before.since, since_mono: before.since_mono - MIN };
  assert.equal(idleOf(live).api.offBlocked(1), null);
});

test('idle time is time that passed: a clock set ahead does not switch the printer off', async () => {
  reset();
  const timers = [], realInterval = globalThis.setInterval;
  /** Keep the timer to run it by hand. */
  globalThis.setInterval = /** @type {any} */ ((fn) => { timers.push(fn); return { unref() {} }; });
  const shared = createAssistShared(/** @type {any} */ ({ getSettings: () => ({}) }));
  let live = idleLive();
  const { off } = idleOf(live, { bambuLive: () => live }, shared);
  globalThis.setInterval = realInterval;
  shared.resetIdle(shared.printerState(1), Date.now());
  /** One round of the minute timer with a report of this moment. @returns {Promise<void>} */
  const tick = async () => { live = idleLive(); timers[0](); await new Promise((done) => setImmediate(done)); };
  wall = 5 * HOUR;
  await tick();
  assert.deepEqual(off, [], 'no time has passed');
  passed = 61 * MIN;
  await tick();
  assert.deepEqual(off, [false], 'an hour of real idle time');
});

test('an outlet reading from long ago is not fresh because the clock was set back', async () => {
  reset();
  const plug = await tasmota(() => {}), db = new DatabaseSync(':memory:');
  setupSchema(db);
  const power = createPower(/** @type {any} */ ({ db, getSettings: () => ({ power_strips: [plug.address], power_map: {} }), pv: { poll: async () => null },
    /** No AMS in this test. @returns {any[]} */
    allLastAms: () => [], HttpError: Error, mainPrinterId: () => 1, roleOf: () => 'printer', ACTIVE: new Set(), getRow: () => null,
    /** No live values of the assistant. @returns {object} */
    getAssist: () => ({}), runtimes: new Map() }));
  try {
    await waitUntil(() => power.fresh(`${plug.address}#0`), 8000, 100);
    assert.ok(power.fresh(`${plug.address}#0`), 'read by the regular query');
    passed = 2 * MIN;
    wall = -HOUR;
    assert.equal(power.fresh(`${plug.address}#0`), null);
  } finally { plug.stop(); }
});

test('Creality: a silent printer is noticed although the clock was set back', async () => {
  reset();
  let sent = false;
  class Socket {
    readyState = 1;
    /** Open and report once, then never again. @returns {Socket} */
    constructor() { queueMicrotask(() => { this.onopen?.(); if (!sent) this.onmessage?.({ data: JSON.stringify({ state: 0 }) }); sent = true; }); }
    /** Nothing to send. @returns {void} */
    send() {}
    /** Nothing to close. @returns {void} */
    close() {}
  }
  /** A quiet log. @returns {void} */
  const quiet = () => {};
  const connection = createCreality({ getConfig: () => ({ enabled: true, ip: '192.0.2.7' }), log: { log: quiet, warn: quiet, error: quiet }, WebSocketImpl: Socket });
  connection.start();
  try {
    for (const end = realMono() + 3000; !connection.live().last_msg_at && realMono() < end;) await new Promise((done) => setImmediate(done));
    passed = 2 * MIN;
    wall = -HOUR;
    await waitUntil(() => connection.live().status !== 'connected', 12000, 200);
    assert.equal(connection.live().status, 'error');
  } finally { connection.stop(); }
});

test('camera: an old picture is not served on because the clock was set back', async () => {
  reset();
  let fetched = 0;
  const gate = createCameraGate({ fetchImage: async () => Buffer.from([++fetched]) });
  const cfg = { id: 1, iface: 'moonraker', ip: '192.0.2.7' };
  await gate.image(cfg);
  passed = 10 * MIN;
  wall = -DAY;
  await gate.image(cfg);
  assert.equal(fetched, 2);
});

test('a lock after wrong keys ends after its time, also when the clock was set back', () => {
  reset();
  const throttle = createKeyThrottle(/** @type {any} */ (Error), 'Schlüssel');
  for (let i = 0; i < 20; i += 1) { try { throttle.check('a'); } catch { /* locked already */ } throttle.failedAttempt('a'); }
  assert.throws(() => throttle.check('a'));
  passed = 2 * DAY;
  wall = -365 * DAY;
  assert.doesNotThrow(() => throttle.check('a'));
});

test('the gateway is still polled after the clock was set back', async () => {
  reset();
  let polls = 0;
  /** One poll of the gateway. @returns {Promise<void>} */
  const once = async () => { polls += 1; };
  const cycle = startCycle(/** @type {any} */ ({ collector: { once, status: () => ({ lastError: '' }) }, featOn: () => true, intervalMs: 100, checkMs: 20,
    /** Outages do not matter here. @returns {void} */
    reportOutage: () => {} }));
  try {
    await waitUntil(() => polls > 0, 3000, 10);
    const before = polls;
    wall = -30 * DAY;
    assert.ok(await waitUntil(() => polls > before + 1, 3000, 10), `${before} polls before, ${polls} after`);
  } finally { cycle.stop(); }
});

test('a last run that lies ahead of the clock does not stop the schedules', () => {
  reset();
  const plan = { enabled: true, mode: 'daily', time: '02:30', day: 1, mday: 1 }, ahead = new Date(Date.now() + 400 * DAY).toISOString();
  assert.equal(completeDue(/** @type {any} */ (plan), { ok_at: ahead }), true);
  assert.equal(completeDue(/** @type {any} */ (plan), { failed_at: ahead }), true);
  assert.equal(isDue(/** @type {any} */ (plan), ahead), true);
  assert.equal(planDue(/** @type {any} */ (plan), { ok_at: ahead }), true);
  assert.equal(planDue(/** @type {any} */ (plan), { ok: false, failed_at: ahead }), true);
  assert.equal(completeDue(/** @type {any} */ (plan), { ok_at: new Date().toISOString() }), false);
});
