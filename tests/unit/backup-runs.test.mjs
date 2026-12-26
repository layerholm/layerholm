// Backup runs and the saved state before an update

import test from 'node:test';
import assert from 'node:assert/strict';
import { backupRun, dayPacketBuild, nightRun, NIGHTLY_SKIPPED } from '../../layerholm/lib/backup/backups.js';
import fs from 'node:fs';
import path from 'node:path';
import {
  beforeSaveImBackground, BEFORE_KEEP, PRE_RE, beforeUpdateSave, beforeUpdateTryEncrypted, LAST_VERSION, beforeSave,
} from '../../layerholm/lib/core/package-info.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from '../helpers.mjs';
import { programCopy } from '../update-fake.mjs';
import { fileURLToPath } from 'node:url';
import { MAGIC } from '../../layerholm/lib/auth/encryption.js';

// ---------- backup run ----------
// backupRun (lib/backup/backups.js): "Back up now" during a running backup starts a fresh one afterwards -
// before, it got the older state of the running one (start backup without the settings the test had just made;
// the restore-contents test was therefore occasionally red under load).

/** Controllable backup: every run waits until it is released. @returns {{ buildFn: (f: boolean) => Promise<string>, runList: { force: boolean, finished: () => void }[] }} */
function stub() {
  const runs = [];
  return {
    runList: runs,
    buildFn: (force) => new Promise((ok) => { const nr = runs.length + 1; runs.push({ force, finished: () => ok(`backup-${nr}`) }); }),
  };
}
/** Let microtasks run. @returns {Promise<void>} */
const ticks = () => new Promise((ok) => setImmediate(ok));

test('normal call during a run waits for the same one', async () => {
  const a = stub(), run = backupRun(a.buildFn);
  const p1 = run(), p2 = run();
  a.runList[0].finished();
  assert.equal(await p1, 'backup-1');
  assert.equal(await p2, 'backup-1');
  assert.equal(a.runList.length, 1);
});

test('"Back up now" during a run: afterwards a fresh backup (with the new state)', async () => {
  const a = stub(), run = backupRun(a.buildFn);
  const start = run();
  const now1 = run(true), now2 = run(true);
  a.runList[0].finished();
  assert.equal(await start, 'backup-1');
  await ticks();
  assert.equal(a.runList.length, 2, 'second run started');
  assert.equal(a.runList[1].force, true);
  a.runList[1].finished();
  assert.equal(await now1, 'backup-2', 'not the older state');
  assert.equal(await now2, 'backup-2', 'several clicks share the follow-up backup');
});

test('skipped (already backed up today) and error of the running run', async () => {
  assert.equal(await backupRun(() => null)(), null);
  const errorRun = backupRun((force) => (force ? Promise.resolve('fresh') : Promise.reject(new Error('Disk full'))));
  const first = errorRun();
  const after = errorRun(true);
  await assert.rejects(first, /Disk full/);
  assert.equal(await after, 'fresh', 'after an error the requested backup runs anyway');
});

// ---------- before background ----------
// Unit test: "Stand vorher" (previous state) in the backup thread (lib/core/package-info.js beforeSaveImBackground, audit run 9, BT9-08). Before, it ran
// VACUUM INTO on the main thread and stopped the server during restore (17 MB ≈ 0.3 s). Checked: the copy is made by vacuumInto
// (not the server's connection), the server thread does not wait synchronously, cleanup works as with beforeSave.

const folder = tempDir('lh-before-bg-');
/** Clean up the temp folder. @returns {void} */
const cleanup = () => fs.rmSync(folder, { recursive: true, force: true });
test.after(cleanup);
/** Today (fixed). @returns {string} */
const today = () => '2026-12-03';

