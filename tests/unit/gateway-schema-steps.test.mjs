// j13-1: the gateway database gets every change after schema 6 through a step (gateway/lib/db-steps.js). The frozen files in tests/fixtures/schema are
// opened by the current code and compared with a new database: a column put into db-schema.js instead of a step turns this red.
// The framework itself is shown with a made-up step 7, so that it is proven before the first real one exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { BASE_SCHEMA, SCHEMA_VERSION } from '../../layerholm/gateway/lib/db-schema.js';
import { STEPS, addColumn, stepsBack } from '../../layerholm/gateway/lib/db-steps.js';
import { gatewayNamesBackFor } from '../../layerholm/gateway/legacy/data-names.js';
import { legacyCreate } from '../../layerholm/gateway/legacy/db-legacy.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { databaseFrom, missingIn, shapeOf, tablesOf } from './schema-shape.helpers.mjs';

const FROZEN = path.join(import.meta.dirname, '..', 'fixtures', 'schema');
/** Text of the frozen schema. @param {number} version @returns {string} */
const frozen = (version) => fs.readFileSync(path.join(FROZEN, `gateway-schema${version}.sql`), 'utf8');
/** Database file with the frozen schema. @param {number} version @returns {string} path */
function oldFile(version) {
  const file = path.join(tempDir('gw-steps-'), 'gateway.db');
  databaseFrom(file, frozen(version));
  return file;
}
/** Schema number. @param {DatabaseSync} db @returns {number} */
const versionOf = (db) => Number(db.prepare('PRAGMA user_version').get().user_version);
/** The released versions a file can come from. */
const RELEASED = Array.from({ length: Math.max(1, SCHEMA_VERSION - BASE_SCHEMA) }, (_, i) => BASE_SCHEMA + i);

test('the steps are numbered without a gap and end at SCHEMA_VERSION', () => {
  assert.deepEqual(STEPS.map((s) => s.version), Array.from({ length: SCHEMA_VERSION - BASE_SCHEMA }, (_, i) => BASE_SCHEMA + 1 + i));
});

for (const version of RELEASED) {
  test(`a schema ${version} file upgraded by openDb has the columns, indexes, defaults and keys of a new one`, () => {
    const upgraded = openDb(oldFile(version));
    const fresh = openDb(':memory:');
    assert.deepEqual(missingIn(shapeOf(fresh), shapeOf(upgraded)), [], 'a change of the schema needs a step in gateway/lib/db-steps.js');
    assert.deepEqual(tablesOf(upgraded), tablesOf(fresh));
    assert.equal(versionOf(upgraded), SCHEMA_VERSION);
    upgraded.close(); fresh.close();
  });
}

test('the comparison names a column that only a new database has', () => {
  const fresh = openDb(':memory:');
  const old = openDb(':memory:');
  fresh.exec('ALTER TABLE accounts ADD COLUMN nickname TEXT');
  assert.match(missingIn(shapeOf(fresh), shapeOf(old)).join(), /column accounts\.nickname.*missing/);
});

/** A step with a column and a table. @param {DatabaseSync} db @returns {void} */
function sevenRun(db) {
  addColumn(db, 'accounts', 'nickname', 'TEXT');
  db.exec('CREATE TABLE IF NOT EXISTS probe (id INTEGER PRIMARY KEY)');
}
/** A step that changes nothing. @returns {void} */
function nothing() {}
/** A made-up step 7. */
const SEVEN = [{ version: 7, run: sevenRun }];
const ADD = "INSERT INTO accounts (id, name, name_lower, pass_hash, created_at) VALUES ('k1', 'Anna', 'anna', 'h', 1)";

test('a new step reaches an old file and a new one; the data stays', () => {
  const file = oldFile(BASE_SCHEMA);
  const before = new DatabaseSync(file); before.exec(ADD); before.close();
  const upgraded = openDb(file, { steps: SEVEN });
  const fresh = openDb(':memory:', { steps: SEVEN });
  assert.deepEqual(missingIn(shapeOf(fresh), shapeOf(upgraded)), []);
  assert.deepEqual([versionOf(upgraded), versionOf(fresh)], [7, 7]);
  assert.equal(upgraded.prepare('SELECT name, nickname FROM accounts').get().name, 'Anna');
  upgraded.close();
  assert.throws(() => openDb(file), /Schema 7, dieser Gast-Zugang kennt nur 6/, 'a gateway without the step refuses the file and keeps it');
  assert.ok(fs.existsSync(file));
});

test('a failing step changes nothing', () => {
  const file = oldFile(BASE_SCHEMA);
  /** Adds the column, then fails. @param {DatabaseSync} db @returns {void} */
  function failing(db) { addColumn(db, 'accounts', 'nickname', 'TEXT'); throw new Error('boom'); }
  const broken = [{ version: 7, run: failing }];
  assert.throws(() => openDb(file, { steps: broken }), /boom/);
  const db = new DatabaseSync(file);
  assert.equal(versionOf(db), BASE_SCHEMA);
  assert.ok(!shapeOf(db).has('column accounts.nickname'));
  db.close();
});

test('way back to a gateway with schema 6: the number goes down, data and column stay, the next update runs again', () => {
  const file = oldFile(BASE_SCHEMA);
  const seven = openDb(file, { steps: SEVEN }); seven.exec(ADD); seven.close();
  const previous = tempDir('gw-prev-');
  fs.mkdirSync(path.join(previous, 'lib'));
  fs.writeFileSync(path.join(previous, 'lib', 'db-schema.js'), 'export const SCHEMA_VERSION = 6;\nexport const VALUES_VERSION = 3;\n');
  gatewayNamesBackFor(path.dirname(file), previous);
  const old = openDb(file);
  assert.equal(versionOf(old), BASE_SCHEMA);
  assert.equal(old.prepare('SELECT name FROM accounts').get().name, 'Anna', 'English names, nothing converted');
  old.close();
  const again = openDb(file, { steps: SEVEN });
  assert.equal(versionOf(again), 7, 'the step is repeatable');
  again.close();
});

test('way back undoes a step that says how, newest first; a file that is low enough or missing is left alone', () => {
  const file = oldFile(BASE_SCHEMA);
  const order = [];
  const steps = [7, 8].map((version) => ({ version, run: nothing, back: () => order.push(version) }));
  openDb(file, { steps }).close();
  assert.equal(stepsBack(file, 6, { steps }), true);
  assert.deepEqual(order, [8, 7]);
  assert.equal(stepsBack(file, 6, { steps }), false);
  const missing = path.join(tempDir('gw-none-'), 'gateway.db');
  assert.equal(stepsBack(missing, 6, { steps }), false);
  assert.ok(!fs.existsSync(missing), 'no empty database appears');
});

test('a file with the German names is converted to schema 6 and then gets the step', () => {
  const file = path.join(tempDir('gw-german-'), 'gateway.db');
  const db = new DatabaseSync(file);
  legacyCreate(db);
  db.exec('PRAGMA user_version = 5');
  db.close();
  const upgraded = openDb(file, { steps: SEVEN });
  assert.equal(versionOf(upgraded), 7);
  assert.ok(shapeOf(upgraded).has('column accounts.nickname'));
  upgraded.close();
});
