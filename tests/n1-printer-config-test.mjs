// N1-1: PUT printer/config with only {id, camera_url} (or any other subset) must not wipe IP, serial, access code or "read along" (column live).
// Fields that are not sent stay as they are (API-key users often send one field). Fields that are sent still apply, empty ones too.
// Addresses from the documentation net 192.0.2.0/24. Run: node tests/n1-printer-config-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const PW = crypto.randomBytes(9).toString('hex');
const IP = '192.0.2.10', SERIAL = '01P00A12345678', CAMERA = 'http://192.0.2.77/snap.jpg';
const s = await startServer();
const call = client(s.H);

/**
 * Printer columns directly from the database (the access code never goes over the interface).
 * @param {number} pid
 * @returns {Record<string, any>}
 */
function row(pid) {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  const found = /** @type {any} */ (db.prepare('SELECT ip, serial, code, live, camera_url FROM printers WHERE id = ?').get(pid));
  db.close();
  return found;
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { extra_camera: true });
  const pid = (await call('GET', 'printers')).body[0].id;
  const full = await call('PUT', 'printer/config', { id: pid, iface: 'bambu', ip: IP, serial: SERIAL, code: 'abcd1234', enabled: true });
  ok(full.status === 200, `Verbindung vollständig gespeichert (${full.status})`);
  const r0 = row(pid);
  ok(r0.ip === IP && r0.serial === SERIAL && r0.code === 'abcd1234' && r0.live === 1, `Ausgangslage (${JSON.stringify(r0)})`);

  const only = await call('PUT', 'printer/config', { id: pid, camera_url: CAMERA });
  const r1 = row(pid);
  ok(only.status === 200 && r1.camera_url === CAMERA, `Kamera gesetzt (${only.status})`);
  ok(r1.ip === IP, `nur camera_url: IP bleibt (${r1.ip})`);
  ok(r1.serial === SERIAL, `nur camera_url: Seriennummer bleibt (${r1.serial})`);
  ok(r1.code === 'abcd1234', 'nur camera_url: Zugangscode bleibt');
  ok(r1.live === 1, `nur camera_url: mitlesen bleibt (live=${r1.live})`);
  ok(only.body.ip === IP && only.body.serial === SERIAL && only.body.code_set === true, 'Antwort zeigt IP, Seriennummer und code_set');

  const model = await call('PUT', 'printer/config', { id: pid, model: 'X1C' });
  const r2 = row(pid);
  ok(model.status === 200 && r2.ip === IP && r2.serial === SERIAL && r2.live === 1 && r2.code === 'abcd1234', 'nur model: nichts geht verloren');

  const off = await call('PUT', 'printer/config', { id: pid, enabled: false });
  ok(off.status === 200 && row(pid).live === 0 && row(pid).ip === IP, 'enabled: false wird gespeichert, IP bleibt');
  await call('PUT', 'printer/config', { id: pid, enabled: true });
  ok(row(pid).live === 1, 'enabled: true wird gespeichert');

  const clear = await call('PUT', 'printer/config', { id: pid, ip: '', serial: '' });
  ok(clear.status === 200 && !row(pid).ip && !row(pid).serial, 'gesendete leere Felder löschen weiterhin');
  ok(row(pid).code === 'abcd1234' && row(pid).live === 1, 'Zugangscode und mitlesen bleiben dabei');
  const dash = await call('PUT', 'printer/config', { id: pid, code: '-' });
  ok(dash.status === 200 && !row(pid).code, 'code „-“ löscht den Zugangscode weiterhin');
} finally {
  await s.stop();
}
