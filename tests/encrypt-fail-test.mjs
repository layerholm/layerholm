// K1c: if encrypting a snapshot fails although the key is good (disk full, target read-only), the process stops. The unencrypted snapshot is deleted,
// no plain file stays (not even a .tmp), the running or old version is untouched, and the German message names the cause.
// Ways: before the update, before the move to the English names (start), before the way back (--values-back), before restoring, before "reset everything",
// before importing a package, before merging the varieties (start). Fault injection: tests/enospc-preload.mjs (every write of `*.enc.tmp` fails).
// Counter-check: with the code of K1b (0d88cf96) the snapshot stays as a plain file, the update/start goes on, and these checks turn red.
// Run: node tests/encrypt-fail-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, tempDir, TESTS, APP } from './helpers.mjs';
import { settingsImStorage } from './backup-stub.mjs';
import { createBackupKey } from '../layerholm/lib/auth/backup-key.js';
import { beforeEncrypt, beforeStateCreate, beforeUpdateTryEncrypted, LAST_VERSION } from '../layerholm/lib/core/package-info.js';
import { isEncrypted } from '../layerholm/lib/auth/encryption.js';
import { encryptionStored } from '../layerholm/lib/auth/backup-setting.js';
import { OLD_BEFORE_PREFIX, OLD_BACKUP_ENCRYPTION_ECHO, OLD_BACKUP_ENCRYPTION_SETTING } from './legacy/german-data-slice2.mjs';
import { OLD_ASIDE } from './legacy/german-data.mjs';
import { DB_NAME } from '../layerholm/lib/db/database-name.js';

const PASSWORD = 'Password for the backup 1';
const ACCOUNT = 'Account-password-for-test-9';
const SETTING = 'backup_encryption';
const TODAY = '2026-12-16';
const PRELOAD = `--import=${pathToFileURL(path.join(TESTS, 'enospc-preload.mjs')).href}`;
const FIXTURE = path.join(TESTS, 'fixtures', 'old-state', 'names-old.db');
const PLAIN_DB = `${OLD_BEFORE_PREFIX}2020-05-05-050505.db`;
const KEY_ENC = { 'password': PASSWORD, 'confirmed': true };
const PLAIN_TEXT = 'SQLite format 3 Kunde Alpha';
const NO_FAULT = /** @type {string[]} */ ([]);
/** HttpError as the server has it. */
class HttpError extends Error {
  /**
   * Error with the HTTP status of the answer.
   * @param {number} status
   * @param {string} message
   */
  constructor(status, message) { super(message); this.status = status; }
}
/**
 * Files of a folder, recursively, as names relative to it, sorted.
 * @param {string} dir
 * @returns {string[]}
 */
function filesIn(dir) {
  if (!fs.existsSync(dir)) return [];
  const found = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
  return found.map((e) => path.relative(dir, path.join(e.parentPath, e.name))).sort();
}
/**
 * Snapshots and leftovers: everything a failed encryption could leave.
 * @param {string} dir
 * @returns {string[]}
 */
function leftovers(dir) {
  return filesIn(dir).filter((f) => new RegExp(`^(before|${OLD_BEFORE_PREFIX.slice(0, -1)})-|\\.tmp$|\\.pending$|\\.offen$|\\.names$`).test(path.basename(f)));
}
/**
 * Plain SQLite files in the folder (not encrypted).
 * @param {string} dir
 * @returns {string[]}
 */
function plainDatabases(dir) {
  return filesIn(dir).filter((f) => f.endsWith('.db') && !isEncrypted(path.join(dir, f)));
}
/**
 * A good stored key, set up in memory.
 * @returns {Promise<any>}
 */
async function goodKey() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const { getSettings } = settingsImStorage(db);
  await createBackupKey({ db, getSettings, HttpError })['setup'](KEY_ENC);
  return getSettings()[SETTING];
}
/**
 * Wait for the end of a server process that should stop by itself.
 * @param {any} s
 * @returns {Promise<number|null>}
 */
async function exitOf(s) {
  if (s.srv.exitCode === null) await new Promise((resolve) => { s.srv.once('exit', resolve); setTimeout(resolve, 60000); }); // upper limit only: the exit ends the wait
  return s.srv.exitCode;
}
/**
 * Replacement for console.error while a failure is expected.
 * @returns {void}
 */