test('BT9-08: Kopie über vacuumInto, asynchron, ältere aufgeräumt, geschützter Stand bleibt', async () => {
  const protectedNames = 'before-2026-01-01-000000.db';
  fs.writeFileSync(path.join(folder, protectedNames), 'alt');
  for (let i = 1; i <= BEFORE_KEEP + 1; i++) fs.writeFileSync(path.join(folder, `before-2026-11-0${i}-120000.db`), 'alt');
  const callLog = [];
  /** Stub for the backup thread. @param {string} file @returns {Promise<string>} */
  const vacuumInto = async (file) => { callLog.push(file); await new Promise((r) => setTimeout(r, 20)); fs.writeFileSync(file, 'copy'); return file; };
  let done = false;
  const running = beforeSaveImBackground(vacuumInto, folder, today, protectedNames).then((p) => { done = true; return p; });
  assert.equal(done, false, 'kehrt sofort zurück, die Kopie läuft im Hintergrund');
  const pre = await running;
  assert.equal(callLog.length, 1);
  assert.ok(PRE_RE.test(path.basename(pre)) && fs.readFileSync(pre, 'utf8') === 'copy');
  const left = fs.readdirSync(folder).filter((f) => PRE_RE.test(f));
  assert.ok(left.includes(protectedNames), 'geschützter Stand bleibt');
  assert.equal(left.length, BEFORE_KEEP + 1, `neue + ${BEFORE_KEEP - 1} ältere + geschützter (${left.join(', ')})`);
});

// ---------- before update save ----------
// Unit test: first start of a new version saves the state first (lib/core/package-info.js beforeUpdateSave, audit run 9, BT9-09).
// Same version, development and a new, empty database save nothing.

const folderBeforeUpdateSave = tempDir('lh-before-update-');
const backups = path.join(folderBeforeUpdateSave, 'backups');
/** Clean up the temp folder. @returns {void} */
const cleanupBeforeUpdateSave = () => fs.rmSync(folderBeforeUpdateSave, { recursive: true, force: true });
test.after(cleanupBeforeUpdateSave);
/** Today (fixed). @returns {string} */
const todayBeforeUpdateSave = () => '2026-12-02';
/** Number of "Stand vorher" (previous state) files. @returns {number} */
const before = () => (fs.existsSync(backups) ? fs.readdirSync(backups).filter((f) => /^before-.*\.db$/.test(f)).length : 0); // only the first test counts here

test('BT9-09: neue Fassung → Stand vorher, gleiche Fassung → nichts', () => {
  const db = new DatabaseSync(path.join(folderBeforeUpdateSave, 'a.db'));
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  db.prepare('INSERT INTO settings VALUES (?, ?)').run(LAST_VERSION, JSON.stringify('2026-12-01 (aaaaaaa)'));
  assert.ok(beforeUpdateSave(db, backups, todayBeforeUpdateSave, '2026-12-02 (bbbbbbb)'));
  assert.equal(before(), 1);
  db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(JSON.stringify('2026-12-02 (bbbbbbb)'), LAST_VERSION);
  assert.equal(beforeUpdateSave(db, backups, todayBeforeUpdateSave, '2026-12-02 (bbbbbbb)'), null);
  assert.equal(before(), 1);
  db.close();
});

test('bisher ohne Merker (ältere Fassung) sichert; Entwicklung und neue Datenbank nicht', () => {
  const old = new DatabaseSync(path.join(folderBeforeUpdateSave, 'b.db'));
  old.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  assert.ok(beforeUpdateSave(old, path.join(folderBeforeUpdateSave, 'other'), todayBeforeUpdateSave, '2026-12-02 (bbbbbbb)'));
  assert.equal(beforeUpdateSave(old, path.join(folderBeforeUpdateSave, 'other'), todayBeforeUpdateSave, 'Entwicklung'), null);
  old.close();
  const fresh = new DatabaseSync(path.join(folderBeforeUpdateSave, 'c.db'));
  assert.equal(beforeUpdateSave(fresh, path.join(folderBeforeUpdateSave, 'other'), todayBeforeUpdateSave, '2026-12-02 (bbbbbbb)'), null);
  fresh.close();
});

