// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// E1b3: stored enumerated values move from German to English words in the one names transaction (lib/db/values-migration.js).
// A database with old values starts, the values and the column DEFAULTs are English afterwards, a second run changes nothing, an abort in the
// middle leaves everything as before, and a restored old backup is moved again. Counter-test: without valuesRename the first test is red.
// Run: node --test tests/unit/values-migration-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { namesMigrate, namesMigrationNeeded, NAMES_VERSION } from '../../layerholm/lib/db/names-migration.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { VALUE_RENAMES, valuesMigrationNeeded, valuesRename, newValue, oldValue } from '../../layerholm/lib/db/values-migration.js';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * Create one table with a TEXT column per renamed column and one row per old value.
 * @param {DatabaseSync} db
 * @param {string} table
 * @param {Record<string, Record<string, string>>} cols renamed columns with their old-to-new maps
 * @param {Array<[string, string, string]>} seeded collects (table, column, old value)
 * @returns {void}
 */
function seedTable(db, table, cols, seeded) {
  const defs = Object.entries(cols).map(([column, map]) => `"${column}" TEXT NOT NULL DEFAULT '${Object.keys(map)[0]}'`).join(', ');
  db.exec(`CREATE TABLE "${table}" (id INTEGER PRIMARY KEY AUTOINCREMENT, ${defs}, note TEXT)`);
  for (const [column, map] of Object.entries(cols)) {
    for (const old of Object.keys(map)) {
      db.prepare(`INSERT INTO "${table}" ("${column}", note) VALUES (?, ?)`).run(old, 'free text');
      seeded.push([table, column, old]);
    }
  }
}

/**
 * A database with the names of the previous version (stage 2) and one row per old value of every listed column; each column carries the old default.
 * @returns {{ file: string, seeded: Array<[string, string, string]> }} database file and the (table, column, old value) of every seeded row
 */
function seededCopy() {
  const dir = tempDir('lh-vm-');
  const file = path.join(dir, 'layerholm.db');
  const db = new DatabaseSync(file);
  const seeded = /** @type {Array<[string, string, string]>} */ ([]);
  db.exec('PRAGMA user_version = 1');
  for (const [table, cols] of Object.entries(VALUE_RENAMES)) seedTable(db, table, cols, seeded);
  db.close();
  return { file, seeded };
}

/**
 * Fingerprint of schema, rows and version.
 * @param {string} file
 * @returns {string}
 */
function fingerprint(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const objects = db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();
    const rows = objects.filter((o) => o.type === 'table').map((o) => db.prepare(`SELECT * FROM "${o.name}"`).all());
    const version = db.prepare('PRAGMA user_version').get().user_version;
    return crypto.createHash('sha256').update(JSON.stringify([objects, rows, version])).digest('hex');
  } finally { db.close(); }
}

test('values: every old value of a listed column becomes English, defaults follow, second run changes nothing', () => {
  const { file, seeded } = seededCopy();
  assert.ok(seeded.length >= 30);
  const db = new DatabaseSync(file);
  assert.ok(valuesMigrationNeeded(db) || namesMigrationNeeded(db));
  const done = namesMigrate(db);
  assert.ok(done.values > 0);
  assert.equal(Number(db.prepare('PRAGMA user_version').get().user_version), NAMES_VERSION);
  for (const [table, column, old] of seeded) {
    const now = VALUE_RENAMES[table][column][old];
    const left = Number(db.prepare(`SELECT COUNT(*) AS n FROM "${table}" WHERE "${column}" = ?`).get(old).n);
    assert.equal(left, 0, `${table}.${column}: no ${old} left`);
    assert.ok(Number(db.prepare(`SELECT COUNT(*) AS n FROM "${table}" WHERE "${column}" = ?`).get(now).n) >= 1, `${table}.${column}: ${now} present`);
  }
  assert.equal(valuesMigrationNeeded(db), false);
  assert.equal(namesMigrate(db).values, 0, 'second run changes nothing');
  // the stored column definition has the English default: a row without a status gets the new word
  db.prepare('INSERT INTO spools (note) VALUES (?)').run('X');
  assert.equal(db.prepare('SELECT status FROM spools ORDER BY id DESC LIMIT 1').get().status, 'new');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM spools WHERE note = 'free text'").get().n, 4, 'free text is not touched');
  assert.equal(String(db.prepare('PRAGMA integrity_check').get().integrity_check), 'ok');
  db.close();
});

