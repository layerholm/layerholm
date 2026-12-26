// german-all: allow legacy names (step 17 moves the stored German names and words of the receipt archive; the old form is the input and the expected output of the way back)
// Receipt archive, names version 17 (package 5): the setting 'belegarchiv' is receipt_archive with the fields destination, receipts, customers; the value `eigen`
// is `own`; the schedule modes are receipt, daily, weekly, manual; the status has the parts receipts and customers. The way back (`--values-back`) writes the old form
// again, a restored old backup is renamed, a second run changes nothing. The data lives in layerholm/legacy/names-p5.json and json-values-p5.json.
// Run: node --test tests/unit/receipt-archive-legacy.test.mjs
import scenario from 'node:test';
import check from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { NAMES_VERSION, SETTING_RENAMES, SETTING_SINCE, namesMigrate, namesMigrationNeeded, settingsRename } from '../../layerholm/lib/db/names-migration.js';
import { valuesRename, valuesMigrationNeeded } from '../../layerholm/lib/db/values-migration.js';
import { valuesBackPlan, valuesBackRun } from '../../layerholm/lib/db/names-rollback.js';
import { DB_NAME } from '../../layerholm/lib/db/database-name.js';
import { dbWith, allSettings, dataFolderFrom, noLog } from './names-step-helpers.mjs';
import { legacyVersion } from '../../layerholm/shared/legacy-files.js';
import { tempDir } from '../../tools/temp-run.mjs';

const folder = tempDir('lh-p5-');
scenario.after(() => fs.rmSync(folder, { recursive: true, force: true }));
/** The setting as the version before stores it. */
const OLD_ARCHIVE = JSON.stringify({ ziel: 'eigen', target: '/mnt/archive', user: 'office', domain: 'HOME',
  belege: { mode: 'beleg', time: '02:30', day: 0 }, kunden: { mode: 'woechentlich', time: '03:30', day: 1, keep: 8 } });
const NEW_ARCHIVE = { destination: 'own', target: '/mnt/archive', user: 'office', domain: 'HOME',
  receipts: { mode: 'per_receipt', time: '02:30', day: 0 }, customers: { mode: 'weekly', time: '03:30', day: 1, keep: 8 } };
const STATUS_PART = { ok: true, at: '2026-12-20T10:00:00.000Z', total: 4 };
const OLD_STATUS = JSON.stringify({ belege: STATUS_PART, kunden: { ok: false, error: 'x' }, purge: { ok: true } });
const NEW_STATUS = { receipts: STATUS_PART, customers: { ok: false, error: 'x' }, purge: { ok: true } };

/** The old rows of a database before the update. @returns {Record<string, string>} */
const oldRows = () => ({ belegarchiv: OLD_ARCHIVE, belegarchiv_status: OLD_STATUS, belegarchiv_pass: '"secret-value"' });

scenario('the key is in the rename table as a step of version 16 (package 4) and the version is at least 17 (Gegenprobe: without the entry the old key would stay)', () => {
  check.ok(NAMES_VERSION >= 17 && legacyVersion(path.join(import.meta.dirname, '..', '..', 'layerholm', 'legacy')) >= 17);
  check.equal(/** @type {Record<string, string>} */ (SETTING_RENAMES)['belegarchiv'], 'receipt_archive');
  check.equal(/** @type {Record<string, number>} */ (SETTING_SINCE)['belegarchiv'], 16, 'package 4 renamed the setting; step 17 must not do it a second time');
});

scenario('update: key, fields, destination and modes are new, other fields stay, status parts are new, the password row is only renamed; a second run does nothing', () => {
  const db = dbWith(oldRows());
  check.equal(namesMigrationNeeded(db), true);
  namesMigrate(db);
  const now = allSettings(db);
  check.deepEqual(Object.keys(now).sort(), ['receipt_archive', 'receipt_archive_pass', 'receipt_archive_status']);
  check.deepEqual(JSON.parse(now['receipt_archive']), NEW_ARCHIVE);
  check.deepEqual(JSON.parse(now['receipt_archive_status']), NEW_STATUS);
  check.equal(now['receipt_archive_pass'], '"secret-value"');
  check.equal(db.prepare('PRAGMA user_version').get()?.user_version, NAMES_VERSION);
  const second = allSettings(db);
  namesMigrate(db);
  check.deepEqual(allSettings(db), second, 'the second run changes nothing');
  check.equal(namesMigrationNeeded(db), false);
  check.equal(valuesMigrationNeeded(db), false);
  db.close();
});

scenario('the destination `nas` and the other modes stay; an unknown mode and a plan without a mode stay as they are', () => {
  const old = { ziel: 'nas', belege: { mode: 'hand', time: '01:00' }, kunden: { mode: 'taeglich', keep: 3 } };
  const db = dbWith({ belegarchiv: JSON.stringify(old) });
  db.exec('PRAGMA user_version = 16');
  namesMigrate(db);
  check.deepEqual(JSON.parse(allSettings(db)['receipt_archive']), { destination: 'nas', receipts: { mode: 'manual', time: '01:00' }, customers: { mode: 'daily', keep: 3 } });
  db.close();
  const odd = dbWith({ belegarchiv: JSON.stringify({ ziel: 'nas', belege: { time: '01:00' }, kunden: 'text' }) });
  odd.exec('PRAGMA user_version = 16');
  namesMigrate(odd);
  check.deepEqual(JSON.parse(allSettings(odd)['receipt_archive']), { destination: 'nas', receipts: { time: '01:00' }, customers: 'text' });
  odd.close();
});