test('BT9d-01: Update-Stand bleibt bei Absturzschleife und weiteren „Stand vorher“, erscheint unter Stand vorher', async () => {
  const { beforeSave: beforeSave, PRE_RE } = await import('../../layerholm/lib/core/package-info.js');
  const dir = path.join(folderBeforeUpdateSave, 'loop');
  const db = new DatabaseSync(path.join(folderBeforeUpdateSave, 'd.db'));
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  db.prepare('INSERT INTO settings VALUES (?, ?)').run(LAST_VERSION, JSON.stringify('2026-12-01 (aaaaaaa)'));
  const erst = beforeUpdateSave(db, dir, todayBeforeUpdateSave, '2026-12-02 (bbbbbbb)');
  assert.equal(path.basename(erst), 'before-update-2026-12-01-aaaaaaa.db');
  assert.ok(PRE_RE.test(path.basename(erst)), 'steht in der Liste „Stand vorher“ und lässt sich zurückspielen');
  // new version crashes before LAST_VERSION is set: five restarts do not save again
  for (let i = 0; i < 5; i++) assert.equal(beforeUpdateSave(db, dir, todayBeforeUpdateSave, '2026-12-02 (bbbbbbb)'), null);
  // many other "Stand vorher" (previous state) do not push it out
  for (let i = 0; i < 5; i++) beforeSave(db, dir, todayBeforeUpdateSave);
  assert.ok(fs.existsSync(erst), 'Update-Stand ist nach fünf weiteren Ständen noch da');
  db.close();
});

test('BT9e-06: scheitert die Sicherung, meldet beforeUpdateTryEncrypted false – der Start setzt dann LAST_VERSION nicht', async () => {
  const db = new DatabaseSync(path.join(folderBeforeUpdateSave, 'fail.db'));
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const locked = path.join(folderBeforeUpdateSave, 'nofolder');
  fs.writeFileSync(locked, 'x'); // file instead of folder: mkdir fails as with a full or locked disk
  assert.equal(await beforeUpdateTryEncrypted(db, locked, todayBeforeUpdateSave, '2026-12-03 (ccccccc)'), false);
  assert.equal(await beforeUpdateTryEncrypted(db, path.join(folderBeforeUpdateSave, 'free'), todayBeforeUpdateSave, '2026-12-03 (ccccccc)'), true);
  assert.equal(await beforeUpdateTryEncrypted(db, locked, todayBeforeUpdateSave, 'Entwicklung'), true, 'nichts zu sichern zählt als gesichert');
  db.close();
});

/** Version of the program copy the server is started from */
const RUNNING = '2026-12-02 (bbbbbbb)';
const app = programCopy(RUNNING);

/** Start the program once on this data folder and stop it again. @param {string} data @returns {Promise<string>} log */
async function startOnce(data) {
  const server = await startServer({ dir: app, data, keepData: true });
  const log = server.log();
  await server.stop();
  assert.ok(server.isReady, log.slice(-400));
  return log;
}

/** Run a piece of work on the database of a stopped server. @param {string} data @param {(db: DatabaseSync) => any} work @returns {any} */
function onDatabase(data, work) {
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  try { return work(db); } finally { db.close(); }
}

/** Set or read the remembered version. @param {string} data @param {string} [value] @returns {string} */
function remembered(data, value) {
  return onDatabase(data, (db) => {
    if (value) db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(LAST_VERSION, JSON.stringify(value));
    return JSON.parse(String(db.prepare('SELECT value FROM settings WHERE key = ?').get(LAST_VERSION)?.value ?? '""'));
  });
}

/** Saved states in the backup folder. @param {string} data @returns {string[]} */
const saved = (data) => (fs.existsSync(path.join(data, 'backups')) ? fs.readdirSync(path.join(data, 'backups')) : []).filter((f) => /^before-.*\.db$/.test(f));

