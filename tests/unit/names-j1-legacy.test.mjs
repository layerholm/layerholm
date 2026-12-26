// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// J1 (field names): the five setting keys of the scale and the device id get English names (NAMES_VERSION 10): scale_geraete → scale_devices,
// scale_lager → scale_stock, scale_leser_key → scale_reader_key, scale_stufe2 → scale_level2, geraet_kennung → device_id; the field `zuletzt` of every entry of
// scale_devices is `last_seen`. The way back (`--values-back`) puts the old keys and the old field again, an old backup with the old keys is renamed on restore.
// The reader key is a secret: it never goes to a log line, also not when the old and the new key disagree.
// The full way against the real previous version: tests/rollback-j1-real-old-test.mjs. Counter-checks are named in each test.
// Run: node --test tests/unit/names-j1-legacy.test.mjs
import scenario from 'node:test';
import check from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { NAMES_VERSION, SETTING_RENAMES, SETTING_SINCE, namesMigrate, namesMigrationNeeded, settingsRename } from '../../layerholm/lib/db/names-migration.js';
import { valuesBackPlan, valuesBackRun } from '../../layerholm/lib/db/names-rollback.js';
import { dbWith, allSettings as all, dataFolderFrom } from './names-step-helpers.mjs';
import { DEVICES_SETTING, DEVICES_SINCE } from '../../layerholm/lib/db/values-json.js';
import { createScales } from '../../layerholm/lib/scale/scale-scales.js';
import { SECRET_KEY } from '../../layerholm/lib/core/setting-save.js';
import { tempDir } from '../../tools/temp-run.mjs';

const folder = tempDir('lh-j1-');
scenario.after(() => fs.rmSync(folder, { recursive: true, force: true }));
const PAIRS = Object.freeze({
  'scale_geraete': 'scale_devices', 'scale_lager': 'scale_stock', 'scale_leser_key': 'scale_reader_key', 'scale_stufe2': 'scale_level2',
  'geraet_kennung': 'device_id',
});
const READER = 'a1b2c3d4e5f60718293a4b5c';
const OTHER_READER = '00112233445566778899aabb';
const STAMP = '2026-12-16T10:00:00.000Z';
/** The five settings as the previous version stores them (JSON text per value). */
const OLD_ROWS = Object.freeze({
  'scale_geraete': JSON.stringify([{ name: 'Werkstatt', 'zuletzt': STAMP }, { name: 'Lager', 'zuletzt': '2026-12-15T08:00:00.000Z' }]),
  'scale_lager': '1', 'scale_leser_key': JSON.stringify(READER), 'scale_stufe2': '1', 'geraet_kennung': JSON.stringify('0123456789abcdef'),
});

/**
 * Console output of a block (the migration reports differing values there).
 * @param {() => void} work block
 * @returns {string}
 */
function logged(work) {
  const lines = /** @type {string[]} */ ([]);
  const spy = scenario.mock.method(console, 'log', (/** @type {unknown[]} */ ...parts) => { lines.push(parts.join(' ')); });
  try { work(); } finally { spy.mock.restore(); }
  return lines.join('\n');
}

scenario('the five keys are in the rename table with their version, and the version is 10 (Gegenprobe: a table without SETTING_SINCE would not go back)', () => {
  check.ok(NAMES_VERSION >= 10 && DEVICES_SINCE === 10);
  for (const [old, now] of Object.entries(PAIRS)) {
    check.equal(/** @type {Record<string, string>} */ (SETTING_RENAMES)[old], now, `${old} → ${now}`);
    check.equal(/** @type {Record<string, number>} */ (SETTING_SINCE)[old], 10, `${old} is a step of version 10`);
  }
  check.equal(DEVICES_SETTING, 'scale_devices');
  check.ok(SECRET_KEY.test('scale_reader_key') && SECRET_KEY.test('scale_leser_key'), 'the reader key matches the secret pattern under both names (hidden in GET settings)');
});

scenario('update: keys renamed, values byte for byte the same, `zuletzt` becomes `last_seen`, a second run changes nothing', () => {
  const db = dbWith(OLD_ROWS);
  check.equal(namesMigrationNeeded(db), true);
  namesMigrate(db);
  const now = all(db);
  check.deepEqual(Object.keys(now).sort(), Object.values(PAIRS).sort(), 'only the new keys are left');
  for (const [old, neu] of Object.entries(PAIRS)) {
    if (old !== 'scale_geraete') check.equal(now[neu], /** @type {Record<string, string>} */ (OLD_ROWS)[old], `${neu} keeps the value`);
  }
  check.deepEqual(JSON.parse(now['scale_devices']), [{ name: 'Werkstatt', last_seen: STAMP }, { name: 'Lager', last_seen: '2026-12-15T08:00:00.000Z' }]);
  check.equal(db.prepare('PRAGMA user_version').get()?.user_version, NAMES_VERSION);
  const second = all(db);
  namesMigrate(db);
  check.deepEqual(all(db), second, 'the second run changes nothing');
  check.equal(namesMigrationNeeded(db), false);
  db.close();
});

