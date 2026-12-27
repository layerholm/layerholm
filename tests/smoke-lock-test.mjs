// While a smoke alarm runs the real app switches nothing on and starts nothing by itself: a person is asked and may go ahead, an API key is
// refused, the emergency stop stays free. Home Assistant, the socket and the printer are stand-ins on 127.0.0.1, no real devices.
import http from 'node:http';
import crypto from 'node:crypto';
import { startServer, client, ok, setFeatures, waitUntil } from './helpers.mjs';
import { startFakeMoonraker, addFakePrinter, queueTestFile } from './fake-moonraker.mjs';
import { startFakeTasmota } from './fake-tasmota.mjs';

const detector = { state: 'on' };
const ha = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ state: detector.state, attributes: { friendly_name: 'Melder' } }));
});
await new Promise((r) => { ha.listen(0, '127.0.0.1', () => r(undefined)); });
const { plug, address, srv: socket } = await startFakeTasmota();
const klipper = await startFakeMoonraker('lock');
const app = await startServer();
const call = client(app.H);
/** @returns {Promise<boolean>} */
const alarm = async () => !!(await call('GET', 'safety/status')).body.smoke.alarm;

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { smoke_alarm: true, power_meter: true, live_control: true, dryer: true, api_keys: true, emergency_stop: true, power_button: true });
  const { id } = await addFakePrinter(call, 'Klipper', klipper);
  await call('PUT', 'power/config', { strips: address, map: { [`${address}#0`]: `printer:${id}` } });
  const entry = (await queueTestFile(call, 0.4)).ids[0];
  const key = (await call('POST', 'interface/keys', { name: 'ha', rights: 'write' })).body.key;
  await call('PUT', 'settings', { ha_url: `http://127.0.0.1:${/** @type {any} */ (ha.address()).port}`, ha_token: 'x' });
  await call('PUT', 'safety/smoke', { entities: 'binary_sensor.smoke' });
  ok(await waitUntil(alarm, 60000, 1000), 'the alarm runs');
  ok(await waitUntil(async () => !plug.on, 10000), 'it switched the socket off');
  const starts = [['printer/power', { on: true, id }], [`planned/${entry}/send`, { printer_id: id, bed_clear: true, own_risk: true }],
    ['printer/control', { id, action: 'nozzle', value: 200, confirm: true }], ['printer/control', { id, action: 'resume', confirm: true }]];
  for (const [url, body] of starts) {
    const asked = await call('POST', url, body);
    const question = asked.status === 409 && asked.body.alarm === true && /Trotzdem einschalten\?/.test(asked.body.error);
    ok(question, `asked first: ${url} ${body.action || ''} (${asked.status} ${asked.body.error})`);
    const refused = await fetch(`${app.B}${url}`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, despite_alarm: true }) });
    ok(refused.status === 409 || refused.status === 403, `not with an API key: ${url} (${refused.status})`);
  }
  ok(!plug.on && !klipper.uploads?.length, 'nothing was switched on');
  const dry = await call('POST', 'safety/dryer', { spool_ids: [], hours: 1 });
  ok(dry.status === 409 && dry.body.alarm === true, `dryer asks too (${dry.status})`);
  const yes = await call('POST', 'printer/power', { on: true, id, despite_alarm: true });
  ok(yes.status === 200 && plug.on, `after the answer the socket goes on (${yes.status})`);
  const stop = await call('POST', 'safety/emergency-stop');
  ok(stop.status === 200 && !plug.on, 'the emergency stop is never guarded');
  detector.state = 'off';
  ok(await waitUntil(async () => !(await alarm()), 60000, 1000), 'alarm over');
  const free = await call('POST', 'printer/power', { on: true, id });
  ok(free.status === 200 && plug.on, `free again without a question (${free.status})`);
} catch (e) { console.log('ERROR', e.message); process.exitCode = 1; } finally {
  socket.close(); klipper.srv.close(); ha.close(); await app.stop();
}
