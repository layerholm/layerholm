// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// E1b3 way back (rbfix): a previous version that knows the English table names (NAMES_VERSION 1) but not the English values reads only the German words.
// The way back turns the stored values back in place (lib/db/names-rollback.js, --values-back): values, column DEFAULTs, trash entries, user_version,
// one transaction, a copy of the running database first, nothing lost. Decided by what the previous version can do (its NAMES_VERSION), not by a file name.
// Counter-test against the old tool (names-rollback.js of 0740aa12, which leaves the English values): tests/rollback-values-real-old-test.mjs.
// Here: an abort at any step leaves the database as it was; a new run does nothing; the next update moves the values again.
// Run: node --test tests/unit/values-back-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { namesMigrate, NAMES_VERSION, oldColumnName, oldTableName, TABLE_SINCE } from '../../layerholm/lib/db/names-migration.js';
import { VALUE_RENAMES, valuesMigrationNeeded } from '../../layerholm/lib/db/values-migration.js';
import { previousNamesVersion, valuesBackPlan, valuesBackRun, main } from '../../layerholm/lib/db/names-rollback.js';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * Log sink that swallows every line (the tool logs to the console).
 * @returns {void}
 */
function quiet() { /* silent */ }

/**
 * Step hook for the abort test: counts the calls and throws at call number stop (0 = never).
 * @param {{ n: number }} counter call counter
 * @param {number} [stop] call at which to throw
 * @returns {() => void}
 */
function stepHook(counter, stop = 0) {
  return () => { if (++counter.n === stop) throw new Error('Abbruch'); };
}

/**
 * Column, old words and the old column name of every entry of VALUE_RENAMES.
 * @returns {{ table: string, column: string, old: string, words: string[] }[]}
 */
function valueColumns() {
  return Object.entries(VALUE_RENAMES).flatMap(([table, cols]) => Object.entries(cols)
    .map(([column, map]) => ({ table, column, old: oldColumnName(table, column), words: Object.keys(map) })));
}

/**
 * Name of a table in version 1: the old name when the table was renamed after version 1 (the gateway file table of package 2).
 * @param {string} table new name
 * @returns {string}
 */
function tableAtOne(table) {
  const old = oldTableName(table);
  return (TABLE_SINCE[old] ?? 0) > 1 ? old : table;
}

/**
 * One table per entry of VALUE_RENAMES with a row per old word, the columns under the names of version 1.
 * @param {DatabaseSync} db database
 * @returns {void}
 */
function seedTables(db) {
  for (const table of new Set(valueColumns().map((v) => v.table))) {
    const mine = valueColumns().filter((v) => v.table === table);
    const defs = mine.map((v) => `"${v.old}" TEXT NOT NULL DEFAULT '${v.words[0]}'`).join(', ');
    db.exec(`CREATE TABLE "${tableAtOne(table)}" (id INTEGER PRIMARY KEY AUTOINCREMENT, ${defs}, note TEXT)`);
  }
  for (const v of valueColumns()) {
    const insert = db.prepare(`INSERT INTO "${tableAtOne(v.table)}" ("${v.old}", note) VALUES (?, 'neu')`);
    for (const word of v.words) insert.run(word);
  }
}

/**
 * The words of every column in VALUE_RENAMES as "table.column=word" (the column may still carry its old name).
 * @param {DatabaseSync} db database
 * @returns {Set<string>}
 */
function wordsOf(db) {
  const words = new Set();
  for (const v of valueColumns()) {
    const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(v.table) ? v.table : tableAtOne(v.table);
    const names = db.prepare(`PRAGMA table_info("${table}")`).all().map((col) => col.name);
    const there = names.includes(v.column) ? v.column : v.old;
    for (const r of db.prepare(`SELECT DISTINCT "${there}" AS v FROM "${table}"`).all()) words.add(`${v.table}.${v.column}=${r.v}`);
  }
  return words;
}

/**
 * Data folder in the state after an update: a database with the names of version 1 and German values (one row per old word), then migrated.
 * @returns {{ dataDir: string, file: string, before: string }} data folder, database file, fingerprint of the state before the update
 */
