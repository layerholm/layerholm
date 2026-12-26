// K1b: the backup encryption is switched on, but the key material is unusable (missing, damaged, too short, lost echo). Then NO way of writing a backup
// may fall back to plain text. Every way stops loudly (German message, log without key material) and leaves no file, not even half of one.
// Parts: 1 modules (nightly, media, complete package, the state shown to the owner, update snapshot, HA copy, the old German echo fields),
//        2 real server (manual backup, move package, restore with "Stand vorher", status, both ways out: set up again / switch off on purpose).
// Counter-check: with the code of K1 (7115a3d1) the nightly, manual, complete and move package come out as plain text and the checks here turn red.
// Run: node tests/backup-key-broken-test.mjs
import { MAGIC } from '../layerholm/lib/auth/encryption.js';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, tempDir } from './helpers.mjs';
import { BACKUP_ECHO as ECHO } from './legacy/german-data.mjs';
import { settingsImStorage } from './backup-stub.mjs';
import { createBackup } from '../layerholm/lib/backup/backup.js';
import { createBackupKey } from '../layerholm/lib/auth/backup-key.js';
import { beforeUpdateTryEncrypted, LAST_VERSION } from '../layerholm/lib/core/package-info.js';
import { haCopyWrite, HA_COPY } from '../layerholm/lib/backup/ha-backup.js';
import { isEncrypted } from '../layerholm/lib/auth/encryption.js';
import { encryptionRead, encryptionStored } from '../layerholm/lib/auth/backup-setting.js';
import { DB_NAME } from '../layerholm/lib/db/database-name.js';

const PASSWORD = 'Password for the backup 1';
const SETTING = 'backup_encryption';
const TODAY = '2026-12-16';
/** HttpError as the server has it. */
class HttpError extends Error {
  /**
   * Error with the HTTP status.
   * @param {number} status
   * @param {string} message
   */
  constructor(status, message) { super(message); this.status = status; }
}

/** Everything the code writes to console while `fn` runs, as one text. @param {() => Promise<void>} fn @returns {Promise<string>} */
async function logOf(fn) {
  const lines = [], saved = { log: console.log, error: console.error, warn: console.warn };
  for (const name of /** @type {const} */ (['log', 'error', 'warn'])) console[name] = (...a) => { lines.push(a.map(String).join(' ')); };
  try { await fn(); } finally { Object.assign(console, saved); }
  return lines.join('\n');
}
/** Files of a folder, recursively, as names relative to it. @param {string} dir @returns {string[]} */
function filesIn(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort();
}
/** Is there any file in the folder that is not encrypted (tar, db) or that is a leftover (tmp)? @param {string} dir @returns {string[]} the offenders */
function plainFilesIn(dir) {
  return filesIn(dir).filter((f) => /\.(tar|db)$/.test(f) && !isEncrypted(path.join(dir, f)) || /\.tmp$|\.enc$/.test(f));
}

// ---------- the variants of an unusable key ----------
/**
 * The variants of an unusable key, as the stored setting would look.
 * @param {any} good a good stored setting
 * @returns {Record<string, Record<string, unknown>>}
 */
function variants(good) {
  const key = good.key;
  return {
    'missing key (enabled, no key)': { enabled: true, [ECHO.on]: true, since: good.since, [ECHO.since]: good.since },
    'key without pub': { enabled: true, key: { kid: key.kid, wrapped: key.wrapped }, [ECHO.on]: true, [ECHO.key]: { kid: key.kid, wrapped: key.wrapped } },
    'damaged key (pub is no key)': { enabled: true, key: { ...key, pub: '%%%not-a-key%%%' }, [ECHO.on]: true, [ECHO.key]: { ...key, pub: '%%%not-a-key%%%' } },
    'too short key (pub cut off)': { enabled: true, key: { ...key, pub: key.pub.slice(0, 20) }, [ECHO.on]: true, [ECHO.key]: { ...key, pub: key.pub.slice(0, 20) } },
    'wrapped key without ct': { enabled: true, key: { ...key, wrapped: { ...key.wrapped, ct: '' } }, [ECHO.on]: true, [ECHO.key]: { ...key, wrapped: { ...key.wrapped, ct: '' } } },
    'key is no object': { enabled: true, key: 'secret-text', [ECHO.on]: true, [ECHO.key]: 'secret-text' },
    // K1 echo: the old German fields say "on", but they lost the key while the English ones still have it (they disagree, the German ones win)
    'echo: on without key': { enabled: true, key, since: good.since, [ECHO.on]: true },
    'echo: only German, damaged': { [ECHO.on]: true, [ECHO.key]: { kid: 'x' } },
    'key material without a decision': { key },
  };
}

