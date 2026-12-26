// Run 10, bt10-09: capsules of the guest gateway (gateway-capsules.json + gateway-capsule.key) only go into ENCRYPTED packages
// and are only put back where they do not exist yet.
// Usage: node tests/backup-gateway-capsules-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ok } from './helpers.mjs';
import { backupTestEnvironment, tarEntries } from './backup-stub.mjs';

const { s, call, PW, backups, makeBackup: create, newestFile: newest, restore } = await backupTestEnvironment();
const SAFE = 'Passwort fuer die Sicherung 1';
const K = path.join(s.data, 'gateway-capsules.json'), KEY = path.join(s.data, 'gateway-capsule.key');
try {
  await create();
  fs.writeFileSync(K, '{"k1":{"ext_id":1,"name":"Gast","kapsel":"x"}}'); fs.writeFileSync(KEY, 'ab'.repeat(32));

  // unencrypted: no secrets in the package
  const clear = await newest();
  const entriesClear = tarEntries(path.join(backups, clear));
  ok(!entriesClear.some((n) => /(pforte|gateway)-(kapsel|capsule)/.test(n)), 'unverschlüsseltes Paket enthält keine Pforten-Kapseln');

  // encrypted: capsules and key are in the package (plain text not visible in it)
  ok((await call('POST', 'backup-plan/encryption-setup', { password: SAFE, confirmed: true })).body.state === 'active', 'Verschlüsselung eingeschaltet');
  const enc = await newest();
  ok(!fs.readFileSync(path.join(backups, enc)).includes(Buffer.from('Gast')), 'verschlüsseltes Paket zeigt den Namen nicht');
  const copy = 'layerholm-2020-02-02.tar';
  fs.copyFileSync(path.join(backups, enc), path.join(backups, copy));

  // disk lost: both files gone -> they come back
  fs.rmSync(K); fs.rmSync(KEY);
  const r = await restore(copy, SAFE); await call('POST', 'auth/login', { name: 'chef', password: PW });
  ok(r.status === 200, `Zurückspielen (${r.body.error || ''})`);
  ok(fs.existsSync(K) && fs.existsSync(KEY) && fs.readFileSync(K, 'utf8').includes('"Gast"')
    && fs.readFileSync(KEY, 'utf8') === 'ab'.repeat(32), 'Kapseln und Schlüssel sind wieder da');

  // existing files (newer) are never overwritten
  fs.writeFileSync(K, '{"neu":1}'); fs.writeFileSync(KEY, 'cd'.repeat(32));
  const r2 = await restore(copy, SAFE); await call('POST', 'auth/login', { name: 'chef', password: PW });
  ok(r2.status === 200 && fs.readFileSync(K, 'utf8') === '{"neu":1}' && fs.readFileSync(KEY, 'utf8') === 'cd'.repeat(32), 'vorhandene Kapseln und Schlüssel bleiben');

  // only one of the two files there: do not mix (key and capsules belong together)
  fs.rmSync(K);
  const r3 = await restore(copy, SAFE); await call('POST', 'auth/login', { name: 'chef', password: PW });
  ok(r3.status === 200 && !fs.existsSync(K) && fs.readFileSync(KEY, 'utf8') === 'cd'.repeat(32), 'halber Bestand wird nicht mit Paketdateien vermischt');
} finally { await s.stop(); }
