// Snapmaker U1 as Klipper model: selectable in the model list (server and browser), storable on the printer, maintenance like a closed printer.
// No real devices: the printer only gets a model, no address.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { APP, ok, startServer, client } from './helpers.mjs';

const app = await startServer();
const call = client(app.H, { strictMode: true });
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const saved = await call('PUT', 'printer/config', { iface: 'moonraker', name: 'Werkzeugwechsler', model: 'U1' });
  ok(saved.model === 'U1', 'Modell U1 wird gespeichert');
  ok((await call('GET', 'printer/config')).model === 'U1', 'Modell U1 steht in der Druckerkonfiguration');
  const bad = await call.plain('PUT', 'printer/config', { iface: 'moonraker', model: 'U2000' });
  ok(bad.status === 400, 'unbekanntes Modell wird weiter abgewiesen');
  const ctx = vm.createContext({ TERMS_UNCHECKED: '' });
  vm.runInContext(`${fs.readFileSync(path.join(APP, 'public', 'printer-drawings.js'), 'utf8')}\nthis.models = DRAWING_MODELS;`, ctx);
  const u1 = ctx.models.find((m) => m.id === 'U1');
  ok(u1 && /Snapmaker U1/.test(u1.name) && u1.brand === 'other', 'Browser: Modellliste kennt Snapmaker U1');
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
} finally {
  await app.stop();
}
