// Unit tests audit round 10, pass 2 (backup): state before the update (renew, encrypt), plaintext package with active encryption,
// file permissions of the gateway capsules in the package, NAS default. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { beforeUpdateSave, beforeUpdateFinish, beforeUpdateTryEncrypted, createPackageImport, gatewayFilesPutBack,
  GATEWAY_FILES, GATEWAY_FILE_MODE, LAST_VERSION, tarHeader, tarPad } from '../../layerholm/lib/core/package-info.js';
import { keyCreate, isEncrypted, encryptPower } from '../../layerholm/lib/auth/encryption.js';
import { createOffsite } from '../../layerholm/lib/backup/offsite.js';
import { OLD_ENC } from '../legacy/german-data.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

const folder = tempDir('lh-backup-d2-');
test.after(() => fs.rmSync(folder, { recursive: true, force: true }));
/** Today (fixed). @returns {string} */
const today = () => '2026-12-08';
const S = await keyCreate('Ein sicheres Passwort 1');
/** Database with settings and customers. @param {string} name @param {string} version @param {string[]} customers @returns {DatabaseSync} */
function newDb(name, version, customers = []) {
  const db = new DatabaseSync(path.join(folder, name));
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE customers (name TEXT); CREATE TABLE spools (id INTEGER); PRAGMA user_version = 23');
  db.prepare('INSERT INTO settings VALUES (?, ?)').run(LAST_VERSION, JSON.stringify(version));
  for (const k of customers) db.prepare('INSERT INTO customers VALUES (?)').run(k);
  return db;
}
/** Customer names in a backup file. @param {string} file @returns {string} */
function customersIn(file) {
  const d = new DatabaseSync(file, { readOnly: true });
  try { return d.prepare('SELECT name FROM customers ORDER BY name').all().map((r) => r.name).join('|'); } finally { d.close(); }
}

test('f2d2-2/a2bd2-3: update, way back, update – the state is renewed, the old one is not kept', () => {
  const dir = path.join(folder, 'cycle');
  const db = newDb('z.db', 'V1', ['old']);
  const first = beforeUpdateSave(db, dir, today, 'V2');
  assert.equal(path.basename(first), 'before-update-V1.db');
  assert.equal(customersIn(first), 'old');
  beforeUpdateFinish(dir); // start of V2 ran through
  db.prepare('INSERT INTO customers VALUES (?)').run('after-update-1');
  // way back: V1 starts on the database of V2 (last_version = V2), later V2 again – transition V1 → V2 a second time
  db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(JSON.stringify('V1'), LAST_VERSION);
  db.prepare('INSERT INTO customers VALUES (?)').run('after-rollback-2');
  const second = beforeUpdateSave(db, dir, today, 'V2');
  assert.ok(second, 'second transition V1 → V2 backs up again');
  assert.equal(customersIn(second), 'after-rollback-2|after-update-1|old', 'the state contains the data between the updates');
  db.close();
});

test('Crash loop: the state from the start of the transition stays until the start has run through', () => {
  const dir = path.join(folder, 'loop');
  const db = newDb('s.db', 'V1', ['before']);
  const first = beforeUpdateSave(db, dir, today, 'V2');
  db.prepare('INSERT INTO customers VALUES (?)').run('half-migrated');
  for (let i = 0; i < 3; i++) assert.equal(beforeUpdateSave(db, dir, today, 'V2'), null);
  assert.equal(customersIn(first), 'before');
  assert.ok(fs.readdirSync(dir).some((f) => f.endsWith('.pending')), 'counter-check: the marker is there before the run ends');
  beforeUpdateFinish(dir);
  assert.ok(!fs.readdirSync(dir).some((f) => f.endsWith('.pending')), 'marker gone after the run');
  assert.ok(beforeUpdateSave(db, dir, today, 'V2'), 'without a marker a new backup is made');
  db.close();
});