scenario('shapes of the list: an entry with both fields keeps last_seen, other fields and non-objects stay, unreadable text is left alone', () => {
  const list = [{ name: 'A', 'zuletzt': 'alt', last_seen: 'neu', extra: 1 }, 'text', null, { name: 'B', 'zuletzt': STAMP, other: true }];
  const db = dbWith({ scale_devices: JSON.stringify(list) });
  db.exec('PRAGMA user_version = 9');
  namesMigrate(db);
  check.deepEqual(JSON.parse(all(db)['scale_devices']), [{ name: 'A', extra: 1, last_seen: 'neu' }, 'text', null, { name: 'B', other: true, last_seen: STAMP }]);
  db.close();
  const bad = dbWith({ scale_devices: '{kaputt' });
  bad.exec('PRAGMA user_version = 9');
  namesMigrate(bad);
  check.equal(all(bad)['scale_devices'], '{kaputt');
  bad.close();
  const notList = dbWith({ scale_devices: '{"zuletzt":"x"}' });
  notList.exec('PRAGMA user_version = 9');
  namesMigrate(notList);
  check.equal(all(notList)['scale_devices'], '{"zuletzt":"x"}', 'an object instead of a list stays as it is');
  notList.close();
});

scenario('old and new key side by side (a previous version ran on the new database): the new value wins, the log never shows the reader key', () => {
  const db = dbWith({ ...OLD_ROWS, scale_reader_key: JSON.stringify(OTHER_READER) });
  const text = logged(() => settingsRename(db));
  check.equal(all(db)['scale_reader_key'], JSON.stringify(OTHER_READER), 'the new value stays');
  check.ok(!('scale_leser_key' in all(db)), 'the old row is gone');
  check.ok(!text.includes(READER) && !text.includes(OTHER_READER), 'neither reader key is in the log (Gegenprobe below: the log does report other differing values)');
  const plain = dbWith({ 'scale_stufe2': '1', scale_level2: '0' });
  check.match(logged(() => settingsRename(plain)), /scale_stufe2/, 'Gegenprobe: a differing non-secret value is reported');
  db.close(); plain.close();
});


scenario('way back to version 9: the old keys and `zuletzt` again, exactly the old text; version 10 asks for nothing; the log has no reader key', async () => {
  const migrated = dbWith(OLD_ROWS);
  namesMigrate(migrated);
  const { data, file } = dataFolderFrom(folder, 'back', migrated, NAMES_VERSION);
  migrated.close();
  check.equal(valuesBackPlan({ dataDir: data, namesVersion: 10 }).needed, false, 'a previous version that knows version 10 needs nothing');
  check.equal(valuesBackPlan({ dataDir: data, namesVersion: 9 }).needed, true);
  const lines = /** @type {string[]} */ ([]);
  const done = await valuesBackRun({ dataDir: data, namesVersion: 9, log: (line) => lines.push(line) });
  check.equal(done.done, true);
  const db = new DatabaseSync(file, { readOnly: true });
  check.deepEqual(all(db), Object.fromEntries(Object.entries(OLD_ROWS).sort(([a], [b]) => (a < b ? -1 : 1))), 'the settings are exactly what the previous version stored');
  check.equal(db.prepare('PRAGMA user_version').get()?.user_version, 9);
  db.close();
  check.ok(!lines.join('\n').includes(READER), 'the log of the way back does not hold the reader key');
  check.equal(valuesBackPlan({ dataDir: data, namesVersion: 9 }).needed, false, 'a second run does nothing');
});

scenario('the register of the scales reads last_seen after the migration moved an old list, (Gegenprobe: without the migration the old list has no time)', () => {
  const db = dbWith({ scale_devices: OLD_ROWS['scale_geraete'] });
  namesMigrate(db); // the stored list moves from 'zuletzt' to last_seen; the code reads only the new field
  /** Settings as the app reads them (parsed). @returns {Record<string, any>} */
  const settings = () => Object.fromEntries(Object.entries(all(db)).map(([k, v]) => [k, JSON.parse(v)]));
  /** Store one setting. @param {string} key @param {unknown} value @returns {unknown} */
  const set = (key, value) => db.prepare('INSERT OR REPLACE INTO settings VALUES (?, ?)').run(key, JSON.stringify(value));
  const now = Date.parse(STAMP) + 3600_000;
  const { scales, register } = createScales({ db: /** @type {any} */ (db), getSettings: /** @type {any} */ (settings), setSetting: set, now: () => now });
  check.deepEqual(scales(), [{ name: 'Werkstatt', last_seen: STAMP }, { name: 'Lager', last_seen: '2026-12-15T08:00:00.000Z' }], 'an old list is read after the migration');
  register('Werkstatt');
  const written = JSON.parse(all(db)['scale_devices']);
  check.deepEqual(written.find((/** @type {any} */ e) => e.name === 'Werkstatt'), { name: 'Werkstatt', last_seen: new Date(now).toISOString() });
  check.ok(written.every((/** @type {any} */ e) => !('zuletzt' in e)), 'only the new field is written');
  db.close();
});
