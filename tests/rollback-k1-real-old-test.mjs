// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// K1: the encryption of the backups and the REAL previous version 3a3fd5ed (NAMES_VERSION 8), extracted with git archive.
// This version gives the fields of the setting backup_encryption English names (an/schluessel/seit → enabled/key/since, NAMES_VERSION 9, now 10 by J1), keeps the German
// fields as an echo, and calls the field `art` of layerholm-migration.json `kind`. The danger: a previous version that finds no German field sees the
// encryption as "open" and writes the next backups in plain text, silently.
// A. The previous app switches the encryption on and makes a backup (encrypted). The new app starts (update): English fields plus echo, user_version = NAMES_VERSION, the
//    same key, new backups encrypted with it. Old backup (before K1) and new backup are restored with the new app; nothing stays in plain text.
// B. The real sequence of install.sh and rollback-windows.ps1: `--check` (3), `--values-back --check` (0), `--values-back`: the setting is exactly what the previous
//    version wrote, the aside copy is encrypted, user_version 8. The previous app on it: encryption on, same key, encrypted backup. It also restores a backup of the NEW version
//    (what happens is written down). The next update moves the setting again.
// C. The previous app on the new database WITHOUT the way back: encryption on, same key, encrypted backups. It changes the password: the new app takes that over (the
//    old password no longer opens new packages). It switches the encryption off on purpose: the new app shows it off.
// Counter-check: without the echo (English fields alone) the previous app says "open" and writes a plain-text package.
// Secrecy: password, recovery code and key material never appear in a log, a status, an error, the settings, the data export or the migration package
// (the counter-probe finds them where they belong: the database file and the package headers).
// Run: node tests/rollback-k1-real-old-test.mjs
/** State words of the encryption: the old version says German, the new one English; both are accepted. @param {unknown} s @returns {unknown} */
const stateWord = (s) => new Map([['aktiv', 'active'], ['aus', 'off'], ['offen', 'open'], ['defekt', 'broken']]).get(String(s)) ?? s;
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok as expect, startServer, client, clientBeforeB3, setFeatures } from './helpers.mjs';
import { previousSetup, runRollback } from './legacy/old-commit.mjs';
import { SETTING_WITH_ECHO } from './legacy/step-words.mjs';
import { MAGIC, isEncrypted } from '../layerholm/lib/auth/encryption.js';
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';

const { oldApp, rollbackTool, data, dbFile } = previousSetup('3a3fd5ed', 'lh-k1-');
const PW = 'Konto-Passwort-fuer-K1-Test', SAFE = 'Passwort fuer die Sicherung 1', SAFE2 = 'Zweites Sicherungspasswort 2';
/** @type {string[]} everything the checks of secrecy look through */
const seen = [];
/** @type {string} recovery code (shown once by the setup) */
let CODE = '';
/** @type {string[]} plain packages that existed before the encryption was switched on (they stay, by design) */
let plainBefore = [];
/** Content hashes of the plain packages from before the switch-on: the app may set one aside under a new name (layerholm-<day>-<HHMM>.tar), the content stays. */
let plainHashes = new Set();
/**
 * Hash a package in backups/ by its content.
 * @param {string} folder data folder
 * @param {string} name file in backups/
 * @returns {string} SHA-256 of the content
 */
const hashOf = (folder, name) => createHash('sha256').update(fs.readFileSync(path.join(folder, 'backups', name))).digest('hex');

/**
 * The setting backup_encryption as stored.
 * @param {string} file database file
 * @returns {{ setting: Record<string, any>|null, version: number }}
 */
function snapshot(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const row = /** @type {{ value: string }|undefined} */ (db.prepare("SELECT value FROM settings WHERE key = 'backup_encryption'").get());
    return { setting: row ? JSON.parse(row.value) : null, version: Number(/** @type {any} */ (db.prepare('PRAGMA user_version').get()).user_version) };
  } finally { db.close(); }
}

/**
 * Key id in the header of a package, null when it is not encrypted.
 * @param {string} file package or database
 * @returns {string|null}
 */
function packageKid(file) {
  const b = fs.readFileSync(file);
  if (!b.subarray(0, MAGIC.length).equals(MAGIC)) return null;
  const n = b.readUInt32BE(MAGIC.length);
  return JSON.parse(b.subarray(MAGIC.length + 4, MAGIC.length + 4 + n).toString('utf8')).kid;
}

