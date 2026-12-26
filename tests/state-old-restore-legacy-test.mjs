// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// R25 (switch removed): Backups that were created with the state BEFORE the removal can be restored with the current state.
// The files in tests/fixtures/old-state/ were built by tests/legacy/state-old-create.mjs with the unchanged state (encrypted, with password and
// recovery code): app backup (night package), media package, move package (with gate key), copy of the Home Assistant backup.
// Checked via the running server: restore with password and with code, the key in the settings (password check), move into a
// fresh installation, gate key back in the data folder, restore the HA copy. Control checks: a wrong password changes nothing.
// Control check for the fixed bytes themselves: tests/unit/format-ids.test.mjs. Run: node tests/state-old-restore-legacy-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, skip, startServer, client, TESTS } from './helpers.mjs';

const FIX = path.join(TESTS, 'fixtures', 'old-state');
const expected = JSON.parse(fs.readFileSync(path.join(FIX, 'expected.json'), 'utf8'));
const PW_NEW = 'Frische Installation 99';
const MEDIA = 'layerholm-media-2026-12-14.tar';
/** Read a file from the fixtures of the old state. @param {string} n File name @returns {Buffer} */
const read = (/** @type {string} */ n) => fs.readFileSync(path.join(FIX, n));
/** Customer names of the database of an installation, sorted. @param {{ data: string }} s test server @returns {string} */
const customers = (s) => {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'), { readOnly: true });
  try { return db.prepare('SELECT name FROM customers ORDER BY name').all().map((k) => k.name).join('|'); } finally { db.close(); }
};
/** Upload a move package into an installation without an account. @param {{ B: string, H: string }} s @param {string} pw @returns {Promise<Response>} */
const migration = (s, pw) => fetch(`${s.B}umzug/import`, { method: 'POST', body: read('layerholm-move-old.tar'),
  headers: { origin: s.H, 'content-type': 'application/octet-stream', 'x-package-password': encodeURIComponent(pw) } });

const s1 = await startServer(), s2 = await startServer(), s3 = await startServer();
try {
  // --- App backup (night package) and media package in a running installation with its own account
  const c1 = client(s1.H);
  await c1('POST', 'auth/setup', { name: 'admin', password: PW_NEW });
  const backups = path.join(s1.data, 'backups');
  fs.mkdirSync(backups, { recursive: true });
  for (const n of expected.files) fs.copyFileSync(path.join(FIX, n), path.join(backups, n));
  /** Restore a backup. @param {string} n File name @param {string} pw Password */
  const restore = (/** @type {string} */ n, /** @type {string} */ pw) => c1('POST', `backups/${encodeURIComponent(n)}/restore`, { password: pw });
  const wrong = await restore(expected.night, 'Falsches Passwort 123');
  ok(wrong.status === 400 && !customers(s1).includes(expected.customer), `Gegenprobe: falsches Passwort lehnt die App-Sicherung ab, nichts verändert (${wrong.status})`);
  const withCode = await restore(expected.night, expected.code.toLowerCase().replace(/-/g, ' '));
  await c1('POST', 'auth/login', { name: expected.account.name, password: expected.account.password });
  ok(withCode.status === 200 && customers(s1) === expected.customer,
    `App-Sicherung mit dem Wiederherstellungscode zurückgespielt (${withCode.status} ${withCode.body?.error || ''})`);
  await c1('POST', 'auth/login', { name: 'admin', password: PW_NEW });
  const withPw = await restore(expected.night, expected.password);
  ok(withPw.status === 200, `App-Sicherung mit dem Passwort zurückgespielt (${withPw.status} ${withPw.body?.error || ''})`);
  await c1('POST', 'auth/login', { name: 'admin', password: PW_NEW });
  const med = await restore(MEDIA, expected.password);
  ok(med.status === 200 && fs.readFileSync(path.join(s1.data, 'photos', 'f1.jpg'), 'utf8') === expected.photo, `Medienpaket zurückgespielt, Foto liegt wieder da (${med.status})`);
  ok(fs.readFileSync(path.join(s1.data, 'purchase-receipts', 'k1.pdf'), 'utf8') === expected.receipt, 'Medienpaket: Kaufbeleg liegt wieder da');

  // --- Move package into a fresh installation (with gate key)
  ok((await migration(s2, 'Falsches Passwort 123')).status === 400, 'Gegenprobe: Umzugspaket mit falschem Passwort abgelehnt');
  const u = await migration(s2, expected.password);
  const c2 = client(s2.H);
  await c2('POST', 'auth/login', { name: expected.account.name, password: expected.account.password });
  ok(u.status === 200 && customers(s2) === expected.customer, `Umzugspaket in frische Installation eingespielt (${u.status})`);
  const key = path.join(s2.data, 'gateway-capsule.key');
  ok(fs.existsSync(key) && fs.readFileSync(key, 'utf8') === expected.gatewayKey, 'Pforte-Schlüssel (gateway-capsule.key) steht unverändert im Datenordner');
  ok(fs.readFileSync(path.join(s2.data, 'gateway-capsules.json'), 'utf8') === expected.gatewayCapsules, 'Pforte-Kapseln (gateway-capsules.json) stehen unverändert da');
  if (process.platform !== 'win32') ok((fs.statSync(key).mode & 0o777) === 0o600, 'Pforte-Schlüssel hat die Rechte 0600');
  else skip('Rechte 0600 des Pforte-Schlüssels: Dateirechte gibt es unter Windows nicht');

  // --- load a copy of the Home Assistant backup
  fs.copyFileSync(path.join(FIX, 'ha-backup.db'), path.join(s3.data, 'ha-backup-restore.db'));
  const c3 = client(s3.H);
  const haWrong = await c3('POST', 'migration/ha-copy', { password: 'Falsches Passwort 123' });
  ok(haWrong.status === 400, `Gegenprobe: HA-Kopie mit falschem Passwort abgelehnt (${haWrong.status})`);
  const ha = await c3('POST', 'migration/ha-copy', { password: expected.password });
  await c3('POST', 'auth/login', { name: expected.account.name, password: expected.account.password });
  ok(ha.status === 200 && customers(s3) === expected.customer, `HA-Sicherungskopie eingespielt (${ha.status} ${ha.body?.error || ''})`);
  const probe = await c3('POST', 'backup-plan/encryption-check', { password: expected.password });
  ok(probe.status === 200 && probe.body.ok === true,
    `Schlüssel in den Einstellungen der HA-Kopie (vom alten Stand umhüllt) öffnet sich mit dem Passwort (${probe.status} ${JSON.stringify(probe.body)})`);
  const probeWrong = await c3('POST', 'backup-plan/encryption-check', { password: 'Falsches Passwort 123' });
  ok(probeWrong.status === 400, 'Gegenprobe: falsches Passwort wird bei der Probe abgelehnt');
} finally { await s1.stop(); await s2.stop(); await s3.stop(); }
