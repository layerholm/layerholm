// Batch start and smoke alarm: with a running alarm the window asks before anything starts, an alarm that begins during a run stops the
// rest. Home Assistant and the Moonraker printers are stand-ins on 127.0.0.1, no real devices.
// Run: node tests/batch-start-alarm-test.mjs
import crypto from 'node:crypto';
import http from 'node:http';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { startTwoPrinterApp, testGcode, waitQueueFit, redSpoolOn, printOnce, statePolls } from './fake-moonraker.mjs';
import { batchCalls, closeWorld, rowOf } from './batch-start-calls.mjs';

/** Target of a nozzle that heats up */
const HOT = 215;
const detector = { state: 'off' };
/** Home Assistant stand-in: every question gets the state of the detector. */
const ha = http.createServer((_req, res) => res.end(JSON.stringify({ state: detector.state })));
ha.listen(0, '127.0.0.1');
const { A, B, s, call, pA, pB } = await startTwoPrinterApp(crypto.randomBytes(9).toString('hex'));
const { view, body } = batchCalls(() => call);
/** Does the app report the alarm like this? @param {boolean} on */
const alarm = (on) => waitUntil(async () => !!(await call('GET', 'safety/status')).body.smoke.alarm === on, 60000, 500);
/** Uploads that started a print. @param {any} fake */
const starts = (fake) => fake.got.filter((g) => g.print).length;

try {
  await setFeatures(call, { queue: true, batch_start: true, heat_warning: true, smoke_alarm: true });
  const haUrl = `http://127.0.0.1:${/** @type {any} */ (ha.address()).port}`;
  await call('PUT', 'settings', { heat_warn_count: 2, ha_url: haUrl, ha_token: 'x' });
  await call('PUT', 'safety/smoke', { entities: 'binary_sensor.smoke' });
  for (const name of ['Clip', 'Box', 'Hook', 'Knob']) await call('POST', `planned/upload?name=${name}.gcode`, testGcode(0.4), 'a', 'application/octet-stream');
  await waitQueueFit(call, 2);
  await redSpoolOn(call, pA.id);
  await redSpoolOn(call, pB.id);
  ok(await waitUntil(async () => (await view()).printers.length === 2, 30000, 300), 'two proposals');

  // ---- an alarm that begins during the run ----
  A.target = HOT;
  await statePolls(A);
  ok((await call('POST', 'queue/batch', body(await view()))).status === 200, 'the run begins');
  /** The run once the second printer waits for the heating. */
  const waits = async () => /Heiz-Warnung/.test(rowOf((await view()).run, pB)?.note);
  ok(await waitUntil(waits, 30000, 200), 'the second one waits');
  detector.state = 'on';
  ok(await alarm(true), 'the alarm runs');
  ok(await waitUntil(async () => !(await view()).run.active, 30000, 200), 'the run ends');
  const row = rowOf((await view()).run, pB);
  ok(row.state === 'stopped' && row.note === 'Der Rauchmelder meldet Alarm. Der Rest startet nicht' && starts(B) === 0, `stopped (${row.state}: ${row.note})`);

  // ---- with a running alarm the window asks first ----
  await setFeatures(call, { heat_warning: false });
  A.target = 0;
  ok(await printOnce(A, 'complete', async () => false), 'A printed');
  let v;
  ok(await waitUntil(async () => { v = await view(); return v.printers.length === 2; }, 60000, 300), 'both free again');
  const before = [starts(A), starts(B)].join();
  const asked = await call('POST', 'queue/batch', body(v));
  ok(asked.status === 409 && asked.body.alarm === true && /Trotzdem einschalten\?/.test(asked.body.error), `asked first (${asked.status} ${asked.body.error})`);
  ok([starts(A), starts(B)].join() === before, 'nothing was sent');
  ok((await call('POST', 'queue/batch', body(v, { despite_alarm: true }))).status === 200, 'after the answer it starts');
  ok(await waitUntil(async () => !(await view()).run.active, 30000, 200), 'the run ends');
  ok((await view()).run.rows.every((r) => r.state === 'started'), `both started (${JSON.stringify((await view()).run.rows)})`);
} finally {
  await closeWorld(s, [A, B]);
  ha.close();
}
console.log('batch-start-alarm: passed');