/**
 * Run a block against a running app on a data folder.
 * @param {string} label name for the check
 * @param {string|undefined} dir app folder (undefined: this version)
 * @param {string} folder data folder
 * @param {(call: ReturnType<typeof client>, s: Awaited<ReturnType<typeof startServer>>) => Promise<any>} work the block
 * @returns {Promise<any>} result of the block
 */
async function withApp(label, dir, folder, work) {
  const s = await startServer({ data: folder, 'keepData': true, dir, env: { 'DRUCKORDNER_PRIVAT': '0' } });
  expect(s['isReady'], `${label} startet`);
  const call = dir ? clientBeforeB3(client(s.H)) : client(s.H);
  try {
    await call('POST', 'auth/login', { name: 'chef', password: PW });
    return await work(call, s);
  } finally { await s.stop(); seen.push(s.log()); }
}

/**
 * Newest package after a backup run; remembers what the answer said.
 * @param {ReturnType<typeof client>} call client
 * @param {string} folder data folder
 * @returns {Promise<string>} file name
 */
async function backupNow(call, folder) {
  const answer = await call('POST', 'backups', {});
  seen.push(answer.text);
  return path.join(folder, 'backups', answer.body[0].name);
}

/**
 * Status of the encryption, as the app shows it (also noted for the secrecy check).
 * @param {ReturnType<typeof client>} call client
 * @returns {Promise<Record<string, any>>}
 */
async function encryptionState(call) {
  const a = await call('GET', 'backup-plan/encryption');
  seen.push(a.text);
  return a.body;
}

/**
 * Restore a package by name; the restore logs everybody out, so log in again.
 * @param {ReturnType<typeof client>} call client
 * @param {string} name file name in backups/
 * @param {string} [password] password of the package
 * @returns {Promise<{ status: number, error: string }>}
 */
async function restore(call, name, password) {
  const a = await call('POST', `backups/${encodeURIComponent(name)}/restore`, password === undefined ? {} : { 'password': password });
  seen.push(a.text);
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  return { status: a.status, error: String(a.body?.error ?? '') };
}

/**
 * Customer names, sorted.
 * @param {ReturnType<typeof client>} call client
 * @returns {Promise<string>}
 */
async function customers(call) {
  return (await call('GET', 'customers')).body.map((/** @type {{ name: string }} */ k) => k.name).sort().join('|');
}

/**
 * Is every package and "Stand vorher" in the folder encrypted, and is no plain-text rest left?
 * @param {string} folder data folder
 * @returns {{ plain: string[], rest: string[] }}
 */
function backupFolderPlain(folder) {
  const dir = path.join(folder, 'backups');
  const files = fs.readdirSync(dir);
  return {
    plain: plainFiles(folder).filter((f) => !plainBefore.includes(f) && !plainHashes.has(hashOf(folder, f))),
    rest: files.filter((f) => /\.(klar|tmp|enc|part)$/.test(f) || /-dateien$/.test(f)),
  };
}

/**
 * Run the way-back tool of this version on a data folder.
 * @param {string} folder data folder
 * @param {...string} args tool arguments
 * @returns {{ code: number|null, text: string }}
 */
function wayBack(folder, ...args) {
  const res = runRollback(rollbackTool, folder, oldApp, args);
  seen.push(res.text);
  return res;
}

/**
 * Files of a ZIP (deflate, sizes in the local headers): name → text.
 * @param {Buffer} zip the ZIP
 * @returns {Record<string, string>}
 */
function unzip(zip) {
  const files = /** @type {Record<string, string>} */ ({});
  for (let pos = 0; zip.readUInt32LE(pos) === 0x04034b50;) {
    const packed = zip.readUInt32LE(pos + 18), name = zip.readUInt16LE(pos + 26), extra = zip.readUInt16LE(pos + 28), start = pos + 30 + name + extra;
    files[zip.subarray(pos + 30, pos + 30 + name).toString('utf8')] = zlib.inflateRawSync(zip.subarray(start, start + packed)).toString('latin1');
    pos = start + packed;
  }
  return files;
}

/**
 * Packages and databases in backups/ that are not encrypted.
 * @param {string} folder data folder
 * @returns {string[]}
 */
function plainFiles(folder) {
  const dir = path.join(folder, 'backups');
  return fs.readdirSync(dir).filter((f) => /\.(tar|db)$/.test(f) && !isEncrypted(path.join(dir, f)));
}

