// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// E1e: the feature keys of ui.features go English. One table (lib/core/feature-names.js); the stored choices move at the update (values-json.js, version 4),
// the way back puts the old keys again (names-rollback.js --values-back, the step that runs on every rollback); the gateway sync never carries the keys.
// The real previous version: tests/rollback-feature-keys-real-old-test.mjs; the API: tests/feature-keys-api-legacy-test.mjs.
// Run: node --test tests/unit/feature-names-legacy.test.mjs
import test from 'node:test';
import { keysToWire9 } from '../../layerholm/shared/sync-names.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { FEATURES } from '../../layerholm/lib/core/features.js';
import { FEATURE_RENAMES, FEATURE_OLD, FEATURE_KEY_RE, featureKeyNew, featureKeyOld, featuresMapped } from '../../layerholm/lib/core/feature-names.js';
import { NAMES_VERSION, namesMigrate, namesMigrationNeeded } from '../../layerholm/lib/db/names-migration.js';
import { valuesBackPlan, valuesBackRun } from '../../layerholm/lib/db/names-rollback.js';
import { createFeaturesSend } from '../../layerholm/lib/gateway/gateway-features.js';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * Log sink that swallows every line (the tool logs to the console).
 * @returns {void}
 */
function quiet() { /* silent */ }

/**
 * Data folder with a database of version 3 (English names and values) holding the setting `ui`.
 * @param {unknown} ui stored value of `ui`
 * @returns {{ dataDir: string, file: string }}
 */
function folderWith(ui) {
  const dataDir = tempDir('lh-fk-');
  const file = path.join(dataDir, 'layerholm.db');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA user_version = 3');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  db.exec('CREATE TABLE trash (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, kind TEXT NOT NULL, label TEXT, data TEXT NOT NULL)');
  db.prepare("INSERT INTO settings (key, value) VALUES ('ui', ?)").run(typeof ui === 'string' ? ui : JSON.stringify(ui));
  db.close();
  return { dataDir, file };
}

/**
 * The stored `ui`.
 * @param {string} file database
 * @returns {{ ui: any, version: number }}
 */
function stored(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const value = db.prepare("SELECT value FROM settings WHERE key = 'ui'").get()?.value;
    return { ui: JSON.parse(String(value)), version: Number(db.prepare('PRAGMA user_version').get().user_version) };
  } finally { db.close(); }
}

/**
 * Previous version as a folder with the given NAMES_VERSION.
 * @param {number} version names version
 * @returns {string}
 */
