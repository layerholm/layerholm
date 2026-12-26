// Home Assistant backup (audit round 9, BT9b-03): backup_pre writes a clean copy while the app keeps writing; the
// running database is excluded from the HA backup, and after a restore the start adopts the copy.
// Negative check: without lib/backup/ha-backup.js or without the adoption in lib/db/database-start.js the app started empty
// after the restore.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { haCopyWrite, HA_COPY } from '../../layerholm/lib/backup/ha-backup.js';
import { databaseOpen } from '../../layerholm/lib/db/database-start.js';
import { oldEncryption, HA_COPY_OLD_NAME } from '../legacy/german-data.mjs';
import { namesBoth, dataFoldersMigrate } from '../../layerholm/lib/core/data-names.js';
import { tempDir } from '../../tools/temp-run.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'layerholm', 'lib', 'backup', 'ha-backup.js');
const LINES = 500;

/** Create an empty data folder with a database in WAL mode that stays open (like the running app). @returns {{ dir: string, db: DatabaseSync }} */
function runningApp() {
  const dir = tempDir('ha-backup-');
  const db = new DatabaseSync(path.join(dir, 'layerholm.db'));
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
  const ins = db.prepare('INSERT INTO t (v) VALUES (?)');
  for (let i = 0; i < LINES; i++) ins.run(`Row ${i}`);
  return { dir, db };
}