test('the start remembers the new version only after the state before the update was saved', async () => {
  const data = tempDir('lh-before-start-');
  await startOnce(data);
  const taken = path.join(data, 'backups', 'before-update-2026-12-01-aaaaaaa.db');
  fs.mkdirSync(path.join(taken, 'full'), { recursive: true }); // the file name is taken by a folder: saving fails like on a full disk
  remembered(data, '2026-12-01 (aaaaaaa)');
  await startOnce(data);
  assert.equal(remembered(data), '2026-12-01 (aaaaaaa)', 'saving failed: the next start tries again');
  fs.rmSync(taken, { recursive: true });
  await startOnce(data);
  assert.equal(remembered(data), RUNNING);
  assert.equal(saved(data).filter((f) => f.startsWith('before-update-2026-12-01')).length, 1, saved(data).join());
});

/** A database of the time when varieties differing only in upper case could exist. @param {string} data @returns {void} */
function duplicateVarieties(data) {
  onDatabase(data, (db) => db.exec(`PRAGMA foreign_keys = OFF; DROP TABLE sorts;
    CREATE TABLE sorts (id INTEGER PRIMARY KEY AUTOINCREMENT, manufacturer TEXT NOT NULL, material TEXT NOT NULL, color TEXT NOT NULL DEFAULT '',
      min_stock INTEGER, nozzle_temp TEXT, bed_temp TEXT, plate TEXT, flow_ratio TEXT, k_value TEXT, studio_profile TEXT, notes TEXT, td REAL, extra TEXT,
      UNIQUE (manufacturer, material, color));
    INSERT INTO sorts (manufacturer, material, color) VALUES ('Bambu', 'PLA', 'Rot'), ('bambu', 'pla', 'rot');`));
}

/** Number of varieties. @param {string} data @returns {number} */
const varieties = (data) => onDatabase(data, (db) => Number(db.prepare('SELECT COUNT(*) AS n FROM sorts').get()?.n));

test('the start saves the state before it merges duplicate varieties', async () => {
  const data = tempDir('lh-before-merge-');
  await startOnce(data);
  duplicateVarieties(data);
  await startOnce(data);
  assert.equal(varieties(data), 1);
  const states = saved(data).filter((f) => !f.startsWith('before-update-'));
  assert.ok(states.length, saved(data).join());
  const kept = new DatabaseSync(path.join(data, 'backups', states[0]), { readOnly: true });
  assert.equal(kept.prepare('SELECT COUNT(*) AS n FROM sorts').get()?.n, 2, 'the saved state still has both');
  kept.close();
});

test('without a usable backup key the start neither writes a readable state nor merges', async () => {
  const data = tempDir('lh-before-key-');
  await startOnce(data);
  duplicateVarieties(data);
  // the setting as a version with the old field names needs it too: the echo fields come from the app's own table
  const echo = JSON.parse(fs.readFileSync(new URL('../../layerholm/lib/auth/legacy/backup-encryption.json', import.meta.url), 'utf8')).echo;
  const setting = { enabled: true, key: 'broken', since: '2026-12-01' };
  const stored = JSON.stringify({ ...setting, ...Object.fromEntries(Object.entries(setting).map(([k, v]) => [echo[k], v])) });
  onDatabase(data, (db) => db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('backup_encryption', stored));
  const before = saved(data);
  const log = await startOnce(data);
  assert.match(log, /die Sorten werden diesmal nicht zusammengeführt/);
  assert.equal(varieties(data), 2);
  assert.deepEqual(saved(data), before);
});

// ---------- state before ----------
// "Stand vorher" (previous state) (lib/core/package-info.js beforeSave, concept 01.12., BT8-08): restoring a package and a .db create the
// state through the same function – unique names, only the newest three stay, the new one is never deleted.

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'lib');