function previous(version) {
  const dir = tempDir('lh-fk-prev-');
  fs.mkdirSync(path.join(dir, 'lib', 'db'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lib', 'db', 'names-migration.js'), `export const NAMES_VERSION = ${version};\n`);
  return dir;
}

test('table: every key of the list is English, nothing is listed twice, no new name is an old name', () => {
  const olds = Object.keys(FEATURE_RENAMES);
  const news = Object.values(FEATURE_RENAMES);
  assert.equal(new Set(news).size, news.length, 'two old keys must not share a new one');
  assert.deepEqual(news.filter((n) => olds.includes(n)), [], 'a new name that is an old key would be mapped twice');
  for (const key of [...olds, ...news]) assert.match(key, FEATURE_KEY_RE, key);
  assert.equal(Object.keys(FEATURE_OLD).length, olds.length, 'the reverse table has every entry');
  assert.equal(featureKeyOld(featureKeyNew('inventur')), 'inventur');
  assert.equal(featureKeyNew('raise3d'), 'raise3d', 'keys that were English stay');
});

test('FEATURES carries only new keys, and every key stays valid for the API', () => {
  for (const f of FEATURES) {
    assert.ok(!Object.hasOwn(FEATURE_RENAMES, f.key), `${f.key} is still an old key`);
    assert.match(f.key, FEATURE_KEY_RE, f.key);
    for (const need of f.needs ?? []) assert.ok(!Object.hasOwn(FEATURE_RENAMES, need), `${f.key} needs the old key ${need}`);
  }
  assert.ok(FEATURES.some((f) => f.key === 'raise3d'), 'raise3d has a digit and must be accepted');
});

test('featuresMapped: values stay; on the way forward the new key wins, on the way back the key that moves', () => {
  assert.deepEqual(featuresMapped({ wuensche: true, qr: false }, featureKeyNew), { wishes: true, qr: false });
  assert.equal(featuresMapped({ wuensche: true, wishes: false }, featureKeyNew).wishes, false, 'both present: the new one wins');
  assert.equal(featuresMapped({ wuensche: true, wishes: false }, featureKeyOld, true).wuensche, false, 'back: the running version’s entry wins');
});

test('update: old keys become new, values and the other fields of ui stay, a second run does nothing', () => {
  const { dataDir, file } = folderWith({ gfx: 'a', emoji: true, features: { wuensche: true, waage: false, raise3d: true, qr: true } });
  const db = new DatabaseSync(file);
  assert.equal(namesMigrationNeeded(db), true, 'decided by the data');
  namesMigrate(db);
  assert.equal(namesMigrationNeeded(db), false);
  db.close();
  const now = stored(file);
  assert.deepEqual(now.ui, { gfx: 'a', emoji: true, features: { wishes: true, scale: false, raise3d: true, qr: true } });
  assert.equal(now.version, NAMES_VERSION);
  const db2 = new DatabaseSync(file);
  namesMigrate(db2);
  db2.close();
  assert.deepEqual(stored(file).ui, now.ui);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('update: old and new key in the database together, the new one wins and nothing else is lost', () => {
  const { dataDir, file } = folderWith({ features: { wuensche: true, wishes: false, inventur: true } });
  const db = new DatabaseSync(file);
  namesMigrate(db);
  db.close();
  assert.deepEqual(stored(file).ui.features, { wishes: false, stocktake: true });
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('update: a ui without features, with unreadable text or with another shape is left alone', () => {
  for (const ui of [{ gfx: 'a' }, 'kein json', { features: 'text' }, { features: [1, 2] }]) {
    const { dataDir, file } = folderWith(ui);
    const db = new DatabaseSync(file);
    namesMigrate(db);
    db.close();
    const db2 = new DatabaseSync(file, { readOnly: true });
    const text = String(db2.prepare("SELECT value FROM settings WHERE key = 'ui'").get()?.value);
    db2.close();
    assert.equal(text, typeof ui === 'string' ? ui : JSON.stringify(ui));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('way back, the real sequence: the plan says needed, then the run puts the old keys again; a second run does nothing', async () => {
  const { dataDir, file } = folderWith({ gfx: 'a', features: { wuensche: true, waage: false } });
  const db = new DatabaseSync(file);
  namesMigrate(db);
  db.close();
  const plan = valuesBackPlan({ dataDir, previousDir: previous(3) });
  assert.equal(plan.needed, true, 'a previous version of NAMES_VERSION 3 does not know the new keys');
  const done = await valuesBackRun({ dataDir, previousDir: previous(3), log: quiet });
  assert.equal(done.done, true);
  const now = stored(file);
  assert.deepEqual(now.ui, { gfx: 'a', features: { wuensche: true, waage: false } });
  assert.equal(now.version, 3, 'user_version is what the previous version knows');
  assert.equal(valuesBackPlan({ dataDir, previousDir: previous(3) }).needed, false);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('way back: a previous version that knows the new keys (NAMES_VERSION 4) leaves them; version 2 gets the types back too', async () => {
  const { dataDir, file } = folderWith({ features: { wishes: true } });
  assert.equal(valuesBackPlan({ dataDir, previousDir: previous(NAMES_VERSION) }).needed, false);
  await valuesBackRun({ dataDir, previousDir: previous(NAMES_VERSION), log: quiet });
  assert.deepEqual(stored(file).ui.features, { wishes: true }, 'counter-check: with the knowledge of version 4 nothing is turned back');
  assert.equal(valuesBackPlan({ dataDir, previousDir: previous(2) }).needed, true);
  await valuesBackRun({ dataDir, previousDir: previous(2), log: quiet });
  assert.deepEqual(stored(file).ui.features, { wuensche: true });
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('gateway: the command to the gateway carries its own wire fields, whatever the feature keys are called', async () => {
  const sent = /** @type {any[]} */ ([]);
  /** Collect the command. @param {string} _kind @param {any} fields @returns {Promise<void>} */
  async function post(_kind, fields) { sent.push(fields); }
  const db = /** @type {any} */ ({ prepare: () => ({ run: Object }) });
  const features = createFeaturesSend({ db, client: () => ({ runCommand: post }),
    pickupOn: () => true, catalogOn: () => false, wishesOn: () => true, imagesOn: () => false });
  await features.dispatch();
  assert.deepEqual(sent[0], { pickup: true, catalog: false, wishes: true, guest_images: false }, 'inside the program the names are English');
  const wire9 = /** @type {Record<string, unknown>} */ (keysToWire9(sent[0]));
  assert.deepEqual(wire9, { abholung: true, katalog: false, wuensche: true, bilder: false }, 'the German wire names of shared/sync-names.js, as before');
  assert.ok(Object.keys(wire9).every((k) => !Object.values(FEATURE_RENAMES).includes(k)), 'no new feature key leaks onto the wire');
});