scenario('unreadable text and values that are no object stay byte for byte', () => {
  for (const text of ['{kaputt', '[1,2]', '"eigen"', 'null']) {
    const db = dbWith({ belegarchiv: text, belegarchiv_status: text });
    db.exec('PRAGMA user_version = 16');
    namesMigrate(db);
    check.deepEqual(allSettings(db), { receipt_archive: text, receipt_archive_status: text }, text);
    db.close();
  }
});

scenario('old and new key side by side (a previous version ran on the new database): the new value wins and keeps its form', () => {
  const db = dbWith({ ...oldRows(), receipt_archive: JSON.stringify(NEW_ARCHIVE) });
  db.exec('PRAGMA user_version = 16');
  const log = scenario.mock.method(console, 'log', () => {});
  try { namesMigrate(db); } finally { log.mock.restore(); }
  check.ok(!('belegarchiv' in allSettings(db)));
  check.deepEqual(JSON.parse(allSettings(db)['receipt_archive']), NEW_ARCHIVE);
  db.close();
});

scenario('a field under both names keeps the value of the new field', () => {
  const db = dbWith({ receipt_archive: JSON.stringify({ ziel: 'eigen', destination: 'nas', belege: { mode: 'hand' }, receipts: { mode: 'daily' } }) });
  db.exec('PRAGMA user_version = 16');
  namesMigrate(db);
  check.deepEqual(JSON.parse(allSettings(db)['receipt_archive']), { destination: 'nas', receipts: { mode: 'daily' } });
  db.close();
});

scenario('restoring an old backup: settingsRename and valuesRename (the calls of lib/db/trash.js) bring it to the new form', () => {
  const db = dbWith(oldRows());
  settingsRename(db);
  valuesRename(db);
  check.deepEqual(JSON.parse(allSettings(db)['receipt_archive']), NEW_ARCHIVE);
  check.deepEqual(JSON.parse(allSettings(db)['receipt_archive_status']), NEW_STATUS);
  check.ok(!('belegarchiv' in allSettings(db)));
  db.close();
});


scenario('way back: version 17 asks for nothing; back to 16 keeps the new form (step 16 owns it); back to 15 gives the old content, a second run does nothing', async () => {
  const migrated = dbWith(oldRows());
  namesMigrate(migrated);
  const { data, file } = dataFolderFrom(folder, 'back', migrated, NAMES_VERSION);
  migrated.close();
  check.equal(valuesBackPlan({ dataDir: data, namesVersion: 17 }).needed, false, 'a previous version that knows version 17 needs nothing');
  const done = await valuesBackRun({ dataDir: data, namesVersion: 15, log: noLog });
  check.equal(done.done, true);
  const db = new DatabaseSync(file, { readOnly: true });
  const back = allSettings(db);
  check.deepEqual(Object.keys(back).sort(), ['belegarchiv', 'receipt_archive_pass', 'receipt_archive_status']);
  check.deepEqual(JSON.parse(back['belegarchiv']), JSON.parse(OLD_ARCHIVE));
  check.deepEqual(JSON.parse(back['receipt_archive_status']), JSON.parse(OLD_STATUS));
  check.equal(back['receipt_archive_pass'], '"secret-value"');
  check.equal(db.prepare('PRAGMA user_version').get()?.user_version, 15);
  db.close();
  check.equal(valuesBackPlan({ dataDir: data, namesVersion: 15 }).needed, false, 'a second run does nothing');
});

scenario('the whole circle on the real old database: update, way back, update again gives the same new form', async () => {
  const fixture = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');
  const data = path.join(folder, 'circle');
  fs.mkdirSync(path.join(data, 'backups'), { recursive: true });
  const file = path.join(data, DB_NAME);
  fs.copyFileSync(fixture, file);
  const first = new DatabaseSync(file);
  first.prepare('DELETE FROM settings WHERE key IN (?, ?)').run('belegarchiv', 'belegarchiv_status');
  first.prepare('INSERT INTO settings VALUES (?, ?)').run('belegarchiv', OLD_ARCHIVE);
  namesMigrate(/** @type {any} */ (first));
  const forward = allSettings(first);
  check.deepEqual(JSON.parse(forward['receipt_archive']), NEW_ARCHIVE);
  first.close();
  const done = await valuesBackRun({ dataDir: data, namesVersion: 13, log: noLog });
  check.equal(done.done, true);
  const mid = new DatabaseSync(file);
  check.deepEqual(JSON.parse(allSettings(mid)['belegarchiv']), JSON.parse(OLD_ARCHIVE), 'the old form is back');
  namesMigrate(/** @type {any} */ (mid));
  check.deepEqual(JSON.parse(allSettings(mid)['receipt_archive']), NEW_ARCHIVE, 'and forward again');
  mid.close();
});
