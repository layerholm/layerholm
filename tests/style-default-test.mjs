// Style for new devices (setting style_default):
//  - new installation: default "layerholm", database layerholm.db
//  - Admin can choose the style, unknown values are rejected (400), only style names are saved
//  - qr_base is saved and read unchanged, also with an old host name
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client, APP } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const start = (await call('GET', 'settings')).body;
  ok(start.style_default === 'layerholm', `neue Installation: Vorgabe-Stil layerholm (${start.style_default})`);

  const win = await call('PUT', 'settings', { style_default: 'win' });
  ok(win.status === 200 && (await call('GET', 'settings')).body.style_default === 'win', `Admin setzt „Stil für neue Geräte“ (${win.status})`);
  const standard = await call('PUT', 'settings', { style_default: 'standard' });
  ok(standard.status === 200 && (await call('GET', 'settings')).body.style_default === 'standard', 'Klassisch lässt sich als Vorgabe wählen');

  for (const wrong of ['no-such', '', 42, null, '<script>']) {
    const r = await call('PUT', 'settings', { style_default: wrong });
    ok(r.status === 400, `Stil ${JSON.stringify(wrong)} abgelehnt (${r.status})`);
  }
  ok((await call('GET', 'settings')).body.style_default === 'standard', 'nach abgelehnten Werten bleibt der alte Wert');

  // server and browser lists of the styles match
  const early = fs.readFileSync(path.join(APP, 'public', 'early.js'), 'utf8');
  const list = /var EARLY_STYLES = \[([^\]]+)\]/.exec(early)[1].match(/'([a-z]+)'/g).map((x) => x.slice(1, -1));
  for (const style of list) {
    const r = await call('PUT', 'settings', { style_default: style });
    ok(r.status === 200, `Stil ${style} aus early.js wird angenommen (${r.status})`);
  }

  ok(fs.existsSync(path.join(s.data, 'layerholm.db')), 'neue Installation: Datenbank heißt layerholm.db');

  // QR address: saved value stays as it is; the old host name is still allowed
  for (const address of ['http://lager.home', 'http://lager.fritz.box:3000', 'https://lager.meinname.ddnss.de', 'http://layerholm.home']) {
    const r = await call('PUT', 'settings', { qr_base: address });
    ok(r.status === 200 && (await call('GET', 'settings')).body.qr_base === address, `qr_base ${address} unverändert gespeichert (${r.status})`);
  }
} catch (e) {
  ok(false, `Abbruch: ${e.stack}`);
} finally {
  await s.stop();
}
