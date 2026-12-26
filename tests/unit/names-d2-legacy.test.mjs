// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// D2 (field names, wave 2): twelve stock columns get English names (NAMES_VERSION 6): customers.kundenart, hotends.platz/platz_fach/wechsler/vermisst,
// locations.materialien/nur_status/nur_zubehoer, printers.kamera_url, purchase_receipt_devices.beleg_id/inklusive, spools.wiegen_g.
// Parts: the names and their SINCE steps, the move of an old database with all twelve columns filled (also through setupSchema: no empty second column, R2),
// the stored values that hang on a renamed column (VALUE_RENAMES is keyed by the new name), the way back by steps (version 5, and the old words on
// the way to a version before E1b3), the old trash entry, the creation texts and the LIESMICH list of the export.
// The full way back against the real previous version: tests/rollback-d2-real-old-test.mjs.
// Counter-checks are named in each test (what has to be red without the change). Run: node --test tests/unit/names-d2-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { NAMES_VERSION, COLUMN_RENAMES, COLUMN_SINCE, oldColumnName, newColumnName } from '../../layerholm/lib/db/names-migration.js';
import { stepsBack, stepsBackList } from '../../layerholm/lib/db/names-steps.js';
import { VALUE_RENAMES, valuesRename, newValue, oldValue } from '../../layerholm/lib/db/values-migration.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { renamedLines } from '../../layerholm/lib/backup/data-export.js';
import { d2Names } from '../legacy/d2-columns.mjs';
import { put } from '../legacy/old-commit.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');
const SCHEMA = path.join(import.meta.dirname, '..', '..', 'layerholm', 'lib', 'db', 'schema.js');

/** The twelve columns: table (new name) → old name → new name */
const D2 = Object.freeze(d2Names());

/**
 * Copy of the old fixture (user_version 0, old table and column names) with every one of the twelve columns filled, old German values included.
 * @returns {DatabaseSync}
 */
function oldDb() {
  const file = path.join(tempDir('lh-d2-'), 'layerholm.db');
  fs.copyFileSync(FIXTURE, file);
  const db = new DatabaseSync(file);
  put(db, 'customers', { name: 'Musterverein', kundenart: 'verein' });
  put(db, 'hotends', { name: 'Hotend A', platz: 1, wechsler: 1, platz_fach: 3, vermisst: 'offen' });
  put(db, 'locations', { name: 'Box PLA', materialien: 'PLA, PETG', nur_status: 'angebrochen', nur_zubehoer: 0 });
  put(db, 'locations', { name: 'Schublade', materialien: '', nur_status: '', nur_zubehoer: 1 });
  db.prepare('UPDATE printers SET kamera_url = ?').run('http://192.0.2.50/snap');
  put(db, 'spools', { material: 'PLA', color: 'rot', wiegen_g: 42.5 });
  db.prepare('UPDATE kaufbeleg_geraete SET beleg_id = 7, inklusive = 1');
  return db;
}

/**
 * Column names of a table.
 * @param {DatabaseSync} db database
 * @param {string} table table
 * @returns {string[]}
 */
const columns = (db, table) => db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => String(c.name));

/**
 * The twelve columns as text, rows in id order (the same under old and new names), for a checksum.
 * @param {DatabaseSync} db database
 * @param {boolean} fresh new column names
 * @param {boolean} [oldTable] the receipt links still sit in the old table (before the move)
 * @returns {string}
 */
function twelve(db, fresh, oldTable = false) {
  /** Column name in the wanted spelling. @type {(table: string, old: string) => string} */
  const name = (table, old) => (fresh ? D2[table][old] : old);
  const out = [];
  for (const [table, map] of Object.entries(D2)) {
    const cols = Object.keys(map).map((o) => `"${name(table, o)}"`).join(', ');
    const from = oldTable && table === 'purchase_receipt_devices' ? 'kaufbeleg_geraete' : table;
    out.push(JSON.stringify(db.prepare(`SELECT ${cols} FROM "${from}" ORDER BY ${table === 'purchase_receipt_devices' ? 'rowid' : 'id'}`).all().map((r) => Object.values(r))));
  }
  return out.join('\n');
}