// ---- A. the previous app switches the encryption on
const old = await (async () => {
  const s = await startServer({ data, 'keepData': true, dir: oldApp, env: { 'DRUCKORDNER_PRIVAT': '0' } });
  const call = clientBeforeB3(client(s.H));
  try {
    await call('POST', 'auth/setup', { name: 'chef', password: PW });
    await setFeatures(call, { customers: true });
    await call('POST', 'customers', { name: 'Kunde Alpha' });
    const open = await encryptionState(call);
    await backupNow(call, data); // before: a plain-text package, as every installation has until it switches on
    plainBefore = plainFiles(data);
    plainHashes = new Set(plainBefore.map((f) => hashOf(data, f)));
    const on = await call('POST', 'backup-plan/encryption-setup', { 'password': SAFE, 'confirmed': true });
    CODE = String(on.body.code ?? '');
    await call('POST', 'customers', { name: 'Kunde Beta' });
    const file = await backupNow(call, data);
    return { open: open['state'], state: on.body['state'], name: path.basename(file), kid: packageKid(file), encrypted: isEncrypted(file) };
  } finally { await s.stop(); seen.push(s.log()); }
})();
const GERMAN_SETTING = snapshot(dbFile);
expect(stateWord(old.open) === 'open' && stateWord(old.state) === 'active' && old.encrypted && !!old.kid,
  `alte Fassung: Verschlüsselung eingeschaltet, Paket verschlüsselt (${old.kid})`);
expect(GERMAN_SETTING.version === 8 && JSON.stringify(Object.keys(GERMAN_SETTING.setting ?? {})) === JSON.stringify(['an', 'schluessel', 'seit']),
  'alte Fassung: die Einstellung hat nur die deutschen Felder an, schluessel, seit, user_version 8');
const KEY = GERMAN_SETTING.setting?.['schluessel'];
expect(KEY?.kid === old.kid && !!CODE, 'der Schlüssel gehört zum Paket, der Wiederherstellungscode wurde einmal gezeigt');

// ---- A.2 the update
fs.cpSync(data, `${data}-vor-update`, { recursive: true });
const update = await withApp('neue Fassung (Update)', undefined, data, async (call) => {
  const state = await encryptionState(call);
  const file = await backupNow(call, data);
  return { state, name: path.basename(file), kid: packageKid(file), encrypted: isEncrypted(file) };
});
const NEW_SETTING = snapshot(dbFile);
expect(NEW_SETTING.version === NAMES_VERSION && JSON.stringify(Object.keys(NEW_SETTING.setting ?? {})) === JSON.stringify(SETTING_WITH_ECHO),
  `Update: user_version ${NAMES_VERSION}, die Einstellung hat die englischen Felder und das Echo (${Object.keys(NEW_SETTING.setting ?? {})})`);
expect(JSON.stringify(NEW_SETTING.setting?.key) === JSON.stringify(KEY) && JSON.stringify(NEW_SETTING.setting?.['schluessel']) === JSON.stringify(KEY)
  && NEW_SETTING.setting?.since === GERMAN_SETTING.setting?.['seit'], 'Update: derselbe Schlüssel, dieselbe Zeit, in beiden Feldgruppen');
expect(stateWord(update.state['state']) === 'active' && update.state.kid === old.kid && update.encrypted && update.kid === old.kid,
  'neue Fassung: Verschlüsselung an, neues Paket mit demselben Schlüssel verschlüsselt');
fs.cpSync(data, `${data}-neu`, { recursive: true }); // C starts from here
fs.cpSync(data, `${data}-neu2`, { recursive: true }); // the counter-check and the secrecy check start from here