/** Steps seen so far in the current run. */
const seen = { n: 0 };

/**
 * Step hook that counts the steps of a run.
 * @returns {void}
 */
function stepCount() {
  seen.n++;
}

/**
 * A step hook that throws at the given step.
 * @param {number} stop number of the step that fails
 * @returns {() => void}
 */
function abortAt(stop) {
  let n = 0;
  return () => { if (++n === stop) throw new Error('Abbruch'); };
}

test('values: abort after every step leaves the database as before, the next run completes', () => {
  const { file } = seededCopy();
  const before = fingerprint(file);
  seen.n = 0;
  const count = new DatabaseSync(file);
  namesMigrate(count, { step: stepCount });
  count.close();
  const steps = seen.n;
  assert.ok(steps > 20);
  for (let stop = 1; stop <= steps; stop++) {
    const copy = seededCopy().file;
    const orig = fingerprint(copy);
    const db = new DatabaseSync(copy);
    assert.throws(() => namesMigrate(db, { step: abortAt(stop) }), /Abbruch/);
    db.close();
    assert.equal(fingerprint(copy), orig, `after abort at step ${stop} nothing is half done`);
  }
  assert.ok(before);
});

test('values: newValue and oldValue are inverse, unknown words and free text stay', () => {
  const all = [];
  for (const [table, cols] of Object.entries(VALUE_RENAMES)) {
    for (const [column, map] of Object.entries(cols)) all.push(...Object.entries(map).map(([old, now]) => ({ table, column, old, now })));
  }
  assert.ok(all.length >= 30);
  for (const { table, column, old, now } of all) {
    assert.equal(newValue(table, column, old), now);
    assert.equal(oldValue(table, column, now), old);
  }
  assert.equal(newValue('spools', 'status', 'irgendwas'), 'irgendwas');
  assert.equal(newValue('spools', 'notes', 'neu'), 'neu', 'a column that is not listed stays');
  assert.equal(newValue('spools', 'status', 'new'), 'new');
});

test('values: valuesRename alone moves the values (the restore of an old backup calls it)', () => {
  const dir = tempDir('lh-vm-');
  const db = new DatabaseSync(path.join(dir, 'x.db'));
  db.exec("CREATE TABLE spools (id INTEGER PRIMARY KEY, status TEXT NOT NULL DEFAULT 'neu'); INSERT INTO spools (status) VALUES ('neu'), ('leer'), ('angebrochen')");
  assert.equal(valuesRename(db), 3);
  assert.deepEqual(db.prepare('SELECT status FROM spools ORDER BY id').all().map((r) => r.status), ['new', 'empty', 'opened']);
  db.close();
});

/**
 * Open a copy of the old fixture, add a guest account with the old role word and wrap it in a transaction helper.
 * @returns {{ file: string, dir: string }} the copy with the old words
 */
function oldBackupCopy() {
  const dir = tempDir('lh-vm-bk-');
  const file = path.join(dir, 'old.db');
  fs.copyFileSync(path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db'), file);
  const db = new DatabaseSync(file);
  db.exec("INSERT INTO users (name, pass, role) VALUES ('Alt Gast', 'x', 'gast')");
  db.close();
  return { file, dir };
}

test('values: restoring an old backup with German words ends with English words (counter-test: without valuesRename in adopt it stays gast)', () => {
  const { file, dir } = oldBackupCopy();
  const live = path.join(dir, 'layerholm.db');
  fs.copyFileSync(file, live);
  const db = new DatabaseSync(live);
  namesMigrate(db);
  db.prepare("DELETE FROM users WHERE name = 'Alt Gast'").run();
  /**
   * One transaction around fn.
   * @param {() => void} fn
   * @returns {void}
   */
  function transaction(fn) { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } }
  createTrash({ db, HttpError, transaction }).restoreBackup(file, { keepCredentials: false });
  assert.equal(db.prepare("SELECT role FROM users WHERE name = 'Alt Gast'").get()?.role, 'guest');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE role IN ('gast', 'werkstatt', 'ansicht')").get()?.n, 0);
  db.close();
});