test('fünfmal sichern → nur die neuesten drei bleiben, Namen eindeutig, die neue immer dabei', () => {
  const dir = tempDir('before-');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE t (x INTEGER)');
  try {
    assert.equal(BEFORE_KEEP, 3);
    for (let i = 0; i < 5; i++) {
      db.exec(`INSERT INTO t VALUES (${i})`);
      const p = beforeSave(db, dir, () => '2026-12-01');
      // same second possible: the file time determines the order – stagger firmly
      fs.utimesSync(p, 1_800_000_000 + i, 1_800_000_000 + i);
      assert.match(path.basename(p), PRE_RE);
      // the new file really is the current state (not an older one with the same name)
      const copy = new DatabaseSync(p, { readOnly: true });
      assert.equal(Number(copy.prepare('SELECT COUNT(*) n FROM t').get()?.n), i + 1, `Sicherung ${i + 1} enthält den Stand`);
      copy.close();
      const da = fs.readdirSync(dir).filter((f) => PRE_RE.test(f));
      assert.equal(da.length, Math.min(i + 1, 3), `nach ${i + 1} Sicherungen`);
      assert.ok(da.includes(path.basename(p)), 'die neue bleibt');
    }
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// source guard: forbidden pattern. A second place that builds a "before-" name would bypass the keep-three rule and the encryption of this state
test('Paket-Import und Datensicherung nutzen dieselbe Funktion (kein eigener VACUUM INTO für „before-“)', () => {
  const pkg = fs.readFileSync(path.join(LIB, 'core', 'package-info.js'), 'utf8');
  const backups = fs.readFileSync(path.join(LIB, 'backup', 'backups.js'), 'utf8');
  // since BT9-08 via the backup thread (beforeSaveImBackground); both build the path via beforePath
  // a1b-5: both via beforeStateCreate (thread copy, encrypted right away for encrypted packages)
  assert.match(pkg, /beforeSaveImBackground\(vacuumInto, backupDir, today/);
  assert.match(pkg, /beforeStateCreate\(vacuumInto, db, BACKUP_DIR, today/);
  assert.match(backups, /beforeStateCreate\(vacuumInto, db, BACKUP_DIR, today/);
  assert.equal((pkg.match(/`\${BEFORE_PREFIX}/g) || []).length, 1, 'nur eine Stelle baut den Namen');
  assert.doesNotMatch(backups, /`\${BEFORE_PREFIX}|`before-/);
});

// ---------- day packet state ----------
// E3 (release test): "Back up now" after switching encryption off or on must never replace a package of today that has the other
// encryption state. A package of today with another state is put aside as layerholm-YYYY-MM-DD-HHMM.tar (the earlier-package scheme),
// the earliest one per state stays. Counter-check: with the old logic the encrypted package of today is gone after the second run (the test turns red).

const DAY = 'layerholm-2026-12-03';

/**
 * Run "back up now" several times in a fresh folder; each package gets its modification time set, which names it when it is put aside.
 * @param {[boolean, string, string][]} runs per run: encrypted, content marker, time hh:mm of the package that is written
 * @returns {Promise<{ today: string, aside: string[] }>} marker of the package of today and the markers of the earlier packages (sorted)
 */
async function backUp(runs) {
  const dir = tempDir('lh-state-'), file = path.join(dir, `${DAY}.tar`);
  /** Marker of a package. @param {string} name @returns {string} */
  const marker = (name) => fs.readFileSync(path.join(dir, name)).toString('latin1').replace(/^.*\n/, '');
  for (const [encrypted, text, time] of runs) {
    const head = encrypted ? MAGIC : Buffer.from('plain\n');
    /** Write the package. @param {string} f @returns {Promise<string>} */
    const buildNightly = async (f) => { fs.writeFileSync(f, Buffer.concat([head, Buffer.from(text)])); return f; };
    await dayPacketBuild({ buildNightly, pruneLocal: () => [] }, file);
    fs.utimesSync(file, new Date(`2026-12-03T${time}:00`), new Date(`2026-12-03T${time}:00`));
  }
  const aside = fs.readdirSync(dir).filter((n) => n !== `${DAY}.tar`).map(marker).sort();
  const today = marker(`${DAY}.tar`);
  fs.rmSync(dir, { recursive: true, force: true });
  return { today, aside };
}

test('E3: encryption off after an encrypted package of today with a plain earlier one: the encrypted one stays', async () => {
  const out = await backUp([[false, 'plain-a', '07:07'], [true, 'enc-b', '08:08'], [false, 'plain-c', '09:09']]);
  assert.deepEqual(out.aside, ['enc-b', 'plain-a']);
  assert.equal(out.today, 'plain-c');
});

test('opposite direction: encryption on again: nothing lost, one earlier package per state', async () => {
  const out = await backUp([[false, 'plain-a', '07:07'], [true, 'enc-b', '08:08'], [true, 'enc-c', '09:09'], [true, 'enc-d', '10:10']]);
  assert.deepEqual(out.aside, ['enc-b', 'plain-a']);
  assert.equal(out.today, 'enc-d');
});

test('same minute for both states: no earlier package is overwritten', async () => {
  const out = await backUp([[false, 'plain-a', '07:07'], [true, 'enc-b', '07:07'], [false, 'plain-c', '09:09']]);
  assert.deepEqual(out.aside, ['enc-b', 'plain-a']);
});

// ---------- day packet cleanup ----------
// Audit round 9 (pass 5, BT9e-04): if the cleanup after a finished night backup (pruneLocal) failed, the whole
// backup counted as failed - message "Backup failed", no NAS copy, although the package was there. Now the package counts.

/**
 * Stand-in for buildNightly: writes the package.
 * @param {string} f Path
 * @returns {Promise<string>}
 */
async function packageWrite(f) {
  fs.writeFileSync(f, 'package');
  return f;
}
/**
 * Stand-in for pruneLocal: fails like with a locked old backup.
 * @returns {string[]}
 */
function cleanupFails() {
  throw new Error('EBUSY: old backup locked');
}
/**
 * Swallow console output in the test.
 * @returns {void}
 */
function quiet() {}

test('BT9e-04: cleanup fails → the new package counts anyway', async () => {
  const folder = tempDir('lh-day-packet-');
  const file = path.join(folder, 'layerholm-2026-12-03.tar');
  const backup = { buildNightly: packageWrite, pruneLocal: cleanupFails };
  const orig = console.error;
  console.error = quiet;
  try {
    assert.equal(await dayPacketBuild(backup, file), file);
    assert.ok(fs.existsSync(file));
  } finally { console.error = orig; fs.rmSync(folder, { recursive: true, force: true }); }
});

// ---------- night backup message ----------
// Night backup from the timer (nightRun in lib/backup/backups.js): if the package fails or is skipped because storage is almost
// full, a message goes out via the normal message path – like with the NAS copy and the complete backup.

/**
 * Run with stand-ins and collect messages and NAS copies.
 * @param {() => Promise<string|null>} runBackup
 * @param {boolean} [alreadyThere] today's package already exists
 * @returns {Promise<{ messageLog: string[], copies: string[] }>}
 */
async function run(runBackup, alreadyThere = false) {
  const messages = [], copies = [];
  const offsite = { run: async (/** @type {string} */ f) => { copies.push(f); } };
  await nightRun({ runBackup, offsite, todaysBackupExists: () => alreadyThere, report: (g) => messages.push(g) });
  return { messageLog: messages, copies };
}

test('failed night backup is reported', async () => {
  const orig = console.error; console.error = () => {};
  try {
    const r = await run(async () => { throw new Error('EACCES: backups not writable'); });
    assert.equal(r.messageLog.length, 1);
    assert.match(r.messageLog[0], /EACCES/);
    assert.equal(r.copies.length, 0);
  } finally { console.error = orig; }
});

test('skipped because storage is almost full → message', async () => {
  const r = await run(async () => null, false);
  assert.deepEqual(r.messageLog, [NIGHTLY_SKIPPED]);
});

test('already backed up today → no message, no copy', async () => {
  const r = await run(async () => null, true);
  assert.deepEqual(r.messageLog, []);
  assert.deepEqual(r.copies, []);
});

test('worked → NAS copy, no message', async () => {
  const r = await run(async () => '/data/backups/layerholm-2026-11-27.tar');
  assert.deepEqual(r.messageLog, []);
  assert.deepEqual(r.copies, ['/data/backups/layerholm-2026-11-27.tar']);
});