test('the twelve names are in the rename tables and carry NAMES_VERSION 6 (Gegenprobe: an entry without SINCE would count from version 1)', () => {
  assert.ok(NAMES_VERSION >= 6);
  let n = 0;
  for (const [table, map] of Object.entries(D2)) {
    for (const [old, now] of Object.entries(map)) {
      n++;
      assert.equal(/** @type {any} */ (COLUMN_RENAMES)[table][old], now, `${table}.${old}`);
      assert.equal(/** @type {any} */ (COLUMN_SINCE)[table][old], 6, `${table}.${old} since 6`);
      assert.equal(oldColumnName(table, now), old);
      assert.equal(newColumnName(table, old), now);
    }
  }
  assert.equal(n, 12);
});

test('an old database with all twelve columns filled moves and holds the same rows; the second run and setupSchema leave no empty old column (R2)', () => {
  const db = oldDb();
  const before = twelve(db, false, true);
  assert.ok(before.includes('verein') && before.includes('offen') && before.includes('42.5') && before.includes('http://192.0.2.50/snap'), 'the fixture is filled');
  setupSchema(db); // what the server does at start: the move first, then the creation texts
  for (const [table, map] of Object.entries(D2)) {
    for (const [old, now] of Object.entries(map)) {
      assert.ok(columns(db, table).includes(now), `${table}.${now} exists`);
      assert.ok(!columns(db, table).includes(old), `${table}.${old} is gone and not made again by a creation text`);
    }
  }
  const after = twelve(db, true);
  // three columns hold stored words that move with the column ('kundenart' 'verein' → club, 'nur_status' 'angebrochen' → opened, 'missing' 'offen' → open): the rest is byte-equal
  assert.equal(after, before.replace('"verein"', '"club"')
    .replace('"angebrochen"', '"opened"').replace('"offen"', '"open"'), 'same rows, the words of the three columns in English');
  const second = twelve(db, true);
  setupSchema(db);
  assert.equal(twelve(db, true), second, 'the second start changes nothing');
  assert.equal(Number(db.prepare('PRAGMA user_version').get()?.user_version), NAMES_VERSION);
  db.close();
});

// source guard: forbidden pattern: the creation statements in schema.js name no old column
test('the creation texts use the new names (Gegenprobe: with one old name in schema.js the test above sees an empty second column)', () => {
  const text = [SCHEMA, SCHEMA.replace(/schema\.js$/, 'schema-tables.js')].map((f) => fs.readFileSync(f, 'utf8')).join();
  for (const old of Object.values(D2).flatMap((m) => Object.keys(m))) assert.ok(!new RegExp(`\\b${old}\\b`).test(text), `schema.js still names ${old}`);
});

test('VALUE_RENAMES is keyed by the new column names and moves the stored words with the column (Gegenprobe: a key under the old name moves nothing)', () => {
  assert.deepEqual(Object.keys(VALUE_RENAMES.customers), ['customer_type']);
  assert.deepEqual(Object.keys(VALUE_RENAMES.locations), ['only_status']);
  assert.equal(newValue('customers', 'customer_type', 'firma'), 'company');
  assert.equal(newValue('locations', 'only_status', 'refill_neu'), 'refill_new');
  assert.equal(oldValue('customers', 'customer_type', 'company'), 'firma');
  assert.equal(newValue('customers', 'kundenart', 'firma'), 'firma', 'Gegenprobe: under the old column name no word moves');
  const db = oldDb();
  db.exec("UPDATE locations SET nur_status = 'probe' WHERE name = 'Schublade'");
  setupSchema(db);
  assert.equal(db.prepare("SELECT customer_type AS v FROM customers WHERE name = 'Musterverein'").get()?.v, 'club');
  assert.equal(db.prepare("SELECT only_status AS v FROM locations WHERE name = 'Box PLA'").get()?.v, 'opened');
  assert.equal(db.prepare("SELECT only_status AS v FROM locations WHERE name = 'Schublade'").get()?.v, 'sample');
  db.close();
});

