// A failed nightly backup is noticed: skipped because the storage is full, or the copy on the network drive fails, a message goes out
// (once), and the last good backup stays. Real server, stand-in ntfy on this machine.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, tempDir, waitUntil } from './helpers.mjs';

const messages = [];
const ntfy = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => { const sent = JSON.parse(body); messages.push({ title: sent.title, body: sent.message }); res.end('{}'); });
});
await new Promise((r) => ntfy.listen(0, '127.0.0.1', r));
const address = /** @type {import('node:net').AddressInfo} */ (ntfy.address()).port;
// noon in the zone of the server, whenever this runs: the nightly backup starts from 3 a.m.
const offset = 12 - new Date().getUTCHours();
const zone = `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`;
let app = await startServer({ keepData: true, env: { TZ_DISPLAY: zone } });
const backups = path.join(app.data, 'backups');
/** Write settings into the stopped database. @param {Record<string, unknown>} values */
const store = (values) => {
  const d = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  const put = d.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(values)) put.run(k, JSON.stringify(v));
  d.close();
};
/** Messages of the backup with this text in the title. @param {string} title */
const found = (title) => messages.filter((m) => m.title.includes(title));
/** Night packages (not the media ones). */
const nights = () => (fs.existsSync(backups) ? fs.readdirSync(backups).filter((f) => /^layerholm-\d.*\.tar$/.test(f)) : []);

try {
  const call = client(app.H);
  await call('POST', 'auth/setup', { name: 'chef', password: 'Test-Passwort-1' });
  await app.stop();
  const disk = fs.statfsSync(app.data);
  fs.rmSync(backups, { recursive: true, force: true });
  store({ notify_channel: 'ntfy', ntfy_server: `http://127.0.0.1:${address}`, ntfy_topic: 't', storage_min_free_mb: Math.floor((disk.blocks * disk.bsize) / 1048576) - 1 });
  app = await app.restartServer({ TZ_DISPLAY: zone });
  ok(await waitUntil(() => found('Nächtliche Sicherung fehlgeschlagen').length > 0), `storage full: message sent (${messages.map((m) => m.title).join(', ')})`);
  ok(/fast voll/.test(found('Nächtliche Sicherung fehlgeschlagen')[0]?.body || '') && !nights().length, 'it names the reason, no package was written');

  app = await app.restartServer({ TZ_DISPLAY: zone });
  await new Promise((r) => setTimeout(r, 1500)); // no second message may come in this time
  ok(found('Nächtliche Sicherung fehlgeschlagen').length === 1, 'the same day: no second message');

  const blocked = path.join(tempDir('lh-offsite-'), 'file');
  fs.writeFileSync(blocked, 'a file where the target folder should be');
  await app.stop();
  store({ storage_min_free_mb: 1, offsite: { enabled: true, target: path.join(blocked, 'copies'), keep: 3 } });
  app = await app.restartServer({ TZ_DISPLAY: zone });
  ok(await waitUntil(() => found('Netzlaufwerk fehlgeschlagen').length > 0, 30000), `copy fails: message sent (${messages.map((m) => m.title).join(', ')})`);
  ok(nights().length === 1 && /Container selbst ist in Ordnung/.test(found('Netzlaufwerk')[0]?.body || ''), 'the backup itself is there, the message says so');
} catch (e) {
  ok(false, `stopped: ${e.stack}`);
} finally {
  await app.stop();
  fs.rmSync(app.data, { recursive: true, force: true });
  ntfy.close();
}
