// Audit run 9 (pass 4):
// BT9d-03 / F9d-03 – two simultaneous restores fought over the same "Stand vorher" (previous state) and the same .tmp file (both 500
// or one request hung). Now one runs, the other gets 409; afterwards it works again.
// BT9d-05 – an empty or unreadable .db first created a "Stand vorher" (and thereby pushed out real states), then 200
// "tables: 0" or 500. Now 400 before saving, no new "Stand vorher".
// Control check (d057dff): both in parallel not 200/409, empty .db 200, text .db 500, one new before-… each.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
const BK = path.join(s.data, 'backups');
const MB = 1024 * 1024;
/** Size of the database in the space test: need 2 × SIZE_MB, headroom only SIZE_MB, so margin for disk fluctuations is ± SIZE_MB */
const SIZE_MB = 64;
/** @returns {string[]} "Stand vorher" (previous state) files */
const before = () => fs.readdirSync(BK).filter((f) => f.startsWith('before-') && f.endsWith('.db'));
try {
  const pw = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password: pw });
  await call('POST', 'spools', { manufacturer: 'X', material: 'PLA', weight_g: 1000, price: 20 });
  await new Promise((r) => setTimeout(r, 1500)); // wait for the nightly backup at start
  const bk = await call('POST', 'backups', {});
  const pkg = fs.readdirSync(BK).find((f) => /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/.test(f));
  ok(bk.status === 201 && !!pkg, `Sicherung angelegt (${pkg})`);

  // BT9d-05: empty and unreadable .db rejected before the "Stand vorher"
  const count = before().length;
  fs.writeFileSync(path.join(BK, 'layerholm-2026-01-01.db'), '');
  fs.writeFileSync(path.join(BK, 'layerholm-2026-01-02.db'), 'kein SQLite, nur Text');
  const empty = await call('POST', 'backups/layerholm-2026-01-01.db/restore', {});
  const text = await call('POST', 'backups/layerholm-2026-01-02.db/restore', {});
  ok(empty.status === 400 && text.status === 400, `leere/unlesbare .db → 400 (${empty.status} ${JSON.stringify(empty.body)}, ${text.status})`);
  ok(before().length === count, `kein neuer „Stand vorher“ für die Fehlversuche (${count} → ${before().length})`);
  ok((await call('GET', 'spools')).status === 200, 'weiter angemeldet, nichts ersetzt');

  await call('POST', 'auth/login', { name: 'chef', password: pw }); // the old state already logged out here
  // BT9d-03: three at once → exactly one runs, the others 409, none hangs
  const time = setTimeout(() => { ok(false, 'Zurückspielen hängt'); process.exit(1); }, 60000); // upper limit only: a restore that hangs ends the test
  const three = await Promise.all([0, 1, 2].map(() => call('POST', `backups/${pkg}/restore`, {})));
  clearTimeout(time);
  const st = three.map((r) => r.status).sort();
  ok(JSON.stringify(st) === '[200,409,409]', `drei gleichzeitig: ${st.join(', ')} (${JSON.stringify(three.find((r) => r.status === 409)?.body)})`);
  ok(!fs.readdirSync(BK).some((f) => f.endsWith('.tmp')), 'keine .tmp-Reste');
  await call('POST', 'auth/login', { name: 'chef', password: pw }); // restoring logs everyone out
  const after = await call('POST', `backups/${pkg}/restore`, {});
  ok(after.status === 200, `danach geht Zurückspielen wieder (${after.status})`);
  ok(!/TypeError|ReferenceError|EBUSY|Unerwarteter Fehler/.test(s.log()), 'keine Programmfehler im Protokoll');

  // BT9d-08: too little space for unpacked database + "Stand vorher" (SIZE_MB each) → 507 with plain text before the restore
  await call('POST', 'auth/login', { name: 'chef', password: pw });
  const large = path.join(BK, 'layerholm-2026-01-03.db');
  const d = new DatabaseSync(large);
  d.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE users (id INTEGER PRIMARY KEY); CREATE TABLE spools (id INTEGER PRIMARY KEY, b BLOB)');
  d.prepare('INSERT INTO spools (b) VALUES (?)').run(Buffer.alloc(SIZE_MB * MB, 1));
  d.close();
  // The free disk changes on the side (parallel tests create folders and delete them, other programs write): free space is
  // read fresh from the disk, not from the app's 30 s cache, and the headroom is large compared to the fluctuation
  // (SIZE_MB headroom against the need of 2 × SIZE_MB; with a 5 MB database a 3 MB fluctuation would already give 200 instead of 507).
  const plate = fs.statfsSync(s.data);
  const free = plate.bavail * plate.bsize;
  await call('PUT', 'settings', { storage_min_free_mb: Math.floor(free / MB) - SIZE_MB });
  const tight = await call('POST', 'backups/layerholm-2026-01-03.db/restore', {});
  await call('PUT', 'settings', { storage_min_free_mb: 500 });
  ok(tight.status === 507 && /Platz/.test(JSON.stringify(tight.body)), `BT9d-08: zu wenig Platz → 507 (${tight.status} ${JSON.stringify(tight.body)})`);
  ok(!fs.readdirSync(s.data).some((f) => f.startsWith('.restore-')), 'BT9d-08: nichts angefangen');
} catch (e) {
  ok(false, `Abbruch: ${e.stack}`);
} finally {
  if (process.exitCode) console.log(s.log().slice(-2000));
  await s.stop();
}