// ======================================================= part 1: modules
const root = tempDir('lh-k1b-');
/**
 * Does the text hold any part of the key material?
 * @param {string} text log, message or JSON
 * @param {any} key the key whose parts must not show
 * @returns {boolean}
 */
function sawKeyMaterial(text, key) {
  return [key.pub, key.kid, key.wrapped.ct, key.wrapped.salt, key.wrapped.tag].some((m) => m && text.includes(m));
}
try {
  const data = path.join(root, 'data'), backups = path.join(data, 'backups'), nas = path.join(root, 'nas');
  for (const d of [data, backups, nas, path.join(data, 'purchase-receipts')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(data, 'purchase-receipts', 'a.pdf'), 'receipt');
  fs.mkdirSync(path.join(data, 'photos'), { recursive: true }); fs.writeFileSync(path.join(data, 'photos', 'p.jpg'), 'photo');
  const db = new DatabaseSync(':memory:'); db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const { getSettings, setKey } = settingsImStorage(db);
  const keys = createBackupKey({ db, getSettings, HttpError });
  await keys['setup']({ 'password': PASSWORD, 'confirmed': true });
  const good = getSettings()[SETTING];
  const notes = [];
  /**
   * A copy of the database for the backup (a stand-in with a recognisable text).
   * @param {string} file target
   * @returns {Promise<string>}
   */
  const databaseCopy = async (file) => { fs.writeFileSync(file, 'SQLite format 3 Kunde Alpha'); return file; };
  /** @param {{ encryption?: any }} [over] @returns {ReturnType<typeof createBackup>} */
  const makeBackup = (over = {}) => createBackup({ db, DATA_DIR: data, BACKUP_DIR: backups, getSettings, HttpError, today: () => TODAY, version: () => 't', listBackups: () => [],
    checkResult: () => null, notify: async (kind, key, m) => notes.push(m.title), storage: { canWrite: () => true }, anyPrinting: () => false,
    offsite: { access: () => ({ target: nas, user: '', pass: '', domain: '' }), enabled: () => false, usedSpace: async () => null },
    vacuumInto: databaseCopy, encryption: keys, ...over });
  /** The key for writing (the counter-check against K1 has only "aktiv"). @returns {unknown} */
  const writeOf = () => (keys.writeKey || keys['active'])();
  const backup = makeBackup();

  // reference: encryption on with a good key writes an encrypted package; off writes plain text (unchanged)
  const refFile = path.join(backups, `layerholm-${TODAY}.tar`);
  await backup.buildNightly(refFile);
  ok(isEncrypted(refFile), 'good key: the nightly package is encrypted');
  fs.rmSync(path.join(backups), { recursive: true, force: true }); fs.mkdirSync(backups);

  for (const [name, bad] of Object.entries(variants(good))) {
    setKey(SETTING, bad);
    const state = keys.status();
    ok(state['state'] === 'broken' && /unbrauchbar|beschädigt/.test(String(state['problem'])), `${name}: the state is "broken" with an explanation`);
    ok(keys['active']() === null, `${name}: the reading key stays null (nothing to read with)`);
    let error = /** @type {any} */ (null);
    const logText = await logOf(async () => {
      try { await backup.buildNightly(path.join(backups, `layerholm-${TODAY}.tar`)); } catch (e) { error = e; }
    });
    ok(error && error.status === 409 && /Schlüssel der eingeschalteten Verschlüsselung.*neu ein.*bewusst aus/s.test(error.message),
      `${name}: nightly stops loudly with a German message that says what to do (${error && error.message.slice(0, 60)})`);
    ok(filesIn(backups).length === 0, `${name}: nightly leaves no file, not even half of one (${filesIn(backups).join(', ')})`);
    ok(fs.readdirSync(backups).length === 0, `${name}: no temporary database copy left either`);
    ok(!sawKeyMaterial(`${logText}\n${error && error.message}`, good.key), `${name}: log and message hold no key material`);
    // complete package to the NAS folder
    setKey('complete_plan', { enabled: true, mode: 'daily', time: '02:00' });
    const complete = makeBackup();
    complete.runNow(); await complete.idle();
    const status = getSettings()['complete_status'];
    ok(status && status.ok === false && /Verschlüsselung/.test(status.error) && notes.some((t) => /Komplettsicherung fehlgeschlagen/.test(t)),
      `${name}: complete package fails with the message, the existing warning "Komplettsicherung fehlgeschlagen" is sent`);
    ok(filesIn(nas).length === 0 && !fs.existsSync(path.join(nas, 'Komplett')), `${name}: nothing written to the NAS folder`);
    ok(!sawKeyMaterial(JSON.stringify(status), good.key), `${name}: the saved failure holds no key material`);
    // 'Mehr › Status' and the overview of the backup page
    const rows = [];
    complete.statusRows((group, rowName, rowState, text) => rows.push({ group, rowName, rowState, text }), () => 'x');
    const row = rows.find((r) => r.rowName === 'Verschlüsselung der Pakete');
    ok(row && row.rowState === 'error' && /neu ein|ausschalte/.test(row.text), `${name}: Mehr › Status shows an error row with the way out`);
    const overview = complete.overview();
    ok(/Sicherungen werden NICHT mehr geschrieben/.test(overview['warnings'][0] || ''), `${name}: the overview warns first`);
    ok(!sawKeyMaterial(JSON.stringify(rows) + JSON.stringify(overview), good.key), `${name}: status and overview hold no key material`);
    setKey('complete_plan', { enabled: false });
    setKey('complete_status', null);
    notes.length = 0;
  }

  // the media package alone (a stub that fails only on the third look at the key: nightly reads it twice, then the media package)
  {
    setKey(SETTING, good);
    let looks = 0;
    const failure = new HttpError(409, 'Die Verschlüsselung der Sicherungen ist eingeschaltet, der Schlüssel fehlt.');
    /**
     * The key for writing: good for the first two looks, then it fails.
     * @returns {unknown}
     */
    const failing = () => { if (++looks >= 3) throw failure; return writeOf(); };
    const flipping = { ...keys, writeKey: failing };
    const mediaBackup = makeBackup({ encryption: flipping });
    const log = await logOf(async () => { await mediaBackup.buildNightly(path.join(backups, `layerholm-${TODAY}.tar`)); });
    const media = filesIn(backups).filter((f) => /media/.test(f));
    ok(media.length === 0 && /Medienpaket/.test(log) && !sawKeyMaterial(log, good.key), 'media package: stops with a log line, no media file, no key material');
    ok(plainFilesIn(backups).length === 0, 'media package: no plain text file in the backup folder');
    fs.rmSync(backups, { recursive: true, force: true }); fs.mkdirSync(backups);
  }

  // off on purpose and open behave as before: plain text
  for (const [name, value] of [['off on purpose', { enabled: false }], ['open (no setting)', null]]) {
    setKey(SETTING, value);
    const file = path.join(backups, `layerholm-${TODAY}.tar`);
    await backup.buildNightly(file);
    ok(fs.existsSync(file) && !isEncrypted(file) && keys.status()['state'] !== 'broken', `${name}: unchanged, plain nightly package, no alarm`);
    fs.rmSync(file, { force: true });
  }
  // the old version switched it off on purpose (German field an=false next to English enabled=true): reading gives "off", no abort
  setKey(SETTING, { enabled: true, key: good.key, since: good.since, [ECHO.on]: false, [ECHO.key]: good.key, [ECHO.since]: good.since });
  ok(keys.status()['state'] === 'off' && writeOf() === null, 'echo: an=false (old version switched off on purpose) means off, not broken');
  // the other way: an=true with a good German key while the English fields say off: the old version switched it on again
  setKey(SETTING, { enabled: false, [ECHO.on]: true, [ECHO.key]: good.key, [ECHO.since]: good.since });
  ok(keys.status()['state'] === 'active' && writeOf() !== null, 'echo: German on with a good key wins and writes encrypted');

  // ---------- update snapshot (start of a new version) ----------
  for (const [name, bad] of Object.entries(variants(good)).slice(0, 4)) {
    const folder = path.join(root, `update-${name.replace(/\W+/g, '-')}`); fs.mkdirSync(folder, { recursive: true });
    const udb = new DatabaseSync(path.join(folder, 'u.db'));
    udb.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    udb.prepare('INSERT INTO settings VALUES (?, ?)').run(SETTING, JSON.stringify(bad));
    udb.prepare('INSERT INTO settings VALUES (?, ?)').run(LAST_VERSION, JSON.stringify('1.0.0'));
    let saved = true;
    const logText = await logOf(async () => { saved = await beforeUpdateTryEncrypted(/** @type {any} */ (udb), path.join(folder, 'backups'), () => TODAY, '2.0.0'); });
    ok(saved === false && plainFilesIn(path.join(folder, 'backups')).length === 0 && filesIn(path.join(folder, 'backups')).length === 0,
      `update snapshot, ${name}: stops, no plain "Stand vorher"`);
    ok(!sawKeyMaterial(logText, good.key), `update snapshot, ${name}: log without key material`);
    udb.close();
  }
  {
    const folder = path.join(root, 'update-good'); fs.mkdirSync(folder, { recursive: true });
    const udb = new DatabaseSync(path.join(folder, 'u.db'));
    udb.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    udb.prepare('INSERT INTO settings VALUES (?, ?)').run(SETTING, JSON.stringify(good));
    udb.prepare('INSERT INTO settings VALUES (?, ?)').run(LAST_VERSION, JSON.stringify('1.0.0'));
    const saved = await beforeUpdateTryEncrypted(/** @type {any} */ (udb), path.join(folder, 'backups'), () => TODAY, '2.0.0');
    const made = filesIn(path.join(folder, 'backups')).filter((f) => /\.db$/.test(f));
    ok(saved && made.length === 1 && isEncrypted(path.join(folder, 'backups', made[0])), 'update snapshot with a good key: encrypted as before');
    udb.close();
  }

  // ---------- copy for the Home Assistant backup ----------
  for (const [name, bad] of Object.entries(variants(good)).slice(0, 4)) {
    const folder = path.join(root, `ha-${name.replace(/\W+/g, '-')}`); fs.mkdirSync(folder, { recursive: true });
    const hdb = new DatabaseSync(path.join(folder, DB_NAME));
    hdb.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    hdb.prepare('INSERT INTO settings VALUES (?, ?)').run(SETTING, JSON.stringify(bad)); hdb.close();
    let error = /** @type {any} */ (null);
    try { await haCopyWrite(folder); } catch (e) { error = e; }
    ok(error && /Verschlüsselung/.test(error.message) && !sawKeyMaterial(error.message, good.key), `HA copy, ${name}: stops loudly (script exit code 1)`);
    ok(!fs.existsSync(path.join(folder, HA_COPY)) && filesIn(folder).join() === DB_NAME, `HA copy, ${name}: no file, no temporary file (${filesIn(folder).join(', ')})`);
  }
} finally { fs.rmSync(root, { recursive: true, force: true }); }

// ======================================================= part 2: real server
/** Set the stored setting of a stopped server's data folder. @param {string} data @param {unknown} value @returns {void} */
function settingWrite(data, value) {
  const d = new DatabaseSync(path.join(data, DB_NAME));
  // in the canonical form of this version: another form would make the start repair it (names migration) and ask for the snapshot first
  const state = encryptionRead(value);
  const text = JSON.stringify(state ? encryptionStored(state) : value);
  d.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(SETTING, text);
  d.close();
}
/** The stored setting of a stopped server's data folder. @param {string} data @returns {any} */
function settingRead(data) {
  const d = new DatabaseSync(path.join(data, DB_NAME));
  try { return JSON.parse(/** @type {{ value: string }} */ (d.prepare('SELECT value FROM settings WHERE key = ?').get(SETTING)).value); } finally { d.close(); }
}

const data = tempDir('lh-k1b-srv-');
const accountPassword = 'Account-password-for-test-9';
const first = await startServer({ data, 'keepData': true });
const call = client(first.H);
await call('POST', 'auth/setup', { name: 'chef', password: accountPassword });
const ui = (await call('GET', 'settings')).body.ui || {};
await call('PUT', 'settings', { ui: { ...ui, features: { ...ui.features, customers: true } } });
await call('POST', 'customers', { name: 'Kunde Alpha' });
ok((await call('POST', 'backup-plan/encryption-setup', { 'password': PASSWORD, 'confirmed': true })).body['state'] === 'active', 'server: encryption switched on');
await first.stop();
const goodStored = settingRead(data);
const serverBackups = path.join(data, 'backups');
// the start before the encryption was switched on may have written a plain package: that one is legitimate, new ones are not
const plainBefore = plainFilesIn(serverBackups);

for (const [name, bad] of Object.entries(variants(goodStored)).filter((_, i) => [0, 2, 3, 6].includes(i))) {
  settingWrite(data, bad);
  const s = await startServer({ data, 'keepData': true });
  if (!s['isReady']) { ok(false, `server, ${name}: not started: ${s.log().slice(-300)}`); await s.stop(); continue; }
  const api = client(s.H);
  await api('POST', 'auth/login', { name: 'chef', password: accountPassword });
  const before = filesIn(serverBackups);
  const manual = await api('POST', 'backups', {});
  const label = `server, ${name}`;
  const refused = manual.status === 409 && /Schlüssel der eingeschalteten Verschlüsselung/.test(String(manual.body.error));
  ok(refused, `${label}: backup by hand refused with 409 and the message (${manual.status})`);
  const move = await api('GET', 'migration/export');
  const noTar = !/ustar|SQLite format/.test(move.text.slice(0, 600));
  ok(move.status === 409 && /Verschlüsselung/.test(String(move.body.error)) && noTar, `${label}: move package is refused with 409, no tar in the answer`);
  const moveDb = await api('GET', 'migration/export?only=db');
  ok(moveDb.status === 409, `server, ${name}: move package "database only" is refused too`);
  const restore = await api('POST', `backups/${encodeURIComponent(before.find((f) => /\.tar$/.test(f)) || 'layerholm-2020-01-01.tar')}/restore`, { password: PASSWORD });
  ok(restore.status === 409 || restore.status === 404, `server, ${name}: restoring does not run (it would write a plain "Stand vorher") (${restore.status})`);
  const reset = await api('POST', 'backup-plan/encryption-check', { password: PASSWORD });
  ok(reset.status === 409, `server, ${name}: password check says the encryption is not usable (${reset.status})`);
  const plan = (await api('GET', 'backup-plan')).body;
  ok(plan['encryption']['state'] === 'broken' && /NICHT mehr/.test(plan['warnings'][0] || ''), `server, ${name}: backup page shows "defekt" and warns first`);
  const status = await api('GET', 'status');
  ok(/Verschlüsselung der Pakete/.test(status.text) && /Schlüssel unbrauchbar/.test(status.text), `server, ${name}: Mehr › Status shows the problem`);
  const customers = (await api('GET', 'customers')).body.map((k) => k.name).join('|');
  ok(customers === 'Kunde Alpha', `server, ${name}: data unchanged after the refused restore`);
  const after = filesIn(serverBackups);
  const plainNow = plainFilesIn(serverBackups).filter((f) => !plainBefore.includes(f));
  const added = after.filter((f) => !before.includes(f)).join(', ');
  ok(after.join() === before.join() && plainNow.length === 0, `${label}: the backup folder is unchanged and no new plain file appeared (${added})`);
  const log = s.log();
  const bits = [goodStored.key.pub, goodStored.key.kid, goodStored.key.wrapped.ct, goodStored.key.wrapped.salt];
  const answers = JSON.stringify([manual.body, move.body, plan, status.body]);
  ok(!bits.some((b) => log.includes(b) || answers.includes(b)), `${label}: no key material in log, messages, plan, status`);
  await s.stop();
}

// the way out 1: set up again with a new password; the way out 2: switch off on purpose
settingWrite(data, variants(goodStored)['too short key (pub cut off)']);
{
  const s = await startServer({ data, 'keepData': true });
  const api = client(s.H);
  await api('POST', 'auth/login', { name: 'chef', password: accountPassword });
  const setup = await api('POST', 'backup-plan/encryption-setup', { password: 'A new password 12', confirmed: true });
  ok(setup.status === 200 && setup.body['state'] === 'active', 'way out: setting up the key again works while the old key is broken');
  const made = await api('POST', 'backups', {});
  const newest = (made.body[0] || {}).name;
  ok(made.status < 300 && newest && isEncrypted(path.join(serverBackups, newest)), 'way out: after setting up again the backup is written, encrypted');
  const move = await api('GET', 'migration/export');
  ok(move.status === 200 && move.buf.subarray(0, MAGIC.length).equals(MAGIC), 'way out: the move package works again, encrypted');
  await s.stop();
}
settingWrite(data, variants(goodStored)['missing key (enabled, no key)']);
{
  const s = await startServer({ data, 'keepData': true });
  const api = client(s.H);
  await api('POST', 'auth/login', { name: 'chef', password: accountPassword });
  const off = await api('POST', 'backup-plan/encryption-off', { confirmed: true });
  ok(off.status === 200 && off.body['state'] === 'off', 'way out: switching off on purpose works without a password while the key is broken');
  const made = await api('POST', 'backups', {});
  const newest = (made.body[0] || {}).name;
  ok(made.status < 300 && newest && !isEncrypted(path.join(serverBackups, newest)), 'way out: switched off on purpose, the backup is plain text as before');
  await s.stop();
}
fs.rmSync(data, { recursive: true, force: true });