function silence() {}
/**
 * Run `fn` with console.error muted; the error it throws comes back, not thrown.
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<{ value: T|null, error: any }>}
 */
async function quietly(fn) {
  const saved = console.error;
  console.error = silence;
  try { return { value: await fn(), error: null }; } catch (e) { return { value: null, error: e }; } finally { console.error = saved; }
}
/**
 * Start the app on a fresh folder, create the account, switch the encryption on, stop it again.
 * @param {string} folder
 * @returns {Promise<void>}
 */
async function setupEncrypted(folder) {
  const first = await startServer({ data: folder, 'keepData': true });
  const api = client(first.H);
  await api('POST', 'auth/setup', { name: 'chef', password: ACCOUNT });
  await api('POST', 'backup-plan/encryption-setup', KEY_ENC);
  await first.stop();
}
/**
 * Start the app on the folder (with or without the fault), run `check` against it, stop it.
 * @param {string} folder
 * @param {string[]} args node options, e.g. the preload
 * @param {(s: any) => Promise<void>} check
 * @returns {Promise<void>}
 */
async function withApp(folder, args, check) {
  const s = await startServer({ data: folder, 'keepData': true, args });
  try { await check(s); } finally { await s.stop(); }
}
/**
 * Names of all tables of a database file.
 * @param {string} file
 * @returns {string}
 */
function tableNames(file) {
  const x = new DatabaseSync(file);
  try { return x.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r['name']).join(); } finally { x.close(); }
}
/**
 * Number of rows in the table `sorts`.
 * @param {string} file
 * @returns {number}
 */
function sortCount(file) {
  const x = new DatabaseSync(file);
  try { return /** @type {any} */ (x.prepare('SELECT COUNT(*) n FROM sorts').get()).n; } finally { x.close(); }
}
/**
 * Customer names as the app lists them.
 * @param {any} api
 * @returns {Promise<string>}
 */
async function customerNames(api) {
  return (await api('GET', 'customers')).body.map((/** @type {any} */ k) => k.name).sort().join('|');
}
/**
 * Does the folder hold a snapshot, a marker or a .tmp, or a plain database?
 * @param {string} backups
 * @returns {boolean}
 */
function hasTraces(backups) {
  return leftovers(backups).length > 0 || plainDatabases(backups).length > 0;
}

