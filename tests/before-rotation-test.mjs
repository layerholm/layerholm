// Restore the oldest "Stand vorher" (previous state) (audit run 9, BT9b-02): restoring first saves the current state as a
// new "Stand vorher" and cleans up old ones in the process (BEFORE_KEEP). Previously the chosen file itself fell victim
// to the cleanup: the restore ended with 404 and the wanted state was gone.
// Also (BT9b-05/06): no half-finished files, "Jetzt sichern" (back up now) with full storage gives 507.
// Control check: without the parameter `schuetzen` in lib/core/package-info.js beforeSave the case turns red (404, file deleted).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
/** Log in again (restoring logs everyone out). @returns {Promise<void>} */
const login = async () => { await call('POST', 'auth/login', { name: 'chef', password: PW }); };

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('POST', 'spools', { manufacturer: 'ORIGINAL', material: 'PLA', color: 'Rot', weight_g: 1000 });
  await call('POST', 'backups');
  const night = (await call('GET', 'backups')).body.find((b) => /^layerholm-\d.*\.tar$/.test(b.name)).name;
  for (let i = 0; i < 3; i++) {
    await call('POST', 'spools', { manufacturer: `NEU-${i}`, material: 'PLA', color: 'Blau', weight_g: 1000 });
    await call('POST', `backups/${night}/restore`);
    await login();
    await new Promise((r) => setTimeout(r, 1100)); // timestamps of the before files in seconds
  }
  const pre = (await call('GET', 'backups/pre')).body;
  ok(pre.length === 3, `drei „Stand vorher“ vorhanden (${pre.length})`);
  const oldest = pre[pre.length - 1].name;
  const r = await call('POST', `backups/${oldest}/restore`);
  ok(r.status === 200, `ältesten Stand vorher zurückgespielt (${r.status})`);
  await login();
  const after = (await call('GET', 'backups/pre')).body.map((p) => p.name);
  ok(after.includes(oldest), `gewählte Datei ist noch da (${after.join(', ')})`);
  const spools = (await call('GET', 'spools')).body.map((x) => x.manufacturer);
  ok(spools.includes('ORIGINAL') && spools.includes('NEU-0'), `Stand des ältesten Vorher eingespielt (${spools.join(',')})`);
  // BT9b-05: "Stand vorher" is created under .tmp and only renamed when finished, so no intermediate file stays behind
  const leftovers = fs.readdirSync(path.join(s.data, 'backups')).filter((f) => f.endsWith('.tmp'));
  ok(!leftovers.length, `keine halbfertigen Dateien im Sicherungsordner (${leftovers.join(', ') || 'none'})`);
  // BT9b-06: "Jetzt sichern" without space reports 507 instead of "angelegt" (created) (control check: before, 201 with the old list)
  // fake "full": limit just above the free space (larger than the whole disk no longer works since F9d-04)
  await call('PUT', 'settings', { storage_min_free_mb: Math.ceil((await call('GET', 'storage')).body.free / 1048576) + 100 });
  const full = await call('POST', 'backups');
  ok(full.status === 507 && /Speicher fast voll/.test(full.text), `Jetzt sichern bei vollem Speicher: 507 (${full.status})`);
  await call('PUT', 'settings', { storage_min_free_mb: 300 });
} catch (e) {
  ok(false, `Abbruch: ${e.stack}`);
} finally {
  await s.stop();
}
