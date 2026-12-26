// P0a: the way back by steps. A new table, column or setting name carries the NAMES_VERSION that introduced it (TABLE_SINCE, COLUMN_SINCE,
// SETTING_SINCE). `--values-back` renames back every name that is of a later version than the previous version's own (lib/db/names-steps.js).
// The real tables are empty in P0a (no real column is renamed yet); the tests bring a probe rename table (version 5) and previous versions as dummy
// folders with NAMES_VERSION 3, 4 and 5. Counter-check: a name of a version the previous one knows must NOT go back (without the SINCE comparison
// this test fails). Run: node --test tests/unit/names-steps-back.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  NAMES_VERSION, TABLES_VERSION, TABLE_RENAMES, COLUMN_RENAMES, SETTING_RENAMES, TABLE_SINCE, COLUMN_SINCE, SETTING_SINCE, namesMigrate,
} from '../../layerholm/lib/db/names-migration.js';
import { stepsBackList } from '../../layerholm/lib/db/names-steps.js';
import { rollbackPlan, valuesBackPlan, valuesBackRun, main } from '../../layerholm/lib/db/names-rollback.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** Probe renames: tables since 4 and 5, columns since 4, 5 and (no entry) the first step, settings since 4 and 5 */
const PROBE = Object.freeze({
  version: 5,
  tables: { legacy_four: 'probe_four', legacy_five: 'probe_five' },
  columns: { probe_main: { legacy_five: 'new_five', legacy_four: 'new_four', legacy_base: 'new_base' } },
  settings: { legacy_key_five: 'new_key_five', legacy_key_four: 'new_key_four', legacy_key_base: 'new_key_base' },
  tableSince: { legacy_four: 4, legacy_five: 5 },
  columnSince: { probe_main: { legacy_five: 5, legacy_four: 4 } },
  settingSince: { legacy_key_five: 5, legacy_key_four: 4 },
});

/**
 * Log sink that swallows every line.
 * @returns {void}
 */
function quiet() { /* silent */ }

/**
 * Run a function with console.log silenced (the warnings of an aside go there).
 * @template T
 * @param {() => Promise<T>} fn function
 * @returns {Promise<T>}
 */
async function silent(fn) {
  const log = console.log;
  console.log = quiet;
  try { return await fn(); } finally { console.log = log; }
}

/**
 * Previous version as a folder: its names-migration.js with the given NAMES_VERSION.
 * @param {number} version names version
 * @returns {string} folder
 */