// ---- A.3 old and new packages with the new app (requirement 2)
await withApp('neue Fassung (Zurückspielen)', undefined, data, async (call) => {
  const without = await restore(call, old.name);
  expect(without.status === 400 && /Passwort/.test(without.error), `Paket aus der alten Fassung ohne Passwort: klare Meldung (${without.error})`);
  const wrong = await restore(call, old.name, 'ein falsches Passwort');
  expect(wrong.status === 400 && /passt nicht/.test(wrong.error), `falsches Passwort: klare Meldung (${wrong.error})`);
  expect(await customers(call) === 'Kunde Alpha|Kunde Beta', 'nach den Fehlversuchen ist nichts verändert');
  await call('POST', 'customers', { name: 'Kunde Gamma' });
  const fromOld = await restore(call, old.name, SAFE);
  expect(fromOld.status === 200 && await customers(call) === 'Kunde Alpha|Kunde Beta', `Paket aus der alten Fassung (vor K1) lässt sich zurückspielen (${fromOld.error})`);
  const fromNew = await restore(call, update.name, SAFE);
  expect(fromNew.status === 200 && await customers(call) === 'Kunde Alpha|Kunde Beta', `Paket der neuen Fassung lässt sich zurückspielen (${fromNew.error})`);
  const state = await encryptionState(call);
  expect(stateWord(state['state']) === 'active' && state.kid === old.kid, 'danach ist die Verschlüsselung weiter an, derselbe Schlüssel');
});
const afterRestore = snapshot(dbFile);
expect(JSON.stringify(afterRestore.setting) === JSON.stringify(NEW_SETTING.setting), 'nach dem Zurückspielen steht die Einstellung unverändert (aktuell bleibt aktuell)');
const plainA = backupFolderPlain(data);
expect(plainA.plain.length === 0 && plainA.rest.length === 0,
  `kein unverschlüsselter Rest im Ordner backups: nur die Pakete von vor dem Einschalten sind Klartext (${plainA.plain}${plainA.rest})`);

// ---- B. the way back, the real sequence
const hint = wayBack(data, '--check');
expect(hint.code === 3, `--check: kein Zurückspielen (3) (${hint.text.trim().split('\n').pop()})`);
const need = wayBack(data, '--values-back', '--check');
expect(need.code === 0 && /zurücksetzen nötig/.test(need.text), `--values-back --check: nötig (${need.text.trim()})`);
const back = wayBack(data, '--values-back');
expect(back.code === 0 && /gespeicherte Werte auf die deutschen Wörter/.test(back.text), `--values-back (${back.text.trim().split('\n').pop()})`);
const returned = snapshot(dbFile);
expect(returned.version === 8 && JSON.stringify(returned.setting) === JSON.stringify(GERMAN_SETTING.setting),
  'user_version 8, die Einstellung ist genau die der alten Fassung (nur deutsche Felder)');
const asides = fs.readdirSync(path.join(data, 'backups')).filter((f) => /^vorher-rueckweg-.*\.db$/.test(f));
expect(asides.length === 1 && isEncrypted(path.join(data, 'backups', asides[0])),
  'der Stand von vorher liegt verschlüsselt beiseite (kein Klartext, obwohl die Einstellung neu war)');
expect(/nichts zurückzusetzen/.test(wayBack(data, '--values-back').text), 'ein zweiter Lauf tut nichts');

const previousRun = await withApp('alte Fassung auf dem zurückgesetzten Stand', oldApp, data, async (call) => {
  const state = await encryptionState(call);
  const file = await backupNow(call, data);
  const result = { state, kid: packageKid(file), encrypted: isEncrypted(file), restore: null };
  // a package of the NEW version in the previous version: what happens is written down by the checks below
  await call('POST', 'customers', { name: 'Kunde Delta' });
  result.restore = await restore(call, update.name, SAFE);
  result.customers = await customers(call);
  result.after = await encryptionState(call);
  return result;
});
expect(stateWord(previousRun.state['state']) === 'active' && previousRun.state.kid === old.kid && previousRun.encrypted && previousRun.kid === old.kid,
  'alte Fassung nach dem Rückweg: Verschlüsselung an, derselbe Schlüssel, das Paket ist verschlüsselt');
expect(previousRun.restore.status === 200 && previousRun.customers === 'Kunde Alpha|Kunde Beta',
  `alte Fassung spielt ein Paket der neuen Fassung (nach K1) zurück (${previousRun.restore.status} ${previousRun.restore.error})`);
expect(stateWord(previousRun.after['state']) === 'active' && snapshot(dbFile).version === 8, 'danach ist die Verschlüsselung weiter an');
const plainB = backupFolderPlain(data);
expect(plainB.plain.length === 0 && plainB.rest.length === 0, `auch nach der alten Fassung kein Klartext-Paket und kein Rest (${plainB.plain}${plainB.rest})`);
await withApp('neue Fassung nach dem Rückweg', undefined, data, async (call) => {
  const state = await encryptionState(call);
  expect(stateWord(state['state']) === 'active' && state.kid === old.kid, 'erneutes Update: Verschlüsselung an, derselbe Schlüssel');
});
const again = snapshot(dbFile);
expect(again.version === NAMES_VERSION && JSON.stringify(Object.keys(again.setting ?? {})) === JSON.stringify(SETTING_WITH_ECHO),
  'erneutes Update: wieder englische Felder mit Echo');

