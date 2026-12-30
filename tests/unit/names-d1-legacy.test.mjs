// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// D1 (field names, wave 2): table `unkosten` → `overhead_contributions`, `users.dauerhaft` → `permanent`, `users.kennwort_stark` → `password_strong`
// (NAMES_VERSION 5). Parts: the move of an old database (the fixture from before the English names), the way back by steps, an old backup, the export
// (sheet name, 'LIESMICH' list), the hint for what was put aside (column, setting, table) and `--drop-aside`, and the put-aside on the way forward (R11).
// The full way back against the real previous version: tests/rollback-d1-real-old-test.mjs.
// Counter-checks are named in each test (what has to be red without the change). Run: node --test tests/unit/names-d1-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  namesMigrate, NAMES_VERSION, TABLE_RENAMES, COLUMN_RENAMES, TABLE_SINCE, COLUMN_SINCE, oldTableName, oldColumnName, newTableName, newColumnName, namesAsideList,
} from '../../layerholm/lib/db/names-migration.js';
import { stepsBack, stepsBackList } from '../../layerholm/lib/db/names-steps.js';
import { asideColumns, asideSettings, asideDropMore } from '../../layerholm/lib/db/names-aside.js';
import { statusNamesHints } from '../../layerholm/lib/db/names-hints.js';
import { createDataExport, renamedLines } from '../../layerholm/lib/backup/data-export.js';
import { zipList, readZipEntries } from '../../layerholm/lib/util/zip3mf.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { README_FILE } from '../../layerholm/lib/util/user-file-names.js';
import { tempDir } from '../../tools/temp-run.mjs';

const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');
const TODAY = new Date().toISOString().slice(0, 'YYYY-MM-DD'.length).replace(/-/g, '');

/**
 * Copy of the old fixture (user_version 0, tables `unkosten`, `users.dauerhaft`, `users.kennwort_stark`) opened for writing.
 * @returns {DatabaseSync}
 */
function oldDb() {
  const file = path.join(tempDir('lh-d1-'), 'layerholm.db');
  fs.copyFileSync(FIXTURE, file);
  return new DatabaseSync(file);
}

/**
 * Column names of a table.
 * @param {DatabaseSync} db database
 * @param {string} table table
 * @returns {string[]}
 */
const columns = (db, table) => db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => String(c.name));

/**
 * Collect the status lines.
 * @param {DatabaseSync} db database
 * @returns {string[]} "state|name|text" per line
 */
function hintLines(db) {
  /** @type {string[]} */
  const lines = [];
  statusNamesHints((_group, name, state, text = '') => { lines.push(`${state}|${name}|${text}`); return lines.length; }, /** @type {any} */ (db));
  return lines;
}

test('the names are in the tables and carry NAMES_VERSION 5', () => {
  assert.ok(NAMES_VERSION >= 5);
  assert.equal(TABLE_RENAMES['unkosten'], 'overhead_contributions');
  assert.deepEqual([COLUMN_RENAMES.users['dauerhaft'], COLUMN_RENAMES.users['kennwort_stark']], ['permanent', 'password_strong']);
  assert.equal(TABLE_SINCE['unkosten'], 5);
  assert.deepEqual([COLUMN_SINCE.users['dauerhaft'], COLUMN_SINCE.users['kennwort_stark']], [5, 5]);
  assert.equal(oldTableName('overhead_contributions'), 'unkosten');
  assert.equal(oldColumnName('users', 'permanent'), 'dauerhaft');
  assert.equal(newTableName('unkosten'), 'overhead_contributions');
  assert.equal(newColumnName('users', 'kennwort_stark'), 'password_strong');
});

