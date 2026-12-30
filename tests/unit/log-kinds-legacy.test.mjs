// german-all: allow legacy names (old German kinds, hint keys and stored words that the migration moves to English and back)
// Package logarten: the kinds of the deletion queue and the deletion log of the app (gateway_deletion.kind, gateway_deletion_log.kind) and the hint keys of the
// gateway (quota.key of kind hint) are English words. App: moves with the names step (NAMES_VERSION 11), a second run changes nothing, the way back to the
// version before (NAMES_VERSION 10) writes the German kinds again, a version that knows them keeps them, the status counts old and new words.
// Gateway: German hint keys move at the start, counters of both keys are added, `--names-back-for` writes the German keys for a previous gateway without VALUES_VERSION.
// Counter-checks (run by hand, reported): without the two entries in VALUE_RENAMES the first two tests are red; without the call in db.js the last test is red;
// without the English key in hints.js the hint test is red.
// Run: node --test tests/unit/log-kinds-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { namesMigrate, NAMES_VERSION } from '../../layerholm/lib/db/names-migration.js';
import { VALUE_RENAMES, valuesMigrationNeeded, valuesRename, oldValue, newValue } from '../../layerholm/lib/db/values-migration.js';
import { HINT_KEYS, hintKeysMove, valuesForward, valuesBack } from '../../layerholm/gateway/legacy/db-values.js';
import { hintKeysOld } from './hint-keys.helpers.mjs';
import { VALUES_VERSION } from '../../layerholm/gateway/lib/db-schema.js';
import { gatewayNamesBackFor, previousValues } from '../../layerholm/gateway/legacy/data-names.js';
import { createHints } from '../../layerholm/gateway/lib/hints.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** The kinds of the deletion queue and log: [German word of the previous version, English word] */
const KIND_PAIRS = [['admin', 'admin'], ['admin_konto', 'admin_account'], ['selbst', 'self'], ['abgelaufen', 'expired'], ['liste', 'list'], ['verwaist', 'orphaned'],
  ['app_gaeste', 'app_guests'], ['alte_wuensche', 'old_wishes']];
const KNOWN_BEFORE = 10;

/**
 * App database with both tables and one row per old kind (and one word that is no kind).
 * @returns {DatabaseSync}
 */
function appDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE gateway_deletion (ext_id INTEGER PRIMARY KEY, kind TEXT NOT NULL, app_part INTEGER NOT NULL DEFAULT 1, since TEXT NOT NULL DEFAULT 'x');
    CREATE TABLE gateway_deletion_log (id INTEGER PRIMARY KEY AUTOINCREMENT, time TEXT NOT NULL DEFAULT 'x', kind TEXT NOT NULL, account_no INTEGER NOT NULL DEFAULT 0);`);
  let n = 1;
  for (const kind of [...KIND_PAIRS.map((p) => p[0]), 'mystery']) {
    db.prepare('INSERT INTO gateway_deletion (ext_id, kind) VALUES (?, ?)').run(n++, kind);
    db.prepare('INSERT INTO gateway_deletion_log (kind) VALUES (?)').run(kind);
  }
  return db;
}

/**
 * The kinds of a table in the order of the rows.
 * @param {DatabaseSync} db
 * @param {string} table
 * @returns {string[]}
 */
function kindsOf(db, table) {
  return db.prepare(`SELECT kind FROM ${table} ORDER BY rowid`).all().map((r) => String(r.kind));
}

test('the names step moves both tables to the English kinds, a second run changes nothing, other words stay', () => {
  const db = appDb();
  assert.equal(valuesMigrationNeeded(db), true, 'the status sees the old words');
  namesMigrate(db);
  const expected = [...KIND_PAIRS.map((p) => p[1]), 'mystery'];
  assert.deepEqual(kindsOf(db, 'gateway_deletion'), expected);
  assert.deepEqual(kindsOf(db, 'gateway_deletion_log'), expected);
  assert.equal(valuesMigrationNeeded(db), false, 'nothing old is left');
  assert.equal(Number(db.prepare('PRAGMA user_version').get()?.user_version), NAMES_VERSION);
  assert.ok(NAMES_VERSION >= 11);
  const again = namesMigrate(db);
  assert.equal(again.values, 0, 'a second run changes nothing');
});

test('the way back: a version with NAMES_VERSION 10 gets the German kinds, a version with 11 keeps the English ones; the status counts the new words', () => {
  const db = appDb();
  namesMigrate(db);
  assert.equal(valuesMigrationNeeded(db, true, KNOWN_BEFORE), true, 'the version before reads only the German kinds: the new words count');
  assert.equal(valuesMigrationNeeded(db, true, NAMES_VERSION), false, 'a version that knows them needs no way back');
  db.exec('BEGIN');
  valuesRename(db, () => {}, true, NAMES_VERSION);
  assert.equal(kindsOf(db, 'gateway_deletion_log')[2], 'self', 'known = 11: nothing goes back');
  assert.equal(valuesRename(db, () => {}, true, KNOWN_BEFORE) > 0, true);
  db.exec('COMMIT');
  assert.deepEqual(kindsOf(db, 'gateway_deletion'), [...KIND_PAIRS.map((p) => p[0]), 'mystery']);
  assert.deepEqual(kindsOf(db, 'gateway_deletion_log'), [...KIND_PAIRS.map((p) => p[0]), 'mystery']);
  assert.equal(oldValue('gateway_deletion_log', 'kind', 'self', KNOWN_BEFORE), 'selbst', 'rows that go into a copy for the version before');
  assert.equal(oldValue('gateway_deletion_log', 'kind', 'self', NAMES_VERSION), 'self');
  assert.equal(newValue('gateway_deletion', 'kind', 'abgelaufen'), 'expired', 'rows of an old backup or trash entry');
});

/**
 * Gateway database (English schema) with hint counters under the German keys.
 * @returns {DatabaseSync}
 */
function gatewayDb() {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE quota (kind TEXT NOT NULL, key TEXT NOT NULL, day TEXT NOT NULL, value INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (kind, key, day))");
  const put = db.prepare('INSERT INTO quota (kind, key, day, value) VALUES (?, ?, ?, ?)');
  for (const [i, pair] of HINT_KEYS.entries()) put.run('hint', pair[0], '2026-12-18', i + 1);
  put.run('hint', 'virus', '2026-12-18', 7);
  put.run('upload_wish', 'bremse', '2026-12-18', 9);
  return db;
}
/**
 * The rows of the table quota as text.
 * @param {DatabaseSync} db
 * @returns {string[]} sorted "kind:key=value"
 */
function quotaRows(db) {
  return db.prepare('SELECT kind, key, value FROM quota').all().map((r) => `${r.kind}:${r.key}=${r.value}`).sort();
}

test('gateway: German hint keys move at the start, only kind hint, idempotent, and back', () => {
  const db = gatewayDb();
  assert.equal(hintKeysOld(db), 4, 'the status counts the old keys');
  assert.equal(valuesForward(db), 4);
  assert.deepEqual(quotaRows(db), ['hint:heavy_fetch=4', 'hint:scan_error=2', 'hint:throttle=1', 'hint:throttle_account=3', 'hint:virus=7', 'upload_wish:bremse=9']);
  assert.equal(hintKeysOld(db), 0);
  assert.equal(valuesForward(db), 0, 'a second start changes nothing');
  assert.equal(hintKeysMove(db, false), 4);
  assert.equal(hintKeysOld(db, true), 0);
  assert.deepEqual(quotaRows(db), ['hint:bremse=1', 'hint:bremse_konto=3', 'hint:scan_fehler=2', 'hint:viel_abruf=4', 'hint:virus=7', 'upload_wish:bremse=9']);
});

test('gateway: a counter of the same day under both keys is added up (the previous gateway wrote one after the way back)', () => {
  const db = gatewayDb();
  db.prepare("INSERT INTO quota (kind, key, day, value) VALUES ('hint', 'throttle', '2026-12-18', 10)").run();
  db.prepare("INSERT INTO quota (kind, key, day, value) VALUES ('hint', 'bremse', '2026-12-17', 5)").run();
  valuesForward(db);
  const sum = db.prepare("SELECT key, day, value FROM quota WHERE kind = 'hint' AND key = 'throttle' ORDER BY day").all().map((r) => `${r.day}=${r.value}`);
  assert.deepEqual(sum, ['2026-12-17=5', '2026-12-18=11']);
  assert.equal(hintKeysOld(db), 0);
});

test('gateway: hints.js counts under the English key and reads it', () => {
  const db = openDb(':memory:');
  const hints = createHints({ db, nowSec: () => 1766059200 });
  hints.tally('scan_error');
  hints.tally('scan_error');
  hints.tally('throttle');
  assert.deepEqual(db.prepare("SELECT key, value FROM quota WHERE kind = 'hint' ORDER BY key").all().map((r) => `${r.key}=${r.value}`), ['scan_error=2', 'throttle=1']);
  assert.equal(hints.current().scan_error, 2);
  db.close();
});

/**
 * A program folder of a gateway with a db-schema.js.
 * @param {string} dir
 * @param {string} name
 * @param {string} schemaText
 * @returns {string}
 */
function program(dir, name, schemaText) {
  const p = path.join(dir, name);
  fs.mkdirSync(path.join(p, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(p, 'lib', 'db-schema.js'), schemaText);
  return p;
}

/**
 * Write a gateway file with one hint counter under the English key.
 * @param {string} file
 * @returns {void}
 */
function makeFile(file) {
  fs.rmSync(file, { force: true });
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE quota (kind TEXT NOT NULL, key TEXT NOT NULL, day TEXT NOT NULL, value INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (kind, key, day))');
  db.exec("INSERT INTO quota VALUES ('hint', 'scan_error', 'd', 3)");
  db.close();
}

/**
 * The keys of the counters in a file.
 * @param {string} file
 * @returns {unknown[]}
 */
function keysOf(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return db.prepare('SELECT key FROM quota').all().map((r) => r.key); } finally { db.close(); }
}

test('gateway: the way back writes the German keys for a previous gateway without VALUES_VERSION, and leaves them for one that knows it (Gegenprobe)', () => {
  const dir = tempDir('logarten-back-');
  const oldProg = program(dir, 'old', 'export const SCHEMA_VERSION = 6;\n');
  const newProg = program(dir, 'new', `export const SCHEMA_VERSION = 6;\nexport const VALUES_VERSION = ${VALUES_VERSION};\n`);
  assert.equal(previousValues(oldProg), 0);
  assert.equal(previousValues(newProg), VALUES_VERSION);
  const data = path.join(dir, 'data');
  fs.mkdirSync(data);
  const file = path.join(data, 'gateway.db');
  makeFile(file);
  gatewayNamesBackFor(data, newProg);
  assert.deepEqual(keysOf(file), ['scan_error'], 'a previous gateway that knows the English keys: nothing changes');
  gatewayNamesBackFor(data, oldProg);
  assert.deepEqual(keysOf(file), ['scan_fehler'], 'a previous gateway before logarten reads the German key');
  assert.equal(valuesBack(file), 0, 'a second run does nothing');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('gateway: openDb moves the German hint keys of a file at the start (Gegenprobe: without the call in db.js the keys stay German)', () => {
  const file = path.join(tempDir('logarten-open-'), 'gateway.db');
  const first = openDb(file);
  first.prepare("INSERT INTO quota (kind, key, day, value) VALUES ('hint', 'bremse', '2026-12-18', 2)").run();
  first.close();
  const second = openDb(file);
  const keys = second.prepare("SELECT key FROM quota WHERE kind = 'hint'").all().map((r) => r.key);
  second.close();
  assert.deepEqual(keys, ['throttle']);
});
