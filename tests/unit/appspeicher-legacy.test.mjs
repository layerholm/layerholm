// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Unit test (appspeicher): label download fields lage/passung of the compartment label are aliased, kinds of the cleanup keep their old spelling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldAliasBegin } from '../../layerholm/lib/http/field-aliases.js';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { NAMES_VERSION, SETTING_SINCE, namesMigrate, namesMigrationNeeded } from '../../layerholm/lib/db/names-migration.js';
import { valuesBackPlan, valuesBackRun } from '../../layerholm/lib/db/names-rollback.js';
import { DB_NAME } from '../../layerholm/lib/db/database-name.js';
import { UPDATE_CHECK_SINCE } from '../../layerholm/lib/db/values-json.js';
import { KINDS } from '../../layerholm/lib/core/cleanup.js';
import { tempDir } from '../../tools/temp-run.mjs';

const OLD_PLACEMENT = 'lage', OLD_FIT = 'passung';

test('compartment label: query fields lage and passung become placement and fit_class, the new one wins', () => {
  const url = new URL(`http://x/api/labels/compartment.3mf?mount=stange&${OLD_FIT}=B&${OLD_PLACEMENT}=mittig`);
  fieldAliasBegin({}, 'GET', ['labels', 'compartment.3mf'], url);
  assert.equal(url.searchParams.get('fit_class'), 'B');
  assert.equal(url.searchParams.get('placement'), 'mittig');
  assert.equal(url.searchParams.has(OLD_FIT) || url.searchParams.has(OLD_PLACEMENT), false);
  const both = new URL(`http://x/api/labels/compartment.3mf?${OLD_FIT}=B&fit_class=C`);
  fieldAliasBegin({}, 'GET', ['labels', 'compartment.3mf'], both);
  assert.equal(both.searchParams.get('fit_class'), 'C');
});

test('cleanup kinds are English keys that equal the folder keys', () => {
  assert.deepEqual(KINDS.map((kind) => kind.key), ['timelapse', 'photos', 'archive', 'printfiles', 'queue', 'backups']);
});

const OLD_KEY = 'update_stand';
const OLD_TEXT = '{"geprueft_ms":1766000000000,"geprueft":"2026-12-17T20:53:20.000Z","fehler":"","tag":"v2026.12.17","url":"u","setup":""}';
const NEW_FIELDS = ['checked_ms', 'checked_at', 'error', 'tag', 'url', 'setup'];
/**
 * A database with one setting.
 * @param {string} key
 * @param {string} value
 * @returns {DatabaseSync}
 */
function dbWith(key, value) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  db.prepare('INSERT INTO settings VALUES (?, ?)').run(key, value);
  return db;
}
/**
 * Log sink of the way-back tool.
 * @returns {void}
 */
function silent() {
  // the lines are not needed here
}
/**
 * All settings of a database.
 * @param {DatabaseSync} db
 * @returns {Record<string, string>}
 */
function rows(db) {
  return Object.fromEntries(/** @type {{ key: string, value: string }[]} */ (db.prepare('SELECT key, value FROM settings').all()).map((r) => [r.key, r.value]));
}

test('update check: version 12 renames the setting and its fields, a second run changes nothing', () => {
  assert.ok(NAMES_VERSION >= 12 && UPDATE_CHECK_SINCE === 12 && SETTING_SINCE[OLD_KEY] === 12);
  const db = dbWith(OLD_KEY, OLD_TEXT);
  assert.equal(namesMigrationNeeded(db), true);
  namesMigrate(db);
  const now = rows(db);
  assert.deepEqual(Object.keys(now), ['update_state']);
  assert.deepEqual(Object.keys(JSON.parse(now['update_state'])), NEW_FIELDS);
  assert.equal(JSON.parse(now['update_state']).checked_at, '2026-12-17T20:53:20.000Z');
  namesMigrate(db);
  assert.deepEqual(rows(db), now);
  db.close();
});

test('update check: way back to version 11 restores key and fields, version 12 asks for nothing; unreadable text stays', async () => {
  const folder = tempDir('lh-app-');
  try {
    const db = dbWith(OLD_KEY, OLD_TEXT);
    namesMigrate(db);
    const data = path.join(folder, 'data');
    fs.mkdirSync(path.join(data, 'backups'), { recursive: true });
    const file = path.join(data, DB_NAME);
    const disk = new DatabaseSync(file);
    disk.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    for (const [k, v] of Object.entries(rows(db))) disk.prepare('INSERT INTO settings VALUES (?, ?)').run(k, v);
    disk.exec('PRAGMA user_version = ' + NAMES_VERSION);
    disk.close(); db.close();
    assert.equal(valuesBackPlan({ dataDir: data, namesVersion: 12 }).needed, false);
    assert.equal(valuesBackPlan({ dataDir: data, namesVersion: 11 }).needed, true);
    assert.equal((await valuesBackRun({ dataDir: data, namesVersion: 11, log: silent })).done, true);
    const back = new DatabaseSync(file, { readOnly: true });
    assert.deepEqual(rows(back), { [OLD_KEY]: OLD_TEXT });
    back.close();
    const broken = dbWith(OLD_KEY, '{kaputt');
    namesMigrate(broken);
    assert.deepEqual(rows(broken), { update_state: '{kaputt' });
    broken.close();
  } finally { try { fs.rmSync(folder, { recursive: true, force: true }); } catch { /* the temp folder of the test: Windows may hold the file a moment */ } }
});
