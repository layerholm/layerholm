// Delete list (audit run 5, BT-2/K5-1; owner decision 30.11.: "deleted customers stay deleted even after restoring
// a backup"): create backup → anonymize customer → restore backup → they stay gone; sessions do not come back,
// the log stays. (Since M9 guests exist only in the gate; the unit tests and the gate scripts check their delete list.) Control check: a normal customer comes back with the backup.
// Run: node tests/delete-list-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
/** All backups of one kind (.tar = night package with photos). @param {string} suffix */
const backups = async (suffix) => (await call('GET', 'backups')).body.filter((b) => b.name.endsWith(suffix)).map((b) => b.name);

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  // From 3 am the server creates a backup itself at start: wait first, otherwise the package below would have its state (flaky test)
  await call('POST', 'backups', {});
  const st = (await call('GET', 'settings')).body;
  await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), wishes: true, customers: true, board: true } } });
  const k1 = (await call('POST', 'customers', { name: 'Erika Beispiel', street: 'Weg 1', zip: '11111', city: 'Ort' })).body;
  const k2 = (await call('POST', 'customers', { name: 'Max Bleibt', city: 'Ort' })).body;

  // Backup (night package .tar with wish photos) – then delete and anonymize
  const bk = await call('POST', 'backups', {});
  const tar = (Array.isArray(bk.body) && bk.body[0] && bk.body[0].name) || (await backups('.tar'))[0]; // name from the response (as in 'sicherung-test')
  ok(bk.status === 201 && !!tar, `Sicherung angelegt (${tar})`);
  ok((await call('POST', `sales/gdpr/${k1.id}`, { confirm: 'ANONYMISIEREN' })).status === 200, 'Kunde anonymisiert');
  await call('DELETE', `customers/${k2.id}`);
  // Audit run 6, A1-01: an account created after the backup must survive the restore (accounts do not come from the backup)
  await call('POST', 'users', { name: 'later', password: PW, role: 'view' });

  // Restore
  const rs = await call('POST', `backups/${tar}/restore`, {});
  ok(rs.status === 200, `Sicherung zurückgespielt (${rs.status} ${JSON.stringify(rs.body).slice(0, 80)})`);
  ok((await call('GET', 'users')).status === 401, 'danach alle abgemeldet (Sitzungen kommen nicht zurück)');
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  const user = (await call('GET', 'users')).body.users;
  ok(user.some((u) => u.name === 'later'), 'A1-01: Konto, das nach der Sicherung angelegt wurde, bleibt (Konten bleiben aktuell)');
  const customers = (await call('GET', 'customers')).body;
  const list = Array.isArray(customers) ? customers : customers.items || [];
  const anonymous = list.find((c) => c.id === k1.id);
  ok(anonymous && /^Anonymisiert /.test(anonymous.name) && !anonymous.street, `anonymisierter Kunde bleibt anonym (${anonymous && anonymous.name})`);
  ok(list.some((c) => c.name === 'Max Bleibt'), 'Gegenprobe: normal gelöschter Kunde kommt mit der Sicherung zurück (nur Löschungen nach DSGVO stehen auf der Liste)');
  const log = (await call('GET', 'log?limit=200')).body;
  const entries = JSON.stringify(log);
  ok(entries.includes(`Sicherung „${tar}“ zurückgespielt`) && entries.includes('chef'), 'Protokoll: welche Sicherung, von wem (Prüflauf 6, K6-8; Protokoll wird nicht ersetzt)');
  const listFile = path.join(s.data, 'delete-list.json');
  ok(!fs.readFileSync(listFile, 'utf8').includes('Erika'), 'Löschliste enthält keinen Klarnamen');

  // Audit run 6: delete list broken (together with the previous version) → restore aborts before anything is replaced
  const gut = fs.readFileSync(listFile);
  fs.writeFileSync(listFile, 'broken');
  fs.writeFileSync(path.join(s.data, 'delete-list.before.json'), 'broken');
  await call('POST', 'customers', { name: 'Nach Der Sicherung', city: 'Ort' });
  const rs2 = await call('POST', `backups/${tar}/restore`, {});
  ok(rs2.status === 409, `kaputte Löschliste: Zurückspielen abgebrochen (${rs2.status} ${JSON.stringify(rs2.body).slice(0, 90)})`);
  const after = (await call('GET', 'customers')).body;
  ok((Array.isArray(after) ? after : after.items || []).some((c) => c.name === 'Nach Der Sicherung'), 'nichts ersetzt (neuer Kunde noch da, weiter angemeldet)');
  fs.writeFileSync(listFile, gut);
  // Decision 4: the list is in the backup and in the move package (both tar, name in plain text in the header block)
  const newBk = await call('POST', 'backups', {});
  const bkName = Array.isArray(newBk.body) && newBk.body[0] && newBk.body[0].name;
  ok(!!bkName && fs.readFileSync(path.join(s.data, 'backups', bkName)).includes('delete-list.json'), `Löschliste im Nachtpaket (${bkName})`);
  const migration = await call('GET', 'migration/export?only=db');
  ok(migration.status === 200 && String(migration.body).includes('delete-list.json'), 'Löschliste auch im Umzugspaket „nur Datenbank“');
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  s.stop();
}