const good = await goodKey();
const root = tempDir('lh-k1c-');
try {
  // ======================================================= part 1: modules, in this process the writes of *.enc.tmp fail
  await import('./enospc-preload.mjs');
  const dir = path.join(root, 'mod');
  fs.mkdirSync(dir);
  const table = { ENOSPC: /Speicher ist voll/, EROFS: /schreibgeschützt/, EACCES: /Schreibberechtigung/ };
  for (const [code, text] of Object.entries(table)) {
    process.env.K1C_FAULT = code;
    const pre = path.join(dir, `${OLD_BEFORE_PREFIX}2026-12-16-101010.db`);
    fs.writeFileSync(pre, PLAIN_TEXT);
    const { error } = await quietly(() => beforeEncrypt(pre, good.key, 'Der Stand vor dem Test'));
    const named = error && [503, 507].includes(error.status) && /^Der Stand vor dem Test konnte nicht verschlüsselt werden/.test(error.message);
    ok(named && text.test(error.message), `${code}: beforeEncrypt throws with the German cause (${error && error.message.slice(0, 90)})`);
    ok(/Zwischenstand wurde gelöscht/.test(error?.message) && /nichts verändert/.test(error?.message), `${code}: the message says the snapshot is deleted and nothing changed`);
    ok(filesIn(dir).length === 0, `${code}: no file left, no plain snapshot, no .tmp (${filesIn(dir).join(', ')})`);
  }
  process.env.K1C_FAULT = 'ENOSPC';
  const noKey = path.join(dir, 'without-key.db');
  fs.writeFileSync(noKey, 'SQLite format 3');
  ok(await beforeEncrypt(noKey, null) === false && fs.existsSync(noKey), 'no key (encryption off): nothing to do, the file stays (unchanged)');
  fs.rmSync(noKey);

  // update snapshot: returns false, no snapshot, no marker, LAST_VERSION unchanged, the cause reaches the caller
  for (const names of [false, true]) {
    const folder = path.join(root, `update-${names}`);
    fs.mkdirSync(folder, { recursive: true });
    const udb = new DatabaseSync(path.join(folder, 'u.db'));
    udb.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    const put = udb.prepare('INSERT INTO settings VALUES (?, ?)');
    put.run(SETTING, JSON.stringify(encryptionStored({ enabled: true, key: good.key, since: good.since })));
    put.run(LAST_VERSION, JSON.stringify('1.0.0'));
    let cause = /** @type {any} */ (null);
    /**
     * Keeps the cause the update snapshot passes on.
     * @param {unknown} e
     * @returns {void}
     */
    const keep = (e) => { cause = e; };
    const opt = { names, onError: keep };
    const result = await quietly(() => beforeUpdateTryEncrypted(/** @type {any} */ (udb), path.join(folder, 'backups'), () => TODAY, '2.0.0', opt));
    const said = /Der Stand vor dem Update konnte nicht verschlüsselt werden/.test(cause?.message);
    ok(result.value === false && said, `update snapshot (names: ${names}): fails, the cause is passed on`);
    const left = filesIn(path.join(folder, 'backups'));
    ok(left.length === 0, `update snapshot (names: ${names}): no snapshot, no marker, no .tmp (${left.join(', ')})`);
    const version = /** @type {any} */ (udb.prepare('SELECT value FROM settings WHERE key = ?').get(LAST_VERSION)).value;
    ok(JSON.parse(version) === '1.0.0', `update snapshot (names: ${names}): LAST_VERSION unchanged`);
    udb.close();
  }
  // stand before restoring / resetting / importing (beforeStateCreate): throws, the copy is gone
  {
    const folder = path.join(root, 'state');
    const udb = new DatabaseSync(':memory:');
    /**
     * Stands in for the copy made in the backup thread.
     * @param {string} file
     * @returns {Promise<string>}
     */
    const copy = async (file) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, PLAIN_TEXT);
      return file;
    };
    const { error } = await quietly(() => beforeStateCreate(copy, /** @type {any} */ (udb), folder, () => TODAY, good.key, '', 'Der Stand vor dem Zurückspielen'));
    const said = /Der Stand vor dem Zurückspielen konnte nicht verschlüsselt werden/.test(error?.message);
    ok(error?.status === 507 && said, 'stand before restoring: throws with the German message');
    ok(filesIn(folder).length === 0, `stand before restoring: no copy left (${filesIn(folder).join(', ')})`);
  }
  delete process.env.K1C_FAULT;

  // ======================================================= part 2: real server, good key, disk full
  const data = tempDir('lh-k1c-srv-');
  const first = await startServer({ data, 'keepData': true });
  const call1 = client(first.H);
  await call1('POST', 'auth/setup', { name: 'chef', password: ACCOUNT });
  const ui = (await call1('GET', 'settings')).body.ui || {};
  await call1('PUT', 'settings', { ui: { ...ui, features: { ...ui.features, customers: true } } });
  await call1('POST', 'customers', { name: 'Kunde Alpha' });
  await call1('POST', 'backup-plan/encryption-setup', KEY_ENC);
  const made = await call1('POST', 'backups', {});
  const packageName = (made.body[0] || {}).name;
  await call1('POST', 'customers', { name: 'Kunde Beta' });
  await first.stop();
  const backups = path.join(data, 'backups');
  const plainTarget = path.join(backups, PLAIN_DB).replace(/\\/g, '/');
  const vacuum = new DatabaseSync(path.join(data, DB_NAME)); // a plain "Stand vorher" (database only) to restore with confirmation
  vacuum.exec(`VACUUM INTO '${plainTarget}'`);
  vacuum.close();
  ok(packageName && isEncrypted(path.join(backups, packageName)), 'setup: encrypted package exists');
  const restoreUrl = `backups/${encodeURIComponent(packageName)}/restore`;

  await withApp(data, [PRELOAD], async (s) => {
    const api = client(s.H);
    await api('POST', 'auth/login', { name: 'chef', password: ACCOUNT });
    ok(await customerNames(api) === 'Kunde Alpha|Kunde Beta', 'disk full: start state (Alpha, Beta)');
    const attempts = [
      ['restore a package', () => api('POST', restoreUrl, { password: PASSWORD }), /Der Stand vor dem Einspielen/],
      ['restore a snapshot (database)', () => api('POST', `backups/${PLAIN_DB}/restore`, { 'plaintext_confirmed': true }), /Der Stand vor dem Zurückspielen/],
      ['reset everything', () => api('POST', 'demo/reset', { password: ACCOUNT, confirm: 'ZURÜCKSETZEN' }), /Der Stand vor dem Zurücksetzen/],
    ];
    for (const [name, run, text] of /** @type {[string, () => Promise<any>, RegExp][]} */ (attempts)) {
      const before = leftovers(backups).join();
      const r = await run();
      const said = String(r.body.error);
      const german = text.test(said) && /Speicher ist voll/.test(said) && /nichts verändert/.test(said);
      ok(r.status === 507 && german, `disk full, ${name}: stops with the German cause (${r.status} ${said.slice(0, 110)})`);
      ok(leftovers(backups).join() === before, `disk full, ${name}: no new snapshot, no .tmp (${leftovers(backups).join(', ')})`);
      ok(await customerNames(api) === 'Kunde Alpha|Kunde Beta', `disk full, ${name}: the data are unchanged`);
    }
    const plain = plainDatabases(backups).filter((f) => f !== PLAIN_DB);
    ok(plain.length === 0, `disk full: no plain database appeared (${plain.join(', ')})`);
  });
  // control: without the fault the same restore works and writes an encrypted snapshot
  await withApp(data, NO_FAULT, async (s) => {
    const api = client(s.H);
    await api('POST', 'auth/login', { name: 'chef', password: ACCOUNT });
    const r = await api('POST', restoreUrl, { password: PASSWORD });
    ok(r.status === 200 && r.body.before && isEncrypted(path.join(backups, r.body.before)), 'control without the fault: restoring works, the snapshot before is encrypted');
  });
  fs.rmSync(data, { recursive: true, force: true });

  // ======================================================= part 3: start, move to the English names (old names, good key, disk full)
  {
    const folder = tempDir('lh-k1c-names-');
    const file = path.join(folder, DB_NAME);
    fs.copyFileSync(FIXTURE, file);
    const d = new DatabaseSync(file);
    const stored = JSON.stringify({ [OLD_BACKUP_ENCRYPTION_ECHO.enabled]: true, [OLD_BACKUP_ENCRYPTION_ECHO.key]: good.key, [OLD_BACKUP_ENCRYPTION_ECHO.since]: good.since });
    d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(OLD_BACKUP_ENCRYPTION_SETTING, stored);
    d.close();
    const tablesBefore = tableNames(file);
    const failing = await startServer({ data: folder, 'keepData': true, args: [PRELOAD], 'awaitState': false });
    const code = await exitOf(failing);
    const log = failing.log();
    ok(code === 1 && /Der Stand vor dem Update konnte nicht verschlüsselt werden/.test(log) && /Speicher ist voll/.test(log) && /startet so nicht/.test(log),
      `names start, disk full: the app stops (exit ${code}) with the cause in German`);
    ok(!hasTraces(path.join(folder, 'backups')), 'names start, disk full: no snapshot, no marker, no plain file left');
    ok(tableNames(file) === tablesBefore, 'names start, disk full: the database is unchanged (old names)');
    await withApp(folder, NO_FAULT, async (again) => {
      const made2 = leftovers(path.join(folder, 'backups')).filter((f) => /^before-update-.*\.db$/.test(f));
      const encrypted = made2.length === 1 && isEncrypted(path.join(folder, 'backups', made2[0]));
      ok(again['isReady'] && encrypted, `names start, control without the fault: starts, the snapshot is encrypted (${made2.join(', ')})`);
    });
    fs.rmSync(folder, { recursive: true, force: true });
  }

  // ======================================================= part 4: start, merging the varieties (good key, disk full)
  {
    const folder = tempDir('lh-k1c-merge-');
    const file = path.join(folder, DB_NAME);
    await setupEncrypted(folder);
    const OLD_SORTS = `CREATE TABLE sorts (id INTEGER PRIMARY KEY AUTOINCREMENT, manufacturer TEXT NOT NULL, material TEXT NOT NULL, color TEXT NOT NULL DEFAULT '',
      min_stock INTEGER, nozzle_temp TEXT, bed_temp TEXT, plate TEXT, flow_ratio TEXT, k_value TEXT, studio_profile TEXT, notes TEXT, UNIQUE (manufacturer, material, color))`;
    const d = new DatabaseSync(file);
    const extra = d.prepare('PRAGMA table_info(sorts)').all().map((c) => String(c['name'])).filter((c) => !OLD_SORTS.includes(` ${c} `) && c !== 'id');
    d.exec(`DROP TABLE sorts; ${OLD_SORTS};`);
    for (const c of extra) d.exec(`ALTER TABLE sorts ADD COLUMN ${c}`);
    for (const row of [['Bambu', 'PLA', 'Rot'], ['bambu', 'pla', 'rot']]) d.prepare('INSERT INTO sorts (manufacturer, material, color) VALUES (?, ?, ?)').run(...row);
    d.close();
    await withApp(folder, [PRELOAD], async (failing) => {
      ok(failing['isReady'], 'merge, disk full: the app still starts');
      ok(/nicht zusammengeführt/.test(failing.log()) && /Speicher ist voll/.test(failing.log()), 'merge, disk full: the log says why the merge did not run');
    });
    ok(sortCount(file) === 2, `merge, disk full: the varieties are NOT merged (${sortCount(file)} rows, expected 2)`);
    ok(!hasTraces(path.join(folder, 'backups')), 'merge, disk full: no snapshot, no .tmp, no plain file');
    await withApp(folder, NO_FAULT, async (again) => {
      const made3 = leftovers(path.join(folder, 'backups')).filter((f) => f.endsWith('.db'));
      const encrypted = made3.length === 1 && isEncrypted(path.join(folder, 'backups', made3[0]));
      ok(again['isReady'] && sortCount(file) === 1 && encrypted, 'merge, control without the fault: merged, the snapshot before is encrypted');
    });
    fs.rmSync(folder, { recursive: true, force: true });
  }

  // ======================================================= part 5: the way back (--values-back), good key, disk full
  {
    const folder = tempDir('lh-k1c-back-');
    await setupEncrypted(folder);
    const tool = path.join(APP, 'lib', 'db', 'names-rollback.js');
    const toolArgs = [tool, '--data', folder, '--names-version', '1', '--values-back'];
    /**
     * Run the way-back tool.
     * @param {string[]} options node options before the script
     * @returns {import('node:child_process').SpawnSyncReturns<string>}
     */
    const run = (options) => spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', ...options, ...toolArgs],
      { timeout: 300000, encoding: 'utf8', env: { ...process.env, LAYERHOLM_NO_PROMPT: '1' } });
    const failing = run([PRELOAD]);
    const out = `${failing.stdout}${failing.stderr}`;
    const named = /Die laufende Datenbank konnte nicht verschlüsselt werden/.test(out) && /Speicher ist voll/.test(out);
    ok(failing.status !== 0 && named, `way back, disk full: stops with the cause (exit ${failing.status})`);
    const copiesLeft = leftovers(path.join(folder, 'backups')).filter((f) => /rueckweg/.test(f));
    ok(copiesLeft.length === 0 && plainDatabases(path.join(folder, 'backups')).length === 0, 'way back, disk full: no copy, no .tmp, no plain file');
    const db1 = new DatabaseSync(path.join(folder, DB_NAME));
    const hasEnglish = db1.prepare("SELECT value FROM settings WHERE key = 'backup_encryption'").get();
    db1.close();
    ok(hasEnglish, 'way back, disk full: the settings are unchanged (the English setting is still there)');
    const control = run(NO_FAULT);
    const copies = filesIn(path.join(folder, 'backups')).filter((f) => f.startsWith(OLD_ASIDE) && f.endsWith('.db'));
    const encrypted = copies.length === 1 && isEncrypted(path.join(folder, 'backups', copies[0]));
    ok(control.status === 0 && encrypted, `way back, control without the fault: runs, the copy is encrypted (exit ${control.status})`);
    fs.rmSync(folder, { recursive: true, force: true });
  }
} finally { fs.rmSync(root, { recursive: true, force: true }); }
