// K1c: (a) the page "Datensicherung" (backup) says in one sentence that the receipt archive is not encrypted and where it lies, only when the receipt archive and the
// encryption are both on, without any access data; (b) with a broken key the long text stands in ONE place (the encryption section of the backup page,
// `verschluesselung.problem`), the other places (message of the write ways, 'Mehr › Status', warning list) hold a short text.
// Counter-check: with the code of 0d88cf96 there is no sentence, and the long text stands three times.
// Run: node tests/backup-texts-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, tempDir, setFeatures } from './helpers.mjs';
import { OLD_KEY_FIELD } from './legacy/german-data.mjs';
import { DB_NAME } from '../layerholm/lib/db/database-name.js';

const PASSWORD = 'Passwort fuer die Sicherung 1';
const ACCOUNT = 'Konto-Passwort-fuer-Test-9';
const archive = tempDir('lh-k1c-archive-');
const data = tempDir('lh-k1c-texts-');
const s = await startServer({ data, 'keepData': true });
const call = client(s.H);
await call('POST', 'auth/setup', { name: 'chef', password: ACCOUNT });
/** @returns {Promise<any>} the overview of the backup page */
const plan = async () => (await call('GET', 'backup-plan')).body;
/** @returns {Promise<any>} the encryption state of the overview */
const crypto = async () => (await plan())['encryption'];

// ---------- (a) the sentence about the receipt archive ----------
ok((await plan()).receipt_archive_plain === undefined, 'encryption open, receipt archive off: no sentence');
await call('POST', 'backup-plan/encryption-setup', { 'password': PASSWORD, 'confirmed': true });
ok((await crypto())['state'] === 'active' && (await plan()).receipt_archive_plain === undefined, 'encryption on, receipt archive off: no sentence');
await setFeatures(call, { receipt_archive: true });
ok((await plan()).receipt_archive_plain === undefined, 'receipt archive on but no target yet: no sentence');
const SECRET_USER = 'archive-user', SECRET_PASS = 'GEHEIMES-archiv-passwort-77';
const saved = await call('PUT', 'receipt-archive', { destination: 'own', target: archive, user: SECRET_USER, pass: SECRET_PASS });
ok(saved.status === 200, `receipt archive: own target set (${saved.status} ${JSON.stringify(saved.body).slice(0, 100)})`);
const shown = await plan();
const label = path.join(archive);
ok(shown['receipt_archive_plain'] === label, `encryption on, receipt archive on: the place is given (${shown['receipt_archive_plain']})`);
ok(!JSON.stringify(shown).includes(SECRET_PASS) && !JSON.stringify(shown).includes(SECRET_USER), 'the answer holds no access data of the receipt archive');
// the sentence on the page that is built from this field: measured in Edge (tests/backup-page-edge-test.mjs, case "active")
// off again: encryption off on purpose -> no sentence (the card for the active encryption is not shown either)
const off = await call('POST', 'backup-plan/encryption-off', { 'password': PASSWORD, 'confirmed': true });
ok(off.status === 200 && (await plan()).receipt_archive_plain === undefined, 'encryption off: no sentence');
await call('POST', 'backup-plan/encryption-setup', { 'password': PASSWORD, 'confirmed': true });
await setFeatures(call, { receipt_archive: false });
ok((await plan()).receipt_archive_plain === undefined, 'receipt archive switched off again: no sentence');
await s.stop();

// ---------- (b) the long text once ----------
{
  const d = new DatabaseSync(path.join(data, DB_NAME));
  const row = /** @type {any} */ (d.prepare("SELECT value FROM settings WHERE key = 'backup_encryption'").get());
  const stored = JSON.parse(row.value);
  const bad = { ...stored, key: { ...stored.key, pub: stored.key.pub.slice(0, 20) }, [OLD_KEY_FIELD]: { ...stored.key, pub: stored.key.pub.slice(0, 20) } };
  d.prepare("UPDATE settings SET value = ? WHERE key = 'backup_encryption'").run(JSON.stringify(bad)); d.close();
}
const s2 = await startServer({ data, 'keepData': true });
try {
  const api = client(s2.H);
  await api('POST', 'auth/login', { name: 'chef', password: ACCOUNT });
  const page = (await api('GET', 'backup-plan')).body;
  const full = page['encryption']['problem'];
  const made = await api('POST', 'backups', {});
  const status = await api('GET', 'status');
  const parts = ['Deshalb schreibt Layerholm keine Sicherung', 'Du hast zwei Wege', 'Ältere verschlüsselte Sicherungen öffnest du'];
  ok(parts.every((p) => String(full).includes(p)), 'the full text is in encryption.problem (the backup page)');
  const warning = page['warnings'][0];
  ok(/NICHT mehr geschrieben/.test(warning) && warning.length < 220 && !parts.some((p) => warning.includes(p)), `warning list: a short text (${warning.length} characters)`);
  const said = String(made.body.error);
  const bothWays = /neu ein/.test(said) && /bewusst aus/.test(said);
  ok(made.status === 409 && said.length < 230 && !parts.some((p) => said.includes(p)) && bothWays,
    `"Jetzt sichern" (toast): a short text with both ways out (${String(made.body.error).length} characters)`);
  const statusText = status.text;
  ok(/Schlüssel unbrauchbar/.test(statusText) && !parts.some((p) => statusText.includes(p)), 'Mehr › Status: a short line, no long text');
  const times = (status.text + JSON.stringify(page['warnings']) + JSON.stringify(made.body)).split(parts[1]).length - 1;
  ok(times === 0, `the long text is not repeated in warning list, status and toast (${times} times)`);
} finally { await s2.stop(); }
fs.rmSync(archive, { recursive: true, force: true }); fs.rmSync(data, { recursive: true, force: true });