function afterUpdate() {
  const dataDir = tempDir('lh-vb-');
  const file = path.join(dataDir, 'layerholm.db');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA user_version = 1');
  seedTables(db);
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  db.exec('CREATE TABLE trash (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, kind TEXT NOT NULL, label TEXT, data TEXT NOT NULL)');
  db.close();
  const before = fingerprint(file);
  const again = new DatabaseSync(file);
  namesMigrate(again);
  // a trash entry made after the update carries the new words (the previous version would put them back into the table)
  again.prepare("INSERT INTO trash (created_at, kind, label, data) VALUES ('2026-12-16', 'spool', 'x', ?)")
    .run(JSON.stringify({ rows: { spools: [{ id: 99, status: 'opened', note: 'neu' }], users: [{ id: 98, role: 'workshop' }] } }));
  again.close();
  return { dataDir, file, before };
}

/**
 * Fingerprint of schema text, rows and user_version (the trash entry added after the update is not part of the state before it).
 * @param {string} file database
 * @returns {string}
 */
function fingerprint(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const objects = db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();
    const rows = objects.filter((o) => o.type === 'table' && o.name !== 'trash').map((o) => db.prepare(`SELECT * FROM "${o.name}"`).all());
    return crypto.createHash('sha256').update(JSON.stringify([objects, rows, db.prepare('PRAGMA user_version').get().user_version])).digest('hex');
  } finally { db.close(); }
}

/**
 * Previous version as a folder: its names-migration.js with the given NAMES_VERSION (null: no such file).
 * @param {number|null} version names version of the previous version
 * @param {{ valuesFile?: boolean, source?: string }} [opt] valuesFile: values-migration.js present; source: the whole text of names-migration.js
 * @returns {string} folder
 */
function previousFolder(version, { valuesFile = false, source } = {}) {
  const dir = tempDir('lh-vb-prev-');
  fs.mkdirSync(path.join(dir, 'lib', 'db'), { recursive: true });
  if (version !== null) fs.writeFileSync(path.join(dir, 'lib', 'db', 'names-migration.js'), source ?? `export const NAMES_VERSION = ${version};\n`);
  if (valuesFile) fs.writeFileSync(path.join(dir, 'lib', 'db', 'values-migration.js'), '');
  return dir;
}

/**
 * Values, user_version and the columns' DEFAULT text of a database.
 * @param {string} file database
 * @returns {{ words: Set<string>, version: number, spoolsSql: string }}
 */