function previousFolder(version) {
  const dir = tempDir('lh-steps-prev-');
  fs.mkdirSync(path.join(dir, 'lib', 'db'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lib', 'db', 'names-migration.js'), `export const NAMES_VERSION = ${version};\n`);
  return dir;
}

/**
 * Fingerprint of the rows of the probe tables and settings, ignoring names: values only, in column order.
 * @param {string} file database
 * @returns {string}
 */
function content(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const skip = "name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_aside_%' AND name NOT IN ('trash', 'settings')";
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND ${skip} ORDER BY rowid`).all();
    const rows = tables.map((t) => db.prepare(`SELECT * FROM "${t.name}"`).all().map((r) => Object.values(r)));
    const settings = db.prepare('SELECT value FROM settings ORDER BY value').all().map((r) => r.value);
    return crypto.createHash('sha256').update(JSON.stringify([rows, settings])).digest('hex');
  } finally { db.close(); }
}

/**
 * Whole schema and rows with names (to compare a round trip).
 * @param {string} file database
 * @returns {string}
 */
function exact(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const objects = db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();
    const parts = objects.map((o) => `${o.type}|${o.name}|${o.sql}|${o.type === 'table' ? JSON.stringify(db.prepare(`SELECT * FROM "${o.name}"`).all()) : ''}`);
    return crypto.createHash('sha256').update(parts.join('\n') + db.prepare('PRAGMA user_version').get().user_version).digest('hex');
  } finally { db.close(); }
}

/**
 * Step hook: counts the calls and throws at call number stop (0: never).
 * @param {{ n: number }} counter call counter
 * @param {number} [stop] call at which to throw
 * @returns {() => void}
 */
function stepHook(counter, stop = 0) {
  return () => { if (++counter.n === stop) throw new Error('Abbruch'); };
}

/**
 * Is this a version a rename can carry (after the first step, up to the current one)?
 * @param {number} v version
 * @returns {boolean}
 */
function inRange(v) {
  return Number.isInteger(v) && v > TABLES_VERSION && v <= NAMES_VERSION;
}

/**
 * Column names of a table, table names and setting keys of a database.
 * @param {string} file database
 * @returns {{ columns: string[], tables: string[], keys: string[], version: number }}
 */
function names(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return {
      columns: db.prepare('PRAGMA table_info("probe_main")').all().map((c) => c.name),
      tables: db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((t) => t.name),
      keys: db.prepare('SELECT key FROM settings ORDER BY key').all().map((r) => r.key),
      version: Number(db.prepare('PRAGMA user_version').get().user_version),
    };
  } finally { db.close(); }
}

/**
 * Data folder in the state after the update to NAMES_VERSION 5: new names everywhere, a trash entry made since the update with new names.
 * @param {(db: DatabaseSync) => void} [extra] more state (the cases with old and new name side by side)
 * @returns {{ dataDir: string, file: string }}
 */
function afterUpdate(extra) {
  const dataDir = tempDir('lh-steps-');
  const file = path.join(dataDir, 'layerholm.db');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE probe_main (id INTEGER PRIMARY KEY AUTOINCREMENT, new_base TEXT, new_four TEXT, new_five TEXT, note TEXT)');
  db.exec("INSERT INTO probe_main (new_base, new_four, new_five, note) VALUES ('b1', 'f1', 'v1', 'n1'), ('b2', 'f2', 'v2', 'n2')");
  db.exec('CREATE TABLE probe_four (id INTEGER PRIMARY KEY, label TEXT)');
  db.exec("INSERT INTO probe_four VALUES (1, 'four')");
  db.exec('CREATE TABLE probe_five (id INTEGER PRIMARY KEY, label TEXT)');
  db.exec("INSERT INTO probe_five VALUES (1, 'five')");
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  db.exec("INSERT INTO settings VALUES ('new_key_five', 'S5'), ('new_key_four', 'S4'), ('new_key_base', 'S1'), ('other', 'o')");
  db.exec('CREATE TABLE trash (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, kind TEXT NOT NULL, label TEXT, data TEXT NOT NULL)');
  const rows = { probe_main: [{ id: 7, new_base: 'b', new_four: 'f', new_five: 'v', note: 'n' }], probe_five: [{ id: 3, label: 'five' }] };
  db.prepare("INSERT INTO trash (created_at, kind, label, data) VALUES ('2026-12-16', 'probe', 'x', ?)").run(JSON.stringify({ rows }));
  db.exec('PRAGMA user_version = 5');
  extra?.(db);
  db.close();
  return { dataDir, file };
}

/**
 * Trash entry rows.
 * @param {string} file database
 * @returns {Record<string, any[]>}
 */
function trashRows(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return JSON.parse(String(db.prepare('SELECT data FROM trash').get().data)).rows; } finally { db.close(); }
}

test('previous 3: every name of version 4 and 5 goes back, the first step and the data stay, user_version 3', async () => {
  const { dataDir, file } = afterUpdate();
  const before = content(file);
  const plan = valuesBackPlan({ dataDir, previousDir: previousFolder(3), rules: PROBE });
  assert.equal(plan.needed, true, 'names alone make it needed (no German value anywhere)');
  const done = await valuesBackRun({ dataDir, previousDir: previousFolder(3), rules: PROBE, log: quiet });
  assert.equal(done.done, true);
  const now = names(file);
  assert.deepEqual(now.columns, ['id', 'new_base', 'legacy_four', 'legacy_five', 'note'], 'the column keeps its place');
  assert.deepEqual(now.tables, ['legacy_five', 'legacy_four', 'probe_main', 'settings', 'trash']);
  assert.deepEqual(now.keys, ['legacy_key_five', 'legacy_key_four', 'new_key_base', 'other']);
  assert.equal(now.version, 3);
  assert.equal(content(file), before, 'rows and values are the same, only names changed');
  const rows = trashRows(file);
  assert.deepEqual(Object.keys(rows).sort(), ['legacy_five', 'probe_main'], 'trash entry: table keys back');
  assert.deepEqual(Object.keys(rows.probe_main[0]), ['id', 'new_base', 'legacy_four', 'legacy_five', 'note']);
  assert.ok(fs.readdirSync(path.join(dataDir, 'backups')).some((f) => /^before-rollback-.*\.db$/.test(f)), 'a copy of the running database first');
});

test('previous 4 (counter-check): only version 5 goes back; what version 4 knows stays', async () => {
  const { dataDir, file } = afterUpdate();
  await valuesBackRun({ dataDir, previousDir: previousFolder(4), rules: PROBE, log: quiet });
  const now = names(file);
  assert.deepEqual(now.columns, ['id', 'new_base', 'new_four', 'legacy_five', 'note'], 'new_four stays: version 4 reads it');
  assert.deepEqual(now.tables, ['legacy_five', 'probe_four', 'probe_main', 'settings', 'trash']);
  assert.deepEqual(now.keys, ['legacy_key_five', 'new_key_base', 'new_key_four', 'other']);
  assert.equal(now.version, 4);
  assert.deepEqual(Object.keys(trashRows(file)).sort(), ['legacy_five', 'probe_main']);
});

test('previous 5: nothing to do, also not from the comparison of the single entries', async () => {
  const { dataDir, file } = afterUpdate();
  const before = exact(file);
  assert.equal(valuesBackPlan({ dataDir, previousDir: previousFolder(5), rules: PROBE }).needed, false);
  assert.equal((await valuesBackRun({ dataDir, previousDir: previousFolder(5), rules: PROBE, log: quiet })).done, false);
  assert.equal(exact(file), before);
  const db = new DatabaseSync(file);
  assert.deepEqual(stepsBackList(db, 5, PROBE), []);
  db.close();
});

test('rollbackPlan: a previous version that knows the names needs no copy, but reports the steps for --values-back', () => {
  const { dataDir } = afterUpdate();
  const plan = rollbackPlan({ dataDir, previousDir: previousFolder(3), rules: PROBE });
  assert.equal(plan.needed, false, 'no copy to restore');
  assert.equal(plan.stepsBack, 6, 'two columns, two tables, two settings');
  assert.equal(rollbackPlan({ dataDir, previousDir: previousFolder(5), rules: PROBE }).stepsBack, 0);
});

test('a second run does nothing; the next update moves the names again (round trip)', async () => {
  const { dataDir, file } = afterUpdate();
  const before = content(file);
  await valuesBackRun({ dataDir, previousDir: previousFolder(3), rules: PROBE, log: quiet });
  assert.equal((await valuesBackRun({ dataDir, previousDir: previousFolder(3), rules: PROBE, log: quiet })).done, false);
  const db = new DatabaseSync(file);
  await silent(async () => namesMigrate(db, { rules: PROBE }));
  db.close();
  const now = names(file);
  assert.deepEqual(now.columns, ['id', 'new_base', 'new_four', 'new_five', 'note']);
  assert.deepEqual(now.tables, ['probe_five', 'probe_four', 'probe_main', 'settings', 'trash']);
  assert.deepEqual(now.keys, ['new_key_base', 'new_key_five', 'new_key_four', 'other']);
  assert.equal(now.version, 5);
  assert.equal(content(file), before, 'the same data after the round trip');
});

test('abort at any step leaves the database as it was; the run after it completes', async () => {
  const probe = afterUpdate();
  const counter = { n: 0 };
  await valuesBackRun({ dataDir: probe.dataDir, previousDir: previousFolder(3), rules: PROBE, log: quiet, step: stepHook(counter) });
  assert.ok(counter.n >= 7, `steps ${counter.n}`);
  for (let stop = 1; stop <= counter.n; stop++) {
    const { dataDir, file } = afterUpdate();
    const state = exact(file);
    const hook = stepHook({ n: 0 }, stop);
    await assert.rejects(valuesBackRun({ dataDir, previousDir: previousFolder(3), rules: PROBE, log: quiet, step: hook }), /Abbruch/);
    assert.equal(exact(file), state, `abort at step ${stop}: nothing half done`);
  }
  const { dataDir, file } = afterUpdate();
  assert.equal((await valuesBackRun({ dataDir, previousDir: previousFolder(3), rules: PROBE, log: quiet })).done, true);
  assert.equal(names(file).version, 3);
});

test('R11: old and new column side by side: the old one is put aside, nothing is overwritten or lost', async () => {
  const { dataDir, file } = afterUpdate((db) => {
    db.exec("ALTER TABLE probe_main ADD COLUMN legacy_five TEXT DEFAULT ''");
    db.exec("UPDATE probe_main SET legacy_five = 'made-by-previous-' || id");
  });
  await silent(() => valuesBackRun({ dataDir, previousDir: previousFolder(3), rules: PROBE, log: quiet }));
  const db = new DatabaseSync(file, { readOnly: true });
  const cols = db.prepare('PRAGMA table_info("probe_main")').all().map((c) => c.name);
  const aside = cols.find((c) => /^legacy_five_aside_\d{8}$/.test(c));
  assert.ok(aside, `aside column exists (${cols})`);
  assert.deepEqual(db.prepare('SELECT legacy_five AS a, ' + aside + ' AS b FROM probe_main ORDER BY id').all().map((r) => [r.a, r.b]),
    [['v1', 'made-by-previous-1'], ['v2', 'made-by-previous-2']], 'the old name carries the new data, the aside column keeps what the previous version wrote');
  assert.equal(cols.includes('new_five'), false);
  db.close();
});

test('R11: old and new table and setting side by side: both are kept', async () => {
  const { dataDir, file } = afterUpdate((db) => {
    db.exec("CREATE TABLE legacy_five (id INTEGER PRIMARY KEY, label TEXT)");
    db.exec("INSERT INTO legacy_five VALUES (1, 'only-in-old'), (2, 'also-old')");
    db.exec("INSERT INTO settings VALUES ('legacy_key_five', 'written-by-previous')");
  });
  await silent(() => valuesBackRun({ dataDir, previousDir: previousFolder(3), rules: PROBE, log: quiet }));
  const db = new DatabaseSync(file, { readOnly: true });
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  const aside = tables.find((t) => /^legacy_five_aside_\d{8}$/.test(t));
  assert.ok(aside, `aside table (${tables})`);
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM "${aside}"`).get().n, 2, 'its rows are still there');
  assert.equal(db.prepare('SELECT label FROM legacy_five').get().label, 'five', 'the table with the data takes the old name');
  const keys = db.prepare('SELECT key, value FROM settings ORDER BY key').all();
  assert.equal(keys.find((k) => k.key === 'legacy_key_five')?.value, 'S5');
  assert.equal(keys.find((k) => /^legacy_key_five_aside_\d{8}$/.test(k.key))?.value, 'written-by-previous');
  db.close();
});