test('a2bd2-2: the state before the update is encrypted when encryption is active, otherwise it stays readable', async () => {
  const dir = path.join(folder, 'encrypted');
  const withValue = newDb('m.db', 'V1', ['Customer Secret']);
  withValue.prepare('INSERT INTO settings VALUES (?, ?)').run('backup_encryption', JSON.stringify({ [OLD_ENC.on]: true, [OLD_ENC.key]: S }));
  assert.equal(await beforeUpdateTryEncrypted(withValue, dir, today, 'V2'), true);
  const file = path.join(dir, 'before-update-V1.db');
  assert.ok(isEncrypted(file), 'encrypted');
  assert.ok(!fs.readFileSync(file).includes(Buffer.from('Customer Secret')) && !fs.readFileSync(file).includes(Buffer.from('SQLite format 3')), 'no plaintext');
  assert.ok(!fs.existsSync(`${file}.enc.tmp`));
  withValue.close();
  const without = newDb('o.db', 'V1', ['Customer Open']);
  const dir2 = path.join(folder, 'plain');
  assert.equal(await beforeUpdateTryEncrypted(without, dir2, today, 'V2'), true);
  assert.ok(!isEncrypted(path.join(dir2, 'before-update-V1.db')), 'without encryption the state stays readable');
  without.close();
});

/** Error with status code like the HttpError of the app. */
class StatusError extends Error {
  /** @param {number} status @param {string} text */
  constructor(status, text) {
    super(text);
    this.status = status;
  }
}
/**
 * Package importer with a stand-in for the restore.
 * @param {DatabaseSync} db
 * @param {unknown} key
 * @param {string} dataDir
 * @returns {ReturnType<typeof createPackageImport>}
 */
function importer(db, key, dataDir) {
  return createPackageImport({ db, DATA_DIR: dataDir, HttpError: /** @type {any} */ (StatusError), today: today, key: () => /** @type {any} */ (key),
    trash: /** @type {any} */ ({ restoreBackup: () => ({ ok: true, tables: 3 }) }) });
}