test('Copy is intact and complete while the app is open', async () => {
  const { dir, db } = runningApp();
  try {
    const copy = new DatabaseSync(await haCopyWrite(dir), { readOnly: true });
    assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM t').get().n, LINES);
    copy.close();
    assert.ok(!fs.existsSync(path.join(dir, `${HA_COPY}.tmp`)), 'no temp file left over');
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('backup_pre writes both names (a previous add-on version starts from the old one, not empty); no warning at start', async () => {
  const { dir, db } = runningApp();
  try {
    const copy = await haCopyWrite(dir);
    const old = path.join(dir, HA_COPY_OLD_NAME);
    assert.ok(fs.existsSync(old), 'copy under the old name');
    assert.ok(fs.readFileSync(copy).equals(fs.readFileSync(old)), 'same content');
    assert.ok(!fs.existsSync(`${old}.tmp`), 'no temp file left over');
    // what the previous add-on version does after a restore: it only looks for the old name
    const prev = new DatabaseSync(old, { readOnly: true });
    assert.equal(prev.prepare('SELECT COUNT(*) AS n FROM t').get().n, LINES);
    prev.close();
    // both are there on purpose: no warning, no "both" entry, nothing is renamed
    /** @type {string[]} */ const lines = [];
    assert.deepEqual(dataFoldersMigrate(dir, { log: (l) => lines.push(l) }), {});
    assert.deepEqual(lines, []);
    assert.deepEqual(namesBoth(dir), []);
    assert.ok(fs.existsSync(old) && fs.existsSync(copy));
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('only the old copy is there (made by a previous add-on version): the start adopts it under the new name', () => {
  const { dir, db } = runningApp();
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const file = path.join(dir, 'layerholm.db');
    fs.copyFileSync(file, path.join(dir, HA_COPY_OLD_NAME));
    db.close();
    for (const ext of ['', '-wal', '-shm']) fs.rmSync(file + ext, { force: true });
    dataFoldersMigrate(dir, { log: () => {} });
    const { db: fresh, outHaCopy } = databaseOpen(file);
    try {
      assert.equal(outHaCopy, true);
      assert.equal(fresh.prepare('SELECT COUNT(*) AS n FROM t').get().n, LINES);
    } finally { fresh.close(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('encrypted: both copies are encrypted, the old one too', async () => {
  const { keyCreate: keyCreate, isEncrypted } = await import('../../layerholm/lib/auth/encryption.js');
  const { dir, db } = runningApp();
  try {
    db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    db.prepare('INSERT INTO settings VALUES (?, ?)').run('backup_encryption', JSON.stringify({ enabled: true, key: await keyCreate('Password for the test 3') }));
    await haCopyWrite(dir);
    assert.ok(isEncrypted(path.join(dir, HA_COPY)) && isEncrypted(path.join(dir, HA_COPY_OLD_NAME)));
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('after the restore (without layerholm.db) the start adopts the copy, a foreign journal is discarded', async () => {
  const { dir, db } = runningApp();
  await haCopyWrite(dir);
  db.close();
  const file = path.join(dir, 'layerholm.db');
  for (const ext of ['', '-wal', '-shm']) fs.rmSync(file + ext, { force: true });
  fs.writeFileSync(`${file}-wal`, 'no matching journal');
  const { db: fresh, aside: aside, outHaCopy } = databaseOpen(file);
  try {
    assert.equal(aside, null);
    assert.equal(outHaCopy, true, 'start reports the adoption (BT9c-02: the NAS copy is skipped today)');
    assert.equal(fresh.prepare('SELECT COUNT(*) AS n FROM t').get().n, LINES);
  } finally { fresh.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('as a script (backup_pre): success 0, without a database ≠ 0 (HA then aborts the backup)', () => {
  const { dir, db } = runningApp();
  const empty = tempDir('ha-backup-empty-');
  try {
    execFileSync(process.execPath, [SCRIPT], { timeout: 300000, env: { ...process.env, DATA_DIR: dir }, stdio: 'pipe' });
    assert.ok(fs.existsSync(path.join(dir, HA_COPY)));
    assert.throws(() => execFileSync(process.execPath, [SCRIPT], { timeout: 300000, env: { ...process.env, DATA_DIR: empty }, stdio: 'pipe' }));
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(empty, { recursive: true, force: true }); }
});

// source guard: contract with the Home Assistant Supervisor (backup_pre, exclusions); the config is data only the Supervisor runs
test('config.yaml: backup_pre calls the script, the running database is excluded', () => {
  const cfg = fs.readFileSync(path.join(ROOT, 'homeassistant', 'layerholm', 'config.yaml'), 'utf8');
  assert.match(cfg, /^backup_pre: node \/app\/lib\/backup\/ha-backup\.js$/m);
  const files = ['layerholm.db', 'layerholm.db-wal', 'layerholm.db-shm'];
  for (const f of files) assert.ok(cfg.includes(`  - "*_layerholm/${f}"`), f);
  assert.ok(!cfg.includes(`- "${HA_COPY}"`), 'copy itself not excluded');
});

/**
 * Matching like the supervisor (PurePath.match): pattern right-aligned, part by part, `*` only within one part.
 * @param {string} hostPath Host path
 * @param {string} pattern Pattern from backup_exclude
 * @returns {boolean}
 */
function haHits(hostPath, pattern) {
  const p = hostPath.split('/');
  const m = pattern.split('/');
  if (m.length > p.length) return false;
  /** @param {string} part Pattern part (letters, dot, dash, star only) @returns {RegExp} */
  const asRegex = (part) => new RegExp(`^${part.split('*').map((s) => s.replace(/[.\-]/g, '\\$&')).join('.*')}$`);
  return m.every((part, i) => asRegex(part).test(p[p.length - m.length + i]));
}

// source guard: the exclusion patterns are read from the add-on config and matched as the Supervisor matches them; it does not run here
test('config.yaml: exclusions only hit the app folders, not same-named folders in the library (BT9c-04)', () => {
  const cfg = fs.readFileSync(path.join(ROOT, 'homeassistant', 'layerholm', 'config.yaml'), 'utf8');
  const pattern = [...cfg.split('backup_exclude:')[1].matchAll(/^ {2}- "([^"]+)"$/gm)].map((x) => x[1]);
  /** Does the HA backup skip the path? @param {string} p @returns {boolean} */
  const out = (p) => pattern.some((m) => haHits(p, m));
  const base = '/data/addons/data/local_layerholm';
  for (const p of [`${base}/backups/night-2026-12-01.db`, '/data/addons/data/a1b2c3d4_layerholm/layerholm.db', `${base}/layerholm.db-wal`,
    `${base}/clamav/main.cvd`, `${base}/x.tmp`]) assert.ok(out(p), `skipped: ${p}`);
  for (const p of [`${base}/library/backups/holder.stl`, `${base}/archive/project/layerholm.db`, `${base}/${HA_COPY}`, `${base}/photos/clamav/a.jpg`])
    assert.ok(!out(p), `backed up: ${p}`);
});

test('Item M: with encryption the HA copy is encrypted; the start does not adopt it on its own but sets it aside', async () => {
  const { keyCreate: keyCreate } = await import('../../layerholm/lib/auth/encryption.js');
  const { decrypt, isEncrypted } = await import('../../layerholm/lib/auth/encryption.js');
  const { HA_COPY_WAITS: HA_COPY_WAITS } = await import('../../layerholm/lib/backup/ha-backup.js');
  const { dir, db } = runningApp();
  try {
    db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    const pw = 'Password for the test 1';
    db.prepare('INSERT INTO settings VALUES (?, ?)').run('backup_encryption', oldEncryption(await keyCreate(pw)));
    const copy = await haCopyWrite(dir);
    assert.ok(isEncrypted(copy), 'copy is encrypted');
    assert.ok(!fs.readFileSync(copy).includes('Row 1'), 'no plaintext');
    await decrypt(copy, path.join(dir, 'plain.db'), pw);
    const clear = new DatabaseSync(path.join(dir, 'plain.db'), { readOnly: true });
    assert.equal(clear.prepare('SELECT COUNT(*) AS n FROM t').get().n, LINES);
    clear.close(); db.close();
    const file = path.join(dir, 'layerholm.db');
    for (const ext of ['', '-wal', '-shm']) fs.rmSync(file + ext, { force: true });
    const r = databaseOpen(file);
    assert.equal(r.outHaCopy, false, 'encrypted copy is not adopted silently');
    r.db.close();
    const renamed = fs.existsSync(path.join(dir, HA_COPY_WAITS)) && !fs.existsSync(path.join(dir, HA_COPY));
    assert.ok(renamed, 'is available under a new name so that the next HA backup does not overwrite it');
  } finally { try { db.close(); } catch { /* already closed */ } fs.rmSync(dir, { recursive: true, force: true }); }
});

const POSIX = process.platform !== 'win32';

const ONLY_POSIX = { skip: !POSIX && 'file modes exist only on POSIX (Windows untested)' };

test('bt11-1: the copy is readable only by the owner (mode 600), also the encrypted one', ONLY_POSIX, async () => {
  const { keyCreate: keyCreate } = await import('../../layerholm/lib/auth/encryption.js');
  const { dir, db } = runningApp();
  try {
    assert.equal(fs.statSync(await haCopyWrite(dir)).mode & 0o777, 0o600, 'unencrypted');
    db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    const c = oldEncryption(await keyCreate('Password for the test 2'));
    db.prepare('INSERT INTO settings VALUES (?, ?)').run('backup_encryption', c);
    assert.equal(fs.statSync(await haCopyWrite(dir)).mode & 0o777, 0o600, 'encrypted');
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a11c-4: a link on the temp file is not followed, the target file stays untouched', async () => {
  const { keyCreate: keyCreate } = await import('../../layerholm/lib/auth/encryption.js');
  const { dir, db } = runningApp();
  const victim = path.join(os.tmpdir(), `ha-victim-${process.pid}.txt`);
  fs.writeFileSync(victim, 'untouched');
  try {
    db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    const c = oldEncryption(await keyCreate('Password for the test 3'));
    db.prepare('INSERT INTO settings VALUES (?, ?)').run('backup_encryption', c);
    try { fs.symlinkSync(victim, path.join(dir, `${HA_COPY}.tmp.enc`)); } catch (e) { return; /* links not allowed: nothing to check */ }
    await haCopyWrite(dir);
    assert.equal(fs.readFileSync(victim, 'utf8'), 'untouched', 'the file behind the link was not overwritten');
    assert.ok(!fs.lstatSync(path.join(dir, HA_COPY)).isSymbolicLink(), 'the copy is a regular file');
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(victim, { force: true }); }
});

test('a11c-4: as root backup_pre switches to the owner of the data folder; not as root or with a root folder everything stays', async () => {
  const { rightsHand: rightsHand } = await import('../../layerholm/lib/backup/ha-backup.js');
  const { dir, db } = runningApp();
  try {
    /** @type {string[]} */ const callLog = [];
    /** Record user switches. @param {number} u @returns {void} */
    const setuid = (u) => { callLog.push(`u${u}`); };
    /** Record group switches. @param {number} g @returns {void} */
    const setgid = (g) => { callLog.push(`g${g}`); };
    const root = { getuid: () => 0, setuid, setgid };
    const st = fs.statSync(dir);
    assert.equal(rightsHand(dir, { ...root, getuid: () => 1000 }), false, 'not root: nothing');
    const switched = rightsHand(dir, root);
    if (st.uid === 0) assert.equal(switched, false, 'folder belongs to root: nothing');
    else assert.deepEqual(callLog, [`g${st.gid}`, `u${st.uid}`], 'first group, then user');
    assert.equal(rightsHand(dir, {}), false, 'Windows: no user switches');
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