test('command line with the real tables: nothing is renamed in P0a, --check says "nothing needed" for a database without new values', async () => {
  const dataDir = tempDir('lh-steps-cli-');
  const db = new DatabaseSync(path.join(dataDir, 'layerholm.db'));
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  db.close();
  const log = console.log;
  console.log = quiet;
  try {
    assert.equal(await main(['--data', dataDir, '--values-back', '--check', '--names-version', '3']), 3);
    assert.equal(await main(['--data', dataDir, '--values-back', '--names-version', '3']), 0);
  } finally { console.log = log; }
});

test('the real SINCE tables are consistent: every entry names an existing rename and a version after the first step, up to NAMES_VERSION', () => {
  for (const [old, v] of Object.entries(TABLE_SINCE)) assert.ok(Object.hasOwn(TABLE_RENAMES, old) && inRange(v), `table ${old}`);
  for (const [old, v] of Object.entries(SETTING_SINCE)) assert.ok(Object.hasOwn(SETTING_RENAMES, old) && inRange(v), `setting ${old}`);
  for (const [table, map] of Object.entries(COLUMN_SINCE)) {
    const known = /** @type {Record<string, string>} */ (COLUMN_RENAMES[/** @type {keyof typeof COLUMN_RENAMES} */ (table)] ?? {});
    for (const [old, v] of Object.entries(map)) assert.ok(Object.hasOwn(known, old) && inRange(v), `column ${table}.${old}`);
  }
});