test('a2bd2-1: plaintext package with active encryption only with explicit confirmation', async () => {
  const dataDir = path.join(folder, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const db = newDb('live.db', 'V1', ['real']);
  const foreign = path.join(folder, 'foreign.db');
  const f = newDb('foreign.db', 'V1', ['ATTACKER']); f.close();
  const withValue = importer(db, S, dataDir);
  await assert.rejects(() => withValue.importFile(foreign), (e) => e.status === 409 && /NICHT verschlüsselt/.test(e.message));
  await assert.rejects(() => withValue.importFile(foreign, { plaintextConfirmed: false }), (e) => e.status === 409);
  const r = await withValue.importFile(foreign, { plaintextConfirmed: true });
  assert.equal(r.tables, 3, 'imported with confirmation');
  // negative check: without active encryption the previous behavior does not change
  const without = importer(db, null, dataDir);
  assert.equal((await without.importFile(foreign)).tables, 3);
  db.close();
});

/**
 * Run a function with a fixed umask and restore the old one – permission tests must never depend on the environment of the machine (R6).
 * @template T
 * @param {number} mask umask, e.g. 0o022
 * @param {() => T} fn to run
 * @returns {T}
 */
function withUmask(mask, fn) {
  const old = process.umask(mask);
  try { return fn(); } finally { process.umask(old); }
}
/**
 * Create gateway files in a fresh staging folder (under the umask currently in effect) and put them back.
 * @param {string} name Folder name
 * @param {(file: string, fileMode: number) => void} [chmod] Replacement for the permission setter (default: the real one)
 * @returns {string} Data folder with the files put back
 */
function putBack(name, chmod) {
  const stage = path.join(folder, name, 'stage'), dataDir = path.join(folder, name, 'data');
  fs.mkdirSync(path.join(stage, '_files'), { recursive: true }); fs.mkdirSync(dataDir, { recursive: true });
  for (const n of GATEWAY_FILES) fs.writeFileSync(path.join(stage, '_files', n), 'x');
  gatewayFilesPutBack(stage, dataDir, (from, to) => fs.renameSync(from, to), chmod);
  return dataDir;
}
/** Permissions of a file (last three digits). @param {string} file @returns {number} */
const mode = (file) => fs.statSync(file).mode & 0o777;

test('File permissions of the gateway files put back: only the service user (0600)', () => {
  const stage = path.join(folder, 'stage'), dataDir = path.join(folder, 'gateway-data');
  fs.mkdirSync(path.join(stage, '_files'), { recursive: true }); fs.mkdirSync(dataDir, { recursive: true });
  for (const n of GATEWAY_FILES) fs.writeFileSync(path.join(stage, '_files', n), 'x');
  /** @type {[string, number][]} */ const set = [];
  // the recorder really sets the permissions too – otherwise the umask of the machine alone determines the file mode
  /** Record permissions and really set them. @param {string} file @param {number} m @returns {void} */
  const record = (file, m) => { set.push([path.basename(file), m]); try { fs.chmodSync(file, m); } catch { /* Windows */ } };
  gatewayFilesPutBack(stage, dataDir, (from, to) => fs.renameSync(from, to), record);
  assert.deepEqual(set, GATEWAY_FILES.map((n) => [n, 0o600]));
  assert.equal(GATEWAY_FILE_MODE, 0o600);
  if (process.platform !== 'win32') for (const n of GATEWAY_FILES) assert.equal(mode(path.join(dataDir, n)), 0o600);
  // do not overwrite anything if one of the two is already there
  fs.mkdirSync(path.join(stage, '_files'), { recursive: true });
  for (const n of GATEWAY_FILES) fs.writeFileSync(path.join(stage, '_files', n), 'new');
  const again = [];
  gatewayFilesPutBack(stage, dataDir, () => again.push(1), () => again.push(2));
  assert.deepEqual(again, []);
});

const WITHOUT_UMASK = process.platform === 'win32' && 'umask and file modes do not exist on Windows';
test('File permissions of the gateway files hold for every umask (000, 022, 077) – with negative check', { skip: WITHOUT_UMASK }, () => {
  for (const mask of [0o000, 0o022, 0o077]) {
    const dataDir = withUmask(mask, () => putBack(`umask-${mask.toString(8)}`));
    for (const n of GATEWAY_FILES) assert.equal(mode(path.join(dataDir, n)), 0o600, `umask ${mask.toString(8)}: ${n} must be 0600`);
  }
  // negative check: without a real chmod the umask determines the mode – the test above would therefore detect a missing chmod call
  const withoutChmod = withUmask(0o022, () => putBack('umask-without-chmod', () => {}));
  for (const n of GATEWAY_FILES) assert.equal(mode(path.join(withoutChmod, n)), 0o644, 'without chmod the file is created with 0644 at umask 022');
});

test('NAS copies: without a setting 30 copies are kept (not fewer)', () => {
  const off = createOffsite({ db: /** @type {any} */ ({}), DATA_DIR: folder, getSettings: () => ({}), notify: async () => ({}), HttpError: Error, today: today });
  assert.equal(off.publicConfig().keep, 30);
  const own = createOffsite({ db: /** @type {any} */ ({}), DATA_DIR: folder, getSettings: () => ({ offsite: { keep: 7 } }), notify: async () => ({}),
    HttpError: Error, today: today });
  assert.equal(own.publicConfig().keep, 7);
});

/** tar package with the database and the gateway files; encrypted with a key. @param {string} name @param {boolean} encrypted @returns {Promise<string>} */
async function gatewayPackage(name, encrypted) {
  const dbFile = path.join(folder, `${name}-src.db`);
  newDb(`${name}-src.db`, 'V1', ['x']).close();
  const parts = [['layerholm.db', fs.readFileSync(dbFile)], ['gateway-capsules.json', Buffer.from('{"k1":{"ext_id":1}}')], ['gateway-capsule.key', Buffer.from('ab'.repeat(32))]];
  const tar = Buffer.concat([...parts.flatMap(([n, b]) => [tarHeader(String(n), b.length, Date.now()), b, tarPad(b.length)]), Buffer.alloc(1024)]);
  const out = path.join(folder, `${name}.tar`);
  if (!encrypted) fs.writeFileSync(out, tar);
  else await pipeline(Readable.from([tar]), encryptPower(S), fs.createWriteStream(out));
  return out;
}
test('sec2-F4: gateway files only come from encrypted packages, a plaintext package is reported and not adopted', async () => {
  const live = newDb('f4-live.db', 'V1', ['real']);
  const plainDir = path.join(folder, 'f4-plain'), encDir = path.join(folder, 'f4-enc');
  fs.mkdirSync(plainDir, { recursive: true }); fs.mkdirSync(encDir, { recursive: true });
  const r = await importer(live, null, plainDir).importFile(await gatewayPackage('f4p', false));
  assert.equal(r.tables, 3, 'the package itself is imported');
  assert.equal(r.gatewayIgnored, true, 'hint in the result');
  for (const n of GATEWAY_FILES) assert.ok(!fs.existsSync(path.join(plainDir, n)), `${n} from plaintext package not adopted`);
  // negative check: the same package encrypted brings the files back
  const r2 = await importer(live, S, encDir).importFile(await gatewayPackage('f4e', true), { password: 'Ein sicheres Passwort 1' });
  assert.equal(r2.gatewayIgnored, undefined);
  for (const n of GATEWAY_FILES) assert.ok(fs.existsSync(path.join(encDir, n)), `${n} from encrypted package put back`);
  live.close();
});

test('a crash while encrypting the state before leaves no readable database behind', async () => {
  const dir = path.join(folder, 'crashed');
  fs.mkdirSync(dir, { recursive: true });
  /** A file in the backup folder. @param {string} name @param {string} text */
  const put = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  const plain = 'SQLite format 3\0 Customer Secret';
  for (const name of ['before-2026-12-30-101010.db', 'before-update-V1.db']) { put(name, plain); put(`${name}.enc.tmp`, 'half'); }
  put('before-2026-12-29-101010.db', plain); // finished without encryption: stays
  const db = newDb('crash.db', 'V1', ['Customer Secret']);
  db.prepare('INSERT INTO settings VALUES (?, ?)').run('backup_encryption', JSON.stringify({ [OLD_ENC.on]: true, [OLD_ENC.key]: S }));
  assert.equal(await beforeUpdateTryEncrypted(db, dir, today, 'V2'), true);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.includes('.enc.tmp') || f === 'before-2026-12-30-101010.db'), []);
  assert.ok(isEncrypted(path.join(dir, 'before-update-V1.db')), 'the state before the update was made again, encrypted');
  assert.ok(fs.existsSync(path.join(dir, 'before-2026-12-29-101010.db')), 'a finished state stays');
  db.close();
});

test('copies to the network drive run one after the other', async () => {
  const own = path.join(folder, 'nas-own'), target = path.join(folder, 'nas-target');
  fs.mkdirSync(own, { recursive: true }); fs.mkdirSync(target, { recursive: true });
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const off = createOffsite({ db: /** @type {any} */ (db), DATA_DIR: own, getSettings: () => ({ offsite: { enabled: true, target } }), notify: async () => ({}),
    HttpError: /** @type {any} */ (Error), today });
  // a large one and small ones that would be finished while it is still being written
  const files = [1, 2, 3].map((day) => path.join(own, `layerholm-2026-12-0${day}.tar`));
  files.forEach((file, i) => fs.writeFileSync(file, Buffer.alloc(i ? 1000 : 150_000_000, 1)));
  const done = await Promise.allSettled(files.map((file) => off.run(file, { manual: true })));
  assert.deepEqual(done.filter((d) => d.status === 'rejected').map((d) => /** @type {any} */ (d).reason.message), []);
  assert.deepEqual(fs.readdirSync(target).filter((f) => f.endsWith('.part')), []);
  db.close();
});