test('an old database moves: table and columns renamed, rows and values kept, a second run does nothing', () => {
  const db = oldDb();
  const rows = db.prepare('SELECT * FROM unkosten ORDER BY id').all();
  const guest = db.prepare('SELECT dauerhaft, kennwort_stark FROM users ORDER BY id').all();
  assert.ok(rows.length >= 1, 'the fixture has an old row');
  namesMigrate(db);
  assert.deepEqual(db.prepare('SELECT * FROM overhead_contributions ORDER BY id').all(), rows, 'same rows under the new table name');
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'unkosten'").get(), undefined, 'the old table is gone');
  assert.deepEqual(db.prepare('SELECT permanent AS dauerhaft, password_strong AS kennwort_stark FROM users ORDER BY id').all(), guest, 'same values');
  assert.ok(!columns(db, 'users').includes('dauerhaft') && !columns(db, 'users').includes('kennwort_stark'), 'no old column left next to the new one (R2)');
  assert.equal(Number(db.prepare('PRAGMA user_version').get()?.user_version), NAMES_VERSION);
  const again = namesMigrate(db);
  assert.deepEqual([again.tables, again.columns, again.aside.length], [0, 0, 0], 'the second run changes nothing');
  db.close();
});

test('the way back to version 4 renames the three names back, to version 5 nothing (Gegenprobe: without SINCE the list is empty)', () => {
  const db = oldDb();
  namesMigrate(db);
  const rows = db.prepare('SELECT * FROM overhead_contributions ORDER BY id').all();
  // since D2 the list holds the later steps too; this test looks at the three names of D1 only
  /** Only the steps of D1. @type {(list: ReturnType<typeof stepsBackList>) => ReturnType<typeof stepsBackList>} */
  const d1 = (list) => list.filter((s) => s.table !== 'gateway_guests' && /overhead_contributions|^users$|permanent|password_strong/.test(`${s.table ?? ''} ${s.from}`));
  assert.deepEqual(d1(stepsBackList(db, 5)), [], 'version 5 knows them');
  const steps = d1(stepsBackList(db, 4)).map((s) => (s.kind === 'column' ? `${s.table}.${s.from}→${s.to}` : `${s.from}→${s.to}`)).sort();
  assert.deepEqual(steps, ['overhead_contributions→unkosten', 'users.password_strong→kennwort_stark', 'users.permanent→dauerhaft']);
  assert.deepEqual(stepsBackList(db, 4, { ...(/** @type {any} */ ({ version: 5, tables: TABLE_RENAMES, columns: COLUMN_RENAMES, settings: {} })), tableSince: {}, columnSince: {},
    settingSince: {} }), [], 'Gegenprobe: ohne die SINCE-Einträge hielte der Rückweg nichts für nötig');
  db.exec('BEGIN');
  stepsBack(db, 4);
  db.exec('COMMIT');
  assert.deepEqual(db.prepare('SELECT * FROM unkosten ORDER BY id').all(), rows, 'rows are back under the old table name');
  assert.ok(columns(db, 'users').includes('dauerhaft') && columns(db, 'users').includes('kennwort_stark') && !columns(db, 'users').includes('permanent'));
  assert.deepEqual(stepsBackList(db, 4), [], 'a second run finds nothing');
  db.close();
});

/**
 * The export of a database with these tables as ZIP entries.
 * @param {string[]} statements SQL that builds the tables
 * @returns {Record<string, string>} entries by name (text)
 */
function exportOf(statements) {
  const db = new DatabaseSync(':memory:');
  db.exec(statements.join(';'));
  const { sendExportZip } = createDataExport({ db: /** @type {any} */ (db), HttpError: /** @type {any} */ (HttpError), featOn: () => true });
  /** @type {Buffer[]} */
  const parts = [];
  sendExportZip({ me: { role: 'admin' } }, { writeHead: () => undefined, end: (/** @type {Buffer} */ b) => parts.push(b) });
  const buf = Buffer.concat(parts);
  const out = readZipEntries(buf, (n) => !n.endsWith('.xlsx'));
  assert.ok(zipList(buf).length > 1);
  db.close();
  return /** @type {Record<string, string>} */ (out);
}