// ---- C. the previous app on the new database, no way back
const keep = `${data}-neu`;
const keepFile = path.join(keep, 'layerholm.db');
expect(snapshot(keepFile).version === NAMES_VERSION, 'Vorlage C: Datenbank der neuen Fassung, user_version = NAMES_VERSION');
const C = await withApp('alte Fassung auf der Datenbank der neuen Fassung (ohne Rückweg)', oldApp, keep, async (call) => {
  const state = await encryptionState(call);
  const file = await backupNow(call, keep);
  const changed = await call('POST', 'backup-plan/encryption-change', { old_password: SAFE, 'neu': SAFE2, 'confirmed': true });
  seen.push(changed.text);
  const next = await backupNow(call, keep);
  return { state, kid: packageKid(file), encrypted: isEncrypted(file), changed: changed.status, nextEncrypted: isEncrypted(next), nextName: path.basename(next) };
});
expect(stateWord(C.state['state']) === 'active' && C.state.kid === old.kid,
  `C: alte Fassung ohne Rückweg sieht die Verschlüsselung als eingeschaltet, derselbe Schlüssel (${C.state['state']})`);
expect(C.encrypted && C.kid === old.kid, 'C: ihr Sicherungspaket ist verschlüsselt, mit demselben Schlüssel');
expect(C.changed === 200 && C.nextEncrypted, 'C: Passwort geändert, das nächste Paket ist verschlüsselt');
const touched = snapshot(keepFile).setting;
expect(JSON.stringify(touched?.['schluessel']) !== JSON.stringify(touched?.key),
  'C: die alte Fassung hat nur die deutschen Felder geändert, die englischen stehen noch alt (sie weichen ab)');
await withApp('neue Fassung nimmt die Änderung der alten auf', undefined, keep, async (call) => {
  const state = await encryptionState(call);
  expect(stateWord(state['state']) === 'active' && state.kid === old.kid, 'C: neue Fassung: Verschlüsselung an');
  const newPw = await call('POST', 'backup-plan/encryption-check', { 'password': SAFE2 });
  const oldPw = await call('POST', 'backup-plan/encryption-check', { 'password': SAFE });
  seen.push(newPw.text, oldPw.text);
  expect(newPw.status === 200 && oldPw.status === 400, 'C: das neue Passwort der alten Fassung gilt, das alte nicht mehr');
  const fresh = await backupNow(call, keep);
  expect(isEncrypted(fresh) && packageKid(fresh) === old.kid, 'C: neues Paket verschlüsselt');
  const restored = await restore(call, C.nextName, SAFE2);
  expect(restored.status === 200, `C: das Paket der alten Fassung nach der Passwortänderung lässt sich mit dem neuen Passwort zurückspielen (${restored.error})`);
});
const repaired = snapshot(keepFile).setting;
expect(JSON.stringify(repaired?.['schluessel']) === JSON.stringify(repaired?.key) && JSON.stringify(repaired?.key) === JSON.stringify(touched?.['schluessel']),
  'C: der nächste Start gleicht beide Feldgruppen an (der Stand der alten Fassung gilt)');
const off = await withApp('alte Fassung schaltet aus', oldApp, keep, async (call) => {
  const answer = await call('POST', 'backup-plan/encryption-off', { 'confirmed': true, 'password': SAFE2 });
  seen.push(answer.text);
  return answer.status;
});
expect(off === 200, 'C: die alte Fassung schaltet die Verschlüsselung mit Passwort und Bestätigung aus (bewusst)');
await withApp('neue Fassung sieht: bewusst aus', undefined, keep, async (call) => {
  const state = await encryptionState(call);
  expect(stateWord(state['state']) === 'off', `C: neue Fassung zeigt „aus“ (bewusst ausgeschaltet, nicht still) (${state['state']})`);
});
expect(snapshot(keepFile).setting?.enabled === false && snapshot(keepFile).setting?.an === false, 'C: beide Feldgruppen stehen auf aus');