function look(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const words = wordsOf(db);
    return { words, version: Number(db.prepare('PRAGMA user_version').get().user_version),
      spoolsSql: String(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'spools'").get().sql) };
  } finally { db.close(); }
}

test('previousNamesVersion: reads the ability of the previous version, not just the file', () => {
  assert.equal(previousNamesVersion(previousFolder(null)), 0, 'no names-migration.js: it knows no new names');
  assert.equal(previousNamesVersion(previousFolder(1)), 1);
  assert.equal(previousNamesVersion(previousFolder(2)), 2);
  assert.equal(previousNamesVersion(previousFolder(7)), 7);
  assert.equal(previousNamesVersion(previousFolder(0, { source: '// no number here\n' })), 1, 'number unreadable, no values step: names only');
  assert.equal(previousNamesVersion(previousFolder(0, { source: '// no number here\n', valuesFile: true })), 2, 'number unreadable, values step there (E1b3)');
});

test('plan: needed only when the previous version does not know the values and the database holds new words', () => {
  const { dataDir } = afterUpdate();
  assert.equal(valuesBackPlan({ dataDir, previousDir: previousFolder(1) }).needed, true);
  assert.equal(valuesBackPlan({ dataDir, previousDir: previousFolder(2) }).needed, true, 'version 2 does not know the document types (F3)');
  assert.equal(valuesBackPlan({ dataDir, previousDir: previousFolder(NAMES_VERSION) }).needed, false, 'previous knows this version');
  assert.equal(valuesBackPlan({ dataDir: tempDir('lh-vb-empty-'), previousDir: previousFolder(1) }).needed, false, 'no database');
  assert.equal(valuesBackPlan({ dataDir, namesVersion: 1 }).needed, true, 'the version can be given (Docker: no program folder of the previous version)');
});

test('values go back to the German words, DEFAULTs and trash entries too, user_version 1, nothing else changes', async () => {
  const { dataDir, file, before } = afterUpdate();
  assert.ok(look(file).words.has('spools.status=new'));
  const done = await valuesBackRun({ dataDir, previousDir: previousFolder(1), log: quiet });
  assert.equal(done.done, true);
  assert.equal(fingerprint(file), before, 'schema text (with the DEFAULTs), rows and user_version are exactly the state before the update');
  const now = look(file);
  assert.ok(now.words.has('spools.status=angebrochen') && !now.words.has('spools.status=new'));
  assert.equal(now.version, 1);
  assert.match(now.spoolsSql, /DEFAULT 'neu'/);
  const db = new DatabaseSync(file, { readOnly: true });
  const entry = JSON.parse(String(db.prepare('SELECT data FROM trash').get().data));
  db.close();
  assert.equal(entry.rows.spools[0].status, 'angebrochen');
  assert.equal(entry.rows.users[0].role, 'werkstatt');
  assert.equal(entry.rows.spools[0].note, 'neu', 'free text stays');
  assert.ok(fs.readdirSync(path.join(dataDir, 'backups')).some((f) => /^before-rollback-.*\.db$/.test(f)), 'the running database was put aside first');
});

test('a second run does nothing; the next update moves the values again (round trip)', async () => {
  const { dataDir, file } = afterUpdate();
  const english = look(file).words;
  await valuesBackRun({ dataDir, previousDir: previousFolder(1), log: quiet });
  const second = await valuesBackRun({ dataDir, previousDir: previousFolder(1), log: quiet });
  assert.equal(second.done, false);
  const db = new DatabaseSync(file);
  assert.equal(valuesMigrationNeeded(db), true, 'the update has work to do again');
  namesMigrate(db);
  db.close();
  assert.deepEqual([...look(file).words].sort(), [...english].sort());
  assert.equal(look(file).version, NAMES_VERSION);
});

test('a database the previous version already started on (user_version back at 1, new words still there) is repaired', async () => {
  const { dataDir, file } = afterUpdate();
  const db = new DatabaseSync(file);
  db.exec('PRAGMA user_version = 1');
  db.close();
  const done = await valuesBackRun({ dataDir, previousDir: previousFolder(1), log: quiet });
  assert.equal(done.done, true, 'decided by the words in the database, not by user_version');
  assert.ok(look(file).words.has('spools.status=angebrochen'));
});

test('abort at any step leaves the database as it was, the run after it completes', async () => {
  const probe = afterUpdate();
  const counter = { n: 0 };
  await valuesBackRun({ dataDir: probe.dataDir, previousDir: previousFolder(1), log: quiet, step: stepHook(counter) });
  const steps = counter.n;
  assert.ok(steps > 15, `steps ${steps}`);
  for (let stop = 1; stop <= steps; stop++) {
    const { dataDir, file } = afterUpdate();
    const state = fingerprint(file), english = look(file).words;
    const hook = stepHook({ n: 0 }, stop);
    await assert.rejects(valuesBackRun({ dataDir, previousDir: previousFolder(1), log: quiet, step: hook }), /Abbruch/);
    assert.equal(fingerprint(file), state, `abort at step ${stop}: nothing half done`);
    assert.deepEqual([...look(file).words].sort(), [...english].sort());
  }
  const { dataDir, file } = afterUpdate();
  assert.equal((await valuesBackRun({ dataDir, previousDir: previousFolder(1), log: quiet })).done, true);
  assert.ok(look(file).words.has('spools.status=angebrochen'));
});

test('no German word is also a new word in the same column (the two directions cannot chain)', () => {
  for (const [table, cols] of Object.entries(VALUE_RENAMES)) for (const [column, map] of Object.entries(cols)) {
    const olds = new Set(Object.keys(map));
    for (const now of Object.values(map)) assert.equal(olds.has(now), false, `${table}.${column}: ${now}`);
  }
});

test('command line: --values-back with --previous and with --names-version, --check only looks', async () => {
  const { dataDir, file } = afterUpdate();
  const english = fingerprint(file);
  const quietLog = console.log;
  console.log = quiet;
  try {
    assert.equal(await main(['--data', dataDir, '--values-back', '--check', '--previous', previousFolder(1)]), 0);
    assert.equal(fingerprint(file), english, '--check changes nothing');
    assert.equal(await main(['--data', dataDir, '--values-back', '--previous', previousFolder(NAMES_VERSION)]), 0, 'previous knows the values: nothing to do');
    assert.equal(fingerprint(file), english);
    assert.equal(await main(['--data', dataDir, '--values-back', '--names-version', '1']), 0);
    assert.ok(look(file).words.has('spools.status=angebrochen'));
    assert.equal(await main(['--data', dataDir, '--values-back']), 1, 'neither --previous nor --names-version');
  } finally { console.log = quietLog; }
});
