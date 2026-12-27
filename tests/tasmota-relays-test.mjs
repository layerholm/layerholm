// A Tasmota device with several relays: every relay is an outlet of its own, the chosen one is switched and measured everywhere, "Power0" is
// never sent, and an assignment from before stays on relay 1 until the question is answered. The device is a stand-in on 127.0.0.1.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, ok, setFeatures, waitUntil } from './helpers.mjs';
import { addFakePrinter, startFakeMoonraker } from './fake-moonraker.mjs';

const relays = [true, true, true, true], commands = [];
/** Answer of the stand-in to one command. @param {string} command */
function answer(command) {
  const all = Object.fromEntries(relays.map((on, i) => [`POWER${i + 1}`, on ? 'ON' : 'OFF']));
  if (command === 'State') return all;
  if (command.startsWith('Status')) return { StatusSNS: { ENERGY: { Power: 120, Total: 2 } } };
  const [, n = '1', to] = /^Power(\d*) (On|Off)$/.exec(command) || [];
  if (!to) return { POWER1: all.POWER1 };
  relays[Number(n) - 1] = to === 'On';
  return { [`POWER${n}`]: to.toUpperCase() };
}
const device = http.createServer((req, res) => {
  const command = decodeURIComponent((req.url || '').split('cmnd=')[1] || '');
  commands.push(command);
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(answer(command)));
});
await new Promise((r) => { device.listen(0, '127.0.0.1', () => r(undefined)); });
const address = `tasmota:127.0.0.1:${/** @type {any} */ (device.address()).port}`;
const klipper = await startFakeMoonraker('relays');
const messages = [];
const hook = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => { messages.push(body); res.end('ok'); });
});
await new Promise((r) => { hook.listen(0, '127.0.0.1', () => r(undefined)); });
let app = await startServer({ keepData: true });
const call = client(app.H);
/** Messages about the relays so far. */
const asked = () => messages.filter((m) => m.includes('mehreren Relais'));
/** Start the app again on the same data, with the answer to the question taken away: an entry from before the update. */
async function asBeforeTheUpdate() {
  await app.stop();
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  db.exec("DELETE FROM settings WHERE key = 'tasmota_relays_ok'");
  db.close();
  app = await startServer({ keepData: true, data: app.data, port: app.port });
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'relay-test-123456' });
  await setFeatures(call, { emergency_stop: true, power_button: true, power_meter: true, api_keys: true });
  await call('POST', 'interface/hooks', { name: 'phone', url: `http://127.0.0.1:${/** @type {any} */ (hook.address()).port}/`, events: ['*'] });
  const { id } = await addFakePrinter(call, 'Klipper', klipper);
  const before = await call('PUT', 'power/config', { strips: address });
  ok(before.body.outlets.map((o) => o.ch).join() === '0,1,2,3', `four relays, four outlets (${JSON.stringify(before.body.outlets)})`);
  ok(before.body.outlets[0].w === 120 && before.body.outlets[2].w === null, 'the one meter of the device counts for relay 1 only');
  ok(!before.body.relays_ok.length, 'nothing answered yet');
  const yes = await call('PUT', 'power/config', { relay_ok: address });
  ok(yes.status === 200 && yes.body.relays_ok.join() === address && yes.body.strips.join() === address, `the answer is kept (${yes.status})`);
  await call('PUT', 'power/config', { strips: address, map: { [`${address}#2`]: `printer:${id}` } });
  commands.length = 0;
  const stop = await call('POST', 'safety/emergency-stop');
  ok(stop.body.off === 1 && relays.join() === 'true,true,false,true', `only relay 3 goes off (${relays.join()})`);
  await call('POST', 'printer/power', { on: true, id });
  ok(relays.join() === 'true,true,true,true', 'and on again');
  ok(commands.includes('Power3 Off') && commands.includes('Power3 On') && !commands.some((c) => /^Power0/.test(c)), 'relay 3 by name, never Power0');
  ok(!asked().length, 'no message while the assignment was made with the relays in sight');
  await call('PUT', 'power/config', { strips: address, map: { [`${address}#2`]: '', [`${address}#0`]: `printer:${id}` } });
  await asBeforeTheUpdate();
  ok(await waitUntil(async () => asked().length === 1, 90000, 500), `an entry from before is asked about on the phone (${asked().length})`);
  ok(/Tasmota 127\.0\.0\.1:\d+ \(Klipper\): Die App schaltet nur Relais 1, auch beim Rauchalarm/.test(asked()[0] || ''), `what it says (${asked()[0]})`);
  await app.stop();
  app = await startServer({ keepData: true, data: app.data, port: app.port });
  await call('GET', `power/scan?ips=${encodeURIComponent(address)}`);
  await new Promise((r) => setTimeout(r, 40000)); // no second message may arrive in three rounds (every 15 s)
  ok(asked().length === 1, `once, not after every start (${asked().length})`);
} catch (e) { console.log('ERROR', e.message); process.exitCode = 1; } finally {
  device.close(); hook.close(); klipper.srv.close(); await app.stop();
  fs.rmSync(app.data, { recursive: true, force: true, maxRetries: 5 });
}