test('export: the sheet of the contributions keeps its name, the LIESMICH lists renamed sheets and column heads (Gegenprobe: the old table name is not prettified)', () => {
  const files = exportOf(["CREATE TABLE overhead_contributions (id INTEGER PRIMARY KEY, date TEXT, amount REAL, person TEXT, project_id INTEGER, note TEXT)",
    "INSERT INTO overhead_contributions VALUES (1, '2026-12-01', 4.5, 'Anna', NULL, 'Halter')",
    'CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, book_reason TEXT)', "INSERT INTO printer_jobs VALUES (1, 'x')"]);
  assert.ok('csv/Unkostenbeiträge.csv' in files, `sheet name stays: ${Object.keys(files).join(', ')}`);
  assert.match(files['csv/Unkostenbeiträge.csv'], /id;date;amount;person;project_id;note\r\n1;2026-12-01;4,5;Anna;;Halter/);
  const readme = files[README_FILE];
  assert.match(readme, /Umbenannt \(alt → neu\)/);
  assert.match(readme, /Blatt „Drucke vom Drucker“ \(Tabelle printer_jobs\): Spalte book_grund → book_reason/);
  const old = exportOf(['CREATE TABLE unkosten (id INTEGER PRIMARY KEY, date TEXT, amount REAL)', "INSERT INTO unkosten VALUES (1, '2026-12-01', 4.5)"]);
  assert.ok(!('csv/Unkostenbeiträge.csv' in old) && 'csv/unkosten.csv' in old, 'Gegenprobe: a table under the old name would get a raw sheet name');
});

test('LIESMICH list: built from the rename tables, without what the export never contains (users, secrets)', () => {
  const lines = renamedLines();
  assert.ok(lines.some((l) => l === 'Blatt zubehoer_bestand → accessory_stock') === false, 'a table with a nice sheet name is not listed as a sheet');
  assert.ok(lines.some((l) => /book_grund → book_reason/.test(l)));
  assert.ok(!lines.some((l) => /Blatt users|kennwort_stark/.test(l)), 'users never reaches the export');
  for (const [table, map] of Object.entries(COLUMN_RENAMES)) {
    if (/^(users?|trash)$/.test(table)) continue;
    for (const [old, now] of Object.entries(map)) assert.ok(lines.some((l) => l.endsWith(`Spalte ${old} → ${now}`)), `${table}.${old} is listed`);
  }
});

/**
 * The state after the previous version ran on the new database: it made the old column and the old table again (empty), then the owner worked there.
 * @param {DatabaseSync} db database in the new state
 * @returns {void}
 */
function previousRanHere(db) {
  db.exec('ALTER TABLE users ADD COLUMN dauerhaft INTEGER NOT NULL DEFAULT 0; ALTER TABLE users ADD COLUMN kennwort_stark INTEGER');
  db.exec('UPDATE users SET dauerhaft = 1, kennwort_stark = 1');
  db.exec('CREATE TABLE unkosten (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0,'
    + ' person TEXT, project_id INTEGER, note TEXT, created_at TEXT)');
  db.exec("INSERT INTO unkosten (date, amount, person, note, created_at) VALUES ('2026-12-10', 7, 'Bea', 'nur alt', 'x')");
}

