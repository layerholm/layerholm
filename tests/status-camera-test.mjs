// Status: camera errors can be reset per printer (POST status/camera, admin only); print wishes appear as "info" on the
// page and not as a warning. The test environment blocks the network - never a real printer.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
/** Camera rows and print wish row from GET status. @returns {Promise<{ camera: any[], wish: any }>} */
async function read() {
  const items = (await call('GET', 'status', undefined, 'a')).body.items;
  return { camera: items.filter((i) => i.name.startsWith('Kamera ')), wish: items.find((i) => i.name === 'Druckwünsche') };
}
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') }, 'a');
  const dr = await call('POST', 'printers', { name: 'Testdrucker' }, 'a');
  const w = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  try { w.prepare('UPDATE printers SET ip = ?, serial = ?, code = ?').run('192.0.2.77', 'SNTEST0000001', '12345678'); } finally { w.close(); }
  await call('POST', 'users', { name: 'workshop', password: PW, role: 'workshop' }, 'a');
  await call('POST', 'auth/login', { name: 'workshop', password: PW }, 'w');
  const snap = await call('GET', `printer/snapshot?id=${dr.body.id}`, undefined, 'a');
  ok(snap.status === 502, `Kamera nicht erreichbar → 502 (${snap.status})`);

  let z = await read();
  ok(z.camera.length === 1 && z.camera[0].state === 'warn', 'Kamerafehler steht als Warnung auf der Seite');
  ok(z.camera[0].action === `camera:${dr.body.id}`, `Zeile trägt den Knopf zum Zurücksetzen (${z.camera[0].action})`);
  ok(/#settings\?g=printer&printer=\d+/.test(z.camera[0].hash), `„Öffnen“ führt zur Druckerkarte (${z.camera[0].hash})`);
  ok(/LAN-Liveview/.test(z.camera[0].text), 'Text sagt, was zu tun ist');

  const factory = await call('POST', 'status/camera', { id: dr.body.id }, 'w');
  ok(factory.status === 403, `Werkstatt darf nicht zurücksetzen (${factory.status})`);
  ok((await read()).camera.length === 1, 'nach der Ablehnung steht die Zeile noch');
  const without = await call('POST', 'status/camera', {}, 'a');
  ok(without.status === 400, `ohne Drucker-ID → 400 (${without.status})`);
  const way = await call('POST', 'status/camera', { id: dr.body.id }, 'a');
  ok(way.status === 200 && way.body.reset === 1, `Admin setzt zurück (${way.status} ${JSON.stringify(way.body)})`);
  ok((await read()).camera.length === 0, 'Kamera-Zeile ist weg');

  await setFeatures(call, { wishes: true }, 'a');
  await call('POST', 'wishes', { title: 'Halter', material: 'PETG' }, 'a');
  z = await read();
  ok(z.wish && z.wish.state === 'info', `Druckwunsch ist „info“, keine Warnung (${z.wish && z.wish.state})`);
} catch (e) {
  ok(false, `Abbruch: ${e.stack}`);
} finally {
  await s.stop();
}
