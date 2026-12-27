// An outlet belongs to its printer, whichever printer is the main one: printer 1 gets an address while printer 2 prints, and
// printer 2's socket stays with printer 2 (before, it moved to printer 1 and switching printer 1 off cut the running print).
// Klipper printers and the Tasmota socket are stand-ins, no real devices.
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, waitUntil, lineRead } from './helpers.mjs';
import { startFakeMoonraker, addFakePrinter } from './fake-moonraker.mjs';
import { startFakeTasmota } from './fake-tasmota.mjs';

const { plug, address, srv: socket } = await startFakeTasmota();
const first = await startFakeMoonraker('first'), second = await startFakeMoonraker('second');
second.progress = 0.4;
let s = await startServer();
const call = client(s.H);
/** Texts of the messages the stand-in for ntfy got @type {string[]} */
const pushes = [];
const ntfy = http.createServer((req, res) => {
  let text = decodeURIComponent(String(req.headers.title || ''));
  req.setEncoding('utf8').on('data', (d) => { text += d; }).on('end', () => { pushes.push(text); res.end('{}'); });
});
await new Promise((done) => { ntfy.listen(0, '127.0.0.1', () => done(undefined)); });
/** How many of them ask whose outlet it is. @returns {number} */
const questions = () => pushes.filter((t) => /welchem Drucker gehört/.test(t)).length;
/** Kill the server only after it has booked the delivery: else the message stays queued and goes out again. @returns {Promise<boolean>} */
const booked = () => waitUntil(() => !lineRead(s.data, 'SELECT COUNT(*) AS n FROM notify_queue').n, 10000);
/** A printer changed after the outlets were saved: from here on nobody can tell whom the old value meant. @param {number} id @returns {Promise<any>} */
const printerChanged = (id) => call('PUT', `printers/${id}`, { active: 1 });
/** Start again, before that store the value of an older version (or leave everything). @param {boolean} older @returns {Promise<void>} */
async function startAgain(older) {
  if (older) {
    const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    db.prepare("UPDATE settings SET value = ? WHERE key = 'power_map'").run(JSON.stringify({ [`${address}#0`]: 'printer' }));
    db.close();
  }
  s = await s.restartServer(); // ending it also checks its log for calls that came too early
}

/** Role of the only outlet as the power settings show it. @returns {Promise<string>} */
const outletRole = async () => (await call('GET', 'power/config')).body.outlets[0]?.role;
/** Ask to switch a printer off. @param {number} id @returns {Promise<any>} */
const off = (id) => call('POST', 'printer/power', { on: false, id, anyway: true });

try {
  await call('POST', 'auth/setup', { name: 'test', password: 'secret-123456' });
  await setFeatures(call, { emergency_stop: true, power_button: true, power_meter: true });
  const one = (await call('GET', 'printers')).body[0].id;
  const two = (await addFakePrinter(call, 'Zwei', second)).id;
  await call('PUT', 'power/config', { strips: address, map: { [`${address}#0`]: `printer:${two}` } });
  ok(await waitUntil(async () => (await outletRole()) === `printer:${two}`, 15000), 'the outlet is stored for printer 2 by its number');
  await call('PUT', 'printer/config', { id: one, iface: 'moonraker', ip: `127.0.0.1:${first.port}`, enabled: true });
  ok(await outletRole() === `printer:${two}`, 'printer 1 gets an address: the outlet stays with printer 2');
  ok(await waitUntil(async () => /druckt/.test(JSON.stringify((await off(two)).body)), 30000), 'printer 2 prints: its socket button refuses');
  const wrong = await off(one);
  ok(wrong.status === 400 && plug.on, `printer 1 has no outlet: switching it off cuts nothing (${wrong.status} ${JSON.stringify(wrong.body)})`);
  await call('PUT', 'printer/config', { id: one, ip: '' });
  ok(await outletRole() === `printer:${two}`, 'printer 1 loses its address again: the outlet stays');
  await call('PUT', `printers/${two}`, { active: 0 });
  const retired = await call('GET', 'power/config');
  ok(retired.body.outlets[0].role === `printer:${two}` && retired.body.printers.some((p) => p.id === two), 'a retired printer keeps its outlet and stays selectable');
  await call('PUT', `printers/${two}`, { active: 1 });
  const stop = await call('POST', 'safety/emergency-stop');
  ok(stop.body.off === 1 && !plug.on, `the emergency stop cuts the outlet (${JSON.stringify(stop.body)})`);
  plug.on = true;
  await call('PUT', 'power/config', { strips: address, map: { [`${address}#0`]: 'printer' } });
  const asked = await call('GET', 'power/config');
  ok(asked.body.outlets[0].role === 'printer:ask' && asked.body.ask === true, 'a page from before the update sends "printer": the app asks instead of guessing');
  ok((await off(one)).status === 400 && (await off(two)).status === 400 && plug.on, 'as long as it asks, no printer switches it');
  ok((await call('POST', 'safety/emergency-stop')).body.off === 1 && !plug.on, 'the emergency stop cuts it all the same');
  // Update from an older version: the start itself finds the old value and asks
  await call('PUT', 'power/config', { strips: address, map: { [`${address}#0`]: `printer:${two}` } });
  await call('PUT', 'notify/config', { channel: 'ntfy', ntfy_server: `http://127.0.0.1:${ntfy.address().port}`, ntfy_topic: 'layerholm-test' });
  await printerChanged(two);
  await startAgain(true);
  ok(await waitUntil(() => questions() === 1, 10000), `the start after an update asks (${questions()})`);
  ok(await booked(), 'the message is booked as sent');
  await startAgain(false);
  await call('PUT', 'power/config', { strips: address, map: { [`${address}#0`]: `printer:${two}` } });
  ok(questions() === 1, `the next start does not repeat it (${questions()})`);
  await printerChanged(two);
  await startAgain(true);
  ok(await waitUntil(() => questions() === 2, 10000), `answered and open again: it asks a second time (${questions()})`);
  ok(await booked(), 'the second message is booked as sent');
  // Answered and opened again right away, then a restart before the next look (once a minute)
  await call('PUT', 'power/config', { strips: address, map: { [`${address}#0`]: `printer:${two}` } });
  await call('PUT', 'power/config', { strips: address, map: { [`${address}#0`]: 'printer' } });
  await startAgain(false);
  ok(await waitUntil(() => questions() === 3, 10000), `open again before the app could look: it still asks (${questions()})`);
} catch (e) { ok(false, `error: ${e.stack}`); } finally {
  socket.close(); first.srv.close(); second.srv.close(); ntfy.close(); await s.stop();
}