test('R11 forward: old and new column and table side by side are put aside with their data, the status names them (Gegenprobe: nothing listed without them)', () => {
  const db = oldDb();
  namesMigrate(db); // the real new state
  assert.deepEqual(hintLines(db), [], 'nothing put aside, nothing to say');
  previousRanHere(db);
  const before = Number(db.prepare('SELECT COUNT(*) AS n FROM overhead_contributions').get()?.n);
  db.exec('PRAGMA user_version = 4'); // the previous version leaves its own number
  const done = namesMigrate(db);
  assert.equal(done.aside.length, 1, 'the table is put aside');
  assert.ok(columns(db, 'users').includes(`dauerhaft_aside_${TODAY}`) && columns(db, 'users').includes(`kennwort_stark_aside_${TODAY}`), 'the columns are put aside');
  assert.ok(!columns(db, 'users').includes('dauerhaft'), 'no old column under the old name');
  assert.equal(db.prepare(`SELECT dauerhaft_aside_${TODAY} AS v FROM users LIMIT 1`).get()?.v, 1, 'the data of the old column is kept');
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM unkosten_aside_${TODAY}`).get()?.n, 1, 'the rows of the old table are kept');
  assert.equal(Number(db.prepare('SELECT COUNT(*) AS n FROM overhead_contributions').get()?.n), before, 'the new table keeps its rows');
  const lines = hintLines(db);
  assert.equal(lines.length, 3, lines.join('\n'));
  assert.match(lines.join('\n'), /Alte Spalte beiseite: users\.dauerhaft\|.*users\.dauerhaft_aside_\d{8}.*--drop-aside --data <Datenordner>.*löscht sie nicht selbst/);
  assert.match(lines.join('\n'), /Alte Spalte beiseite: users\.kennwort_stark/);
  assert.match(lines.join('\n'), /Alter Bestand beiseite: unkosten\|.*1 Zeile/);
  assert.equal(namesAsideList(db).length, 1);
  db.close();
});

test('R11 on the way back: a setting in the way is put aside, the status names it without its value', () => {
  const db = oldDb();
  namesMigrate(db);
  db.exec("INSERT OR REPLACE INTO settings (key, value) VALUES ('sicherung_stufen', 'alt-wert-geheim'), ('backup_levels', 'neu')");
  db.exec('BEGIN');
  const rules = { version: 5, tables: {}, columns: {}, settings: { 'sicherung_stufen': 'backup_levels' }, tableSince: {}, columnSince: {},
    settingSince: { 'sicherung_stufen': 5 } };
  stepsBack(db, 1, { rules });
  db.exec('COMMIT');
  const keys = db.prepare("SELECT key FROM settings WHERE key LIKE 'sicherung\\_stufen%' ESCAPE '\\'").all().map((r) => r.key);
  assert.deepEqual(keys, ['sicherung_stufen', `sicherung_stufen_aside_${TODAY}`], 'the new value took the old key, the old value waits aside');
  assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'sicherung_stufen'").get()?.value, 'neu');
  const lines = hintLines(db);
  const line = lines.find((l) => /Alte Einstellung beiseite: sicherung_stufen/.test(l));
  assert.ok(line && /--drop-aside/.test(line), lines.join('\n'));
  assert.ok(!lines.join('\n').includes('alt-wert-geheim'), 'the value never reaches the status');
  db.close();
});

test('only names that start with a known old name count as put aside (a stray column or key is left alone and never dropped)', () => {
  const db = oldDb();
  namesMigrate(db);
  db.exec(`ALTER TABLE users ADD COLUMN fremd_aside_${TODAY} INTEGER`);
  db.exec(`INSERT INTO settings (key, value) VALUES ('fremd_aside_${TODAY}', 'x')`);
  assert.deepEqual([asideColumns(db).length, asideSettings(db).length], [0, 0]);
  const done = asideDropMore(db);
  assert.deepEqual([done.columns, done.settings], [0, 0]);
  assert.ok(columns(db, 'users').includes(`fremd_aside_${TODAY}`), 'Gegenprobe: the stray column is still there');
  db.close();
});

test('--drop-aside drops put-aside columns and settings, names a column that SQLite cannot drop, and leaves everything else', () => {
  const db = oldDb();
  namesMigrate(db);
  db.exec(`ALTER TABLE users ADD COLUMN dauerhaft_aside_${TODAY} INTEGER; ALTER TABLE users ADD COLUMN kennwort_stark_aside_${TODAY}_2 INTEGER`);
  db.exec(`CREATE INDEX users_stark_aside ON users (kennwort_stark_aside_${TODAY}_2)`);
  db.exec(`INSERT INTO settings (key, value) VALUES ('sicherung_stufen_aside_${TODAY}', 'x')`);
  const users = db.prepare('SELECT id, name FROM users ORDER BY id').all();
  const done = asideDropMore(db);
  assert.deepEqual([done.columns, done.settings, done.failed], [1, 1, [`users.kennwort_stark_aside_${TODAY}_2`]]);
  assert.ok(!columns(db, 'users').includes(`dauerhaft_aside_${TODAY}`));
  assert.equal(db.prepare("SELECT 1 FROM settings WHERE key LIKE 'sicherung\\_stufen\\_aside%' ESCAPE '\\'").get(), undefined);
  assert.deepEqual(db.prepare('SELECT id, name FROM users ORDER BY id').all(), users, 'the real data is untouched');
  assert.ok(columns(db, 'users').includes('permanent') && columns(db, 'users').includes('password_strong'));
  db.close();
});