// ---- counter-check: English fields alone, no echo
const bare = `${data}-ohne-echo`;
fs.cpSync(`${data}-neu2`, bare, { recursive: true });
{
  const db = new DatabaseSync(path.join(bare, 'layerholm.db'));
  db.prepare("UPDATE settings SET value = ? WHERE key = 'backup_encryption'").run(JSON.stringify({ enabled: true, key: KEY, since: GERMAN_SETTING.setting?.['seit'] }));
  db.close();
}
const naked = await withApp('Gegenprobe: alte Fassung ohne Echo', oldApp, bare, async (call) => {
  const state = await encryptionState(call);
  const file = await backupNow(call, bare);
  return { state: state['state'], encrypted: isEncrypted(file) };
});
expect(stateWord(naked.state) === 'open' && !naked.encrypted,
  `Gegenprobe: ohne das Echo sieht die alte Fassung „offen“ und schreibt ein Klartext-Paket (${naked.state}, verschlüsselt: ${naked.encrypted})`);

// ---- secrecy
const readings = [], packageBytes = [];
await withApp('neue Fassung (Geheimhaltung)', undefined, `${data}-neu2`, async (call) => {
  await setFeatures(call, { export: true });
  for (const p of ['settings', 'backup-plan', 'backup-plan/encryption', 'backups']) {
    const a = await call('GET', p);
    readings.push(a.text);
    expect(a.status === 200, `GET ${p} antwortet`);
  }
  const attempt = await call('PUT', 'settings', { backup_encryption: { enabled: false } });
  const attemptOld = await call('PUT', 'settings', { backup_encryption: { 'an': false } });
  readings.push(attempt.text, attemptOld.text);
  expect(stateWord((await encryptionState(call))['state']) === 'active', 'PUT settings schaltet die Verschlüsselung weder mit dem neuen noch mit dem alten Feldnamen aus');
  const wrong = await call('POST', 'backup-plan/encryption-check', { 'password': SAFE2 });
  readings.push(wrong.text);
  expect(wrong.status === 400 && !wrong.text.includes(SAFE2), 'Fehlermeldung bei falschem Passwort nennt das Passwort nicht');
  const exported = await call('GET', 'comfort/all.zip');
  expect(exported.status === 200 && exported.buf.length > 0, `Datenexport „Alles als ZIP“ läuft (${exported.status})`);
  const sheets = unzip(exported.buf);
  expect(Object.values(sheets).some((t) => t.includes('Kunde Alpha')),
  'Gegenprobe der Suche: der Export enthält die Kundendaten im Klartext (die Suche würde Schlüssel finden)');
  expect(!Object.keys(sheets).some((n) => /settings|einstellung/i.test(n)), 'der Export hat kein Blatt der Einstellungen');
  readings.push(...Object.values(sheets));
  const move = await call('GET', 'migration/export');
  expect(move.status === 200 && move.buf.subarray(0, MAGIC.length).equals(MAGIC), 'das Umzugspaket ist verschlüsselt');
  packageBytes.push(move.buf.toString('latin1'));
});
const everything = [...seen, ...readings].join('\n');
const WATCHED = { 'öffentlicher Schlüssel': KEY.pub, 'verpackter Schlüssel': KEY.wrapped.ct, 'Passwort': SAFE, 'zweites Passwort': SAFE2, Wiederherstellungscode: CODE };
for (const [name, value] of Object.entries(WATCHED)) {
  expect(!!value && !everything.includes(value), `${name} steht in keinem Protokoll, Status, Fehlertext oder Export`);
}
// the header of every package holds the key wrapped with password and code (by design: that is how the password opens it); nothing else of it
const inPackage = packageBytes.join('\n');
for (const [name, value] of Object.entries({ 'öffentlicher Schlüssel': KEY.pub, 'Passwort': SAFE, 'zweites Passwort': SAFE2, Wiederherstellungscode: CODE })) {
  expect(!inPackage.includes(value), `${name} steht nicht im Umzugspaket`);
}
expect(fs.readFileSync(dbFile).includes(Buffer.from(KEY.pub)), 'Gegenprobe der Suche: in der Datenbankdatei steht der öffentliche Schlüssel (dort gehört er hin)');
expect(fs.readFileSync(path.join(data, 'backups', old.name)).includes(Buffer.from(KEY.wrapped.ct)),
  'Gegenprobe der Suche: im Kopf der Pakete steht der verpackte Schlüssel (dort gehört er hin)');

for (const d of [data, `${data}-neu`, `${data}-neu2`, `${data}-vor-update`, bare]) fs.rmSync(d, { recursive: true, force: true });