test('the way back: to version 5 the twelve columns get their old names and the same rows, to version 6 nothing (Gegenprobe: without SINCE the list is empty)', () => {
  const db = oldDb();
  setupSchema(db);
  const rows = twelve(db, true);
  assert.deepEqual(stepsBackList(db, 6).filter((s) => D2[s.table]?.[s.to] === s.from), [], 'version 6 knows them');
  const steps = stepsBackList(db, 5).filter((s) => s.kind === 'column' && D2[s.table]?.[s.to] === s.from).map((s) => `${s.table}.${s.from}→${s.to}`).sort();
  const expected = Object.entries(D2).flatMap(([t, m]) => Object.entries(m).map(([old, now]) => `${t}.${now}→${old}`)).sort();
  assert.deepEqual(steps, expected);
  const noSince = /** @type {any} */ ({ version: 6, tables: {}, columns: COLUMN_RENAMES, settings: {}, tableSince: {}, columnSince: {}, settingSince: {} });
  assert.deepEqual(stepsBackList(db, 5, noSince), [],
    'Gegenprobe: without the SINCE entries the way back would see nothing to do');
  db.exec('BEGIN');
  stepsBack(db, 5);
  db.exec('COMMIT');
  for (const [table, map] of Object.entries(D2)) for (const [old, now] of Object.entries(map)) {
    assert.ok(columns(db, table).includes(old) && !columns(db, table).includes(now), `${table}.${old} is back`);
  }
  assert.equal(twelve(db, false), rows.replace('"club"', '"club"'), 'same rows under the old names (the words stay English: version 5 reads them)');
  assert.deepEqual(stepsBackList(db, 5), [], 'a second run finds nothing');
  // the triggers and the index follow the rename: the previous version finds them as it left them
  const triggers = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND (sql LIKE '%wiegen_g%' OR sql LIKE '%nur_zubehoer%')").all();
  assert.ok(triggers.length >= 2, 'the triggers on spools.weigh_g and locations.only_accessories name the old columns again');
  db.close();
});

test('the way back to a version before the English words turns the stored words back first, then the names (Gegenprobe: names first leaves the words English)', () => {
  const db = oldDb();
  setupSchema(db);
  db.exec('BEGIN');
  valuesRename(db, () => undefined, true, 1);
  stepsBack(db, 1);
  db.exec('COMMIT');
  assert.equal(db.prepare("SELECT kundenart AS v FROM customers WHERE name = 'Musterverein'").get()?.v, 'verein');
  assert.equal(db.prepare("SELECT nur_status AS v FROM locations WHERE name = 'Box PLA'").get()?.v, 'angebrochen');
  db.close();
  const wrong = oldDb();
  setupSchema(wrong);
  wrong.exec('BEGIN');
  stepsBack(wrong, 1);
  valuesRename(wrong, () => undefined, true, 1);
  wrong.exec('COMMIT');
  assert.equal(wrong.prepare("SELECT kundenart AS v FROM customers WHERE name = 'Musterverein'").get()?.v, 'club',
    'Gegenprobe: renamed first, the words are not found under the new key');
  wrong.close();
});

test('export: the LIESMICH lists all twelve columns alt → neu without further upkeep', () => {
  const lines = renamedLines();
  for (const [table, map] of Object.entries(D2)) {
    for (const [old, now] of Object.entries(map)) {
      assert.ok(lines.some((l) => l.includes(`(Tabelle ${table})`) || l.includes(`Blatt ${table}:`)), `${table} appears`);
      assert.ok(lines.some((l) => l.endsWith(`Spalte ${old} → ${now}`)), `${table}.${old} → ${now} is listed`);
    }
  }
});
