// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// K1 (field names): the setting backup_encryption gets English fields (NAMES_VERSION 9): 'an' → enabled, 'schluessel' → key, 'seit' → since. The German fields stay
// next to them as an echo, so a previous version never sees the encryption as off (lib/auth/backup-setting.js). The field 'art' of layerholm-migration.json is
// `kind` now; packages with 'art' are still read.
// Parts: reading and writing the stored form (new only, old only, both, an old version that wrote last), the move on update and the way back (`--values-back`
// with the aside copy encrypted), the readers of the raw setting (start, HA copy), the key never in a log line, the package kind.
// The full way against the real previous version: tests/rollback-k1-real-old-test.mjs. Counter-checks are named in each test.
// Run: node --test tests/unit/names-k1-legacy.test.mjs
import scenario from 'node:test';
import check from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { NAMES_VERSION, namesMigrate, namesMigrationNeeded } from '../../layerholm/lib/db/names-migration.js';
import { valuesBackPlan, valuesBackRun } from '../../layerholm/lib/db/names-rollback.js';
import { DB_NAME } from '../../layerholm/lib/db/database-name.js';
import { ENCRYPTION_SETTING, ENCRYPTION_SINCE, encryptionKey, encryptionNewForm, encryptionOldForm, encryptionRead, encryptionStored }
  from '../../layerholm/lib/auth/backup-setting.js';
import { keyCreate, keyOut, isEncrypted } from '../../layerholm/lib/auth/encryption.js';
import { keyOutDatabase, packageKind } from '../../layerholm/lib/core/package-info.js';
import { createBackupKey } from '../../layerholm/lib/auth/backup-key.js';
import { tempDir } from '../../tools/temp-run.mjs';

const folder = tempDir('lh-k1-');
scenario.after(() => fs.rmSync(folder, { recursive: true, force: true }));
const KEY = await keyCreate('Ein sicheres Passwort 1');
const KEY2 = await keyCreate('Ein anderes Passwort 22');
const SINCE = '2026-12-16T10:00:00.000Z';
/** The setting as the previous version stores it (German fields only). */
const GERMAN_ON = Object.freeze({ 'an': true, 'schluessel': KEY, 'seit': SINCE });

/**
 * A database with the settings table and one value.
 * @param {unknown} [value] value of the setting (object, text or undefined = none)
 * @param {string} [key] setting key
 * @returns {DatabaseSync}
 */
function dbWith(value, key = ENCRYPTION_SETTING) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  if (value !== undefined) db.prepare('INSERT INTO settings VALUES (?, ?)').run(key, typeof value === 'string' ? value : JSON.stringify(value));
  return db;
}
/** Stored text of the setting. @param {DatabaseSync} db @returns {Record<string, any>|undefined} */
function stored(db) {
  const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(ENCRYPTION_SETTING));
  return row && JSON.parse(row.value);
}
/** What a previous version does with the setting: only the German fields count. @param {any} value @returns {unknown} key material or null */
function previousVersionReads(value) {
  return value && value['an'] === true ? keyOut(value['schluessel']) : null;
}

scenario('the version is 9 and the English fields come with the echo of the German ones (Gegenprobe: English fields alone are invisible to the previous version)', () => {
  check.equal(ENCRYPTION_SINCE, 9);
  check.ok(NAMES_VERSION >= ENCRYPTION_SINCE);
  const now = encryptionStored({ enabled: true, key: KEY, since: SINCE });
  check.deepEqual(Object.keys(now), ['enabled', 'key', 'since', 'an', 'schluessel', 'seit']);
  check.deepEqual(previousVersionReads(now), KEY, 'the previous version reads the same key from the echo');
  const englishOnly = { enabled: true, key: KEY, since: SINCE };
  check.equal(previousVersionReads(englishOnly), null, 'Gegenprobe: without the echo the previous version sees no key and writes plain text');
  check.deepEqual(encryptionStored({ enabled: false }), { enabled: false, 'an': false });
  check.deepEqual(encryptionStored({}), {}, 'a state without a decision stores nothing');
});

scenario('reading: English only, German only, both, and a previous version that wrote last', () => {
  const read = encryptionRead;
  check.equal(read(undefined), null);
  check.equal(read('not json'), null, 'unreadable: like no setting, no exception, no text of the value in a message');
  check.equal(read('[1]'), null);
  check.equal(read({})?.enabled, undefined, 'an object without a decision is open');
  check.deepEqual({ ...read(GERMAN_ON), rest: undefined }, { enabled: true, key: KEY, since: SINCE, rest: undefined }, 'before K1: German fields');
  check.equal(read({ 'an': false })?.enabled, false);
  check.deepEqual({ ...read({ enabled: true, key: KEY, since: SINCE }), rest: undefined }, { enabled: true, key: KEY, since: SINCE, rest: undefined });
  const both = encryptionStored({ enabled: true, key: KEY, since: SINCE });
  check.deepEqual(read(both)?.key, KEY);
  check.deepEqual(read(JSON.stringify(both))?.key, KEY, 'JSON text works like the object');
  // an old version changes the password: it saves {...c, 'schluessel': new}, the English key stays old, the German key is newer
  const changed = { ...both, 'schluessel': KEY2 };
  check.deepEqual(read(changed)?.key, KEY2, 'both differ: the previous version wrote last, its key wins');
  // an old version switches off: it saves { an: false } alone
  check.equal(read({ 'an': false })?.enabled, false);
  // another field stays
  check.equal(read({ ...both, extra: 1 })?.rest.extra, 1);
  check.equal(encryptionKey({ 'an': true, 'schluessel': { kid: 'x' } }), null, 'unusable key material: no key (same as before)');
  check.equal(encryptionKey({ enabled: false, key: KEY }), null, 'switched off: no key');
  check.deepEqual(encryptionKey(both), KEY);
});

scenario('forms: new form adds the echo, old form drops the English fields, both are stable (the check does not loop)', () => {
  const asNew = encryptionNewForm(GERMAN_ON), asOld = encryptionOldForm(encryptionStored({ enabled: true, key: KEY, since: SINCE }));
  check.deepEqual(asNew, encryptionStored({ enabled: true, key: KEY, since: SINCE }));
  check.deepEqual(asOld, GERMAN_ON);
  check.deepEqual(Object.keys(asOld ?? {}), ['an', 'schluessel', 'seit'], 'same order as the previous version writes');
  check.deepEqual(encryptionNewForm(asNew), asNew);
  check.deepEqual(encryptionOldForm(asOld), asOld);
  check.equal(encryptionNewForm('x'), null);
  check.deepEqual(encryptionOldForm({ enabled: false, 'an': false }), { 'an': false });
});

scenario('update: the German setting gets the English fields and the echo in the one names transaction; a second run changes nothing', () => {
  const db = dbWith(GERMAN_ON);
  db.exec('PRAGMA user_version = 8');
  check.equal(namesMigrationNeeded(db), true, 'the update copy is made for it (names update)');
  namesMigrate(db);
  check.deepEqual(stored(db), encryptionStored({ enabled: true, key: KEY, since: SINCE }));
  check.equal(db.prepare('PRAGMA user_version').get()?.user_version, NAMES_VERSION);
  const text = db.prepare('SELECT value FROM settings').get()?.value;
  check.equal(namesMigrationNeeded(db), false);
  namesMigrate(db);
  check.equal(db.prepare('SELECT value FROM settings').get()?.value, text, 'second run: same bytes');
  check.deepEqual(previousVersionReads(stored(db)), KEY, 'the previous version reads the key after the update');
  db.close();
});

scenario('update: switched off, open (no setting), and the old setting key sicherung_verschluesselung', () => {
  const off = dbWith({ 'an': false });
  namesMigrate(off);
  check.deepEqual(stored(off), { enabled: false, 'an': false });
  off.close();
  const open = dbWith();
  namesMigrate(open);
  check.equal(stored(open), undefined, 'no setting stays no setting (open: plain text, with the warning)');
  open.close();
  const oldKey = dbWith(GERMAN_ON, 'sicherung_verschluesselung');
  namesMigrate(oldKey);
  check.deepEqual(stored(oldKey), encryptionStored({ enabled: true, key: KEY, since: SINCE }), 'renamed to backup_encryption and given the English fields');
  oldKey.close();
  const garbage = dbWith('{kaputt');
  namesMigrate(garbage);
  check.equal(garbage.prepare('SELECT value FROM settings').get()?.value, '{kaputt', 'unreadable text is left alone');
  garbage.close();
});

scenario('a previous version wrote after the update (password change, switching off): the next start repairs the stored form, the previous version\'s state is kept', () => {
  const db = dbWith(encryptionStored({ enabled: true, key: KEY, since: SINCE }));
  db.exec('PRAGMA user_version = 9');
  const afterOld = { ...stored(db), 'schluessel': KEY2 };
  db.prepare('UPDATE settings SET value = ?').run(JSON.stringify(afterOld));
  check.equal(namesMigrationNeeded(db), true, 'the disagreeing fields make the start repair them');
  namesMigrate(db);
  check.deepEqual(stored(db), encryptionStored({ enabled: true, key: KEY2, since: SINCE }), 'both sets say KEY2 now');
  db.prepare('UPDATE settings SET value = ?').run(JSON.stringify({ 'an': false }));
  namesMigrate(db);
  check.deepEqual(stored(db), { enabled: false, 'an': false }, 'switched off by the previous version stays off');
  db.close();
});

/**
 * A data folder with a database of the new version, encryption on.
 * @param {string} name folder name
 * @param {number} [version] user_version
 * @returns {{ data: string, file: string }}
 */
function dataFolder(name, version = NAMES_VERSION) {
  const data = path.join(folder, name);
  fs.mkdirSync(path.join(data, 'backups'), { recursive: true });
  const file = path.join(data, DB_NAME);
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  db.prepare('INSERT INTO settings VALUES (?, ?)').run(ENCRYPTION_SETTING, JSON.stringify(encryptionStored({ enabled: true, key: KEY, since: SINCE })));
  db.exec(`PRAGMA user_version = ${version}`);
  db.close();
  return { data, file };
}

scenario('way back (--values-back) to version 8: German fields only, the aside copy is encrypted, user_version 8; version 9 asks for nothing', async () => {
  const { data, file } = dataFolder('back');
  check.equal(valuesBackPlan({ dataDir: data, namesVersion: 9 }).needed, false, 'a previous version that knows version 9 needs nothing');
  const plan = valuesBackPlan({ dataDir: data, namesVersion: 8 });
  check.equal(plan.needed, true);
  const lines = /** @type {string[]} */ ([]);
  const done = await valuesBackRun({ dataDir: data, namesVersion: 8, log: (line) => lines.push(line) });
  check.equal(done.done, true);
  const db = new DatabaseSync(file, { readOnly: true });
  const row = /** @type {{ value: string }} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(ENCRYPTION_SETTING));
  check.deepEqual(JSON.parse(row.value), GERMAN_ON, 'the setting is exactly what the previous version stores');
  check.equal(db.prepare('PRAGMA user_version').get()?.user_version, 8);
  db.close();
  check.ok(done.asideFile && isEncrypted(done.asideFile), 'the aside copy of the running database is encrypted (the key was found in the English fields)');
  check.equal(valuesBackPlan({ dataDir: data, namesVersion: 8 }).needed, false, 'a second run does nothing');
  check.ok(!lines.join('\n').includes(KEY.pub) && !lines.join('\n').includes(KEY.wrapped.ct), 'the log of the way back does not hold the key material');
});

scenario('start readers: the key is found in the old form, the new form, and after an old version wrote (keyOutDatabase)', () => {
  /** Key found by the start reader. @param {unknown} v value @param {string} [key] setting key @returns {unknown} */
  function read(v, key = ENCRYPTION_SETTING) {
    const db = dbWith(v, key);
    try { return keyOutDatabase(/** @type {any} */ (db)); } finally { db.close(); }
  }
  check.deepEqual(read(GERMAN_ON), KEY);
  check.deepEqual(read(GERMAN_ON, 'sicherung_verschluesselung'), KEY, 'before the names update the setting still has its German key');
  check.deepEqual(read(encryptionStored({ enabled: true, key: KEY, since: SINCE })), KEY);
  check.deepEqual(read({ ...encryptionStored({ enabled: true, key: KEY, since: SINCE }), 'schluessel': KEY2 }), KEY2);
  check.equal(read({ enabled: false, 'an': false }), null);
  check.equal(read(undefined), null);
  check.equal(read('{kaputt'), null);
});

/**
 * The settings object of the app over a database without settings.
 * @returns {{ db: DatabaseSync, safe: ReturnType<typeof createBackupKey> }}
 */
function keyStore() {
  const db = dbWith();
  /** All settings, parsed. @returns {Record<string, any>} */
  function get() {
    const rows = /** @type {any[]} */ (db.prepare('SELECT key, value FROM settings').all());
    return Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value)]));
  }
  class Refusal extends Error {
    /** @param {number} status @param {string} text */
    constructor(status, text) { super(text); this.status = status; }
  }
  return { db, safe: createBackupKey({ db: /** @type {any} */ (db), getSettings: get, HttpError: /** @type {any} */ (Refusal) }) };
}

scenario('the settings object of the app (createBackupKey): state, switching on and off, password change write both sets, status shows no key', async () => {
  const { db, safe } = keyStore();
  check.equal(safe.status()['state'], 'open');
  const on = await safe['setup']({ 'password': 'Ein sicheres Passwort 1', 'confirmed': true });
  check.equal(on['state'], 'active');
  const value = stored(db);
  check.deepEqual(Object.keys(value ?? {}), ['enabled', 'key', 'since', 'an', 'schluessel', 'seit']);
  check.deepEqual(value?.['schluessel'], value?.key);
  const dump = JSON.stringify(safe.status());
  check.ok(!dump.includes(value?.key.pub) && !dump.includes(value?.key.wrapped.ct), 'the status shows no key material');
  const changed = await safe['applyChange']({ 'old_password': 'Ein sicheres Passwort 1', 'new_password': 'Ein neues Passwort 123', 'confirmed': true });
  check.equal(changed['state'], 'active');
  const after = stored(db);
  check.deepEqual(after?.['schluessel'], after?.key, 'password change: both sets say the same');
  check.notDeepEqual(after?.key.wrapped, value?.key.wrapped);
  await safe['switchOff']({ 'password': 'Ein neues Passwort 123', 'confirmed': true });
  check.deepEqual(stored(db), { enabled: false, 'an': false });
  check.equal(safe.status()['state'], 'off');
  db.close();
});

scenario('the package kind: `kind` (K1) and `art` of earlier packages (Gegenprobe: reading only `kind` would take an old media package for a database package)', () => {
  check.equal(packageKind({ kind: 'media' }), 'media');
  check.equal(packageKind({ 'art': 'media' }), 'media');
  check.equal(packageKind({ 'art': 'medien' }), 'medien');
  check.equal(packageKind({ kind: 'night', 'art': 'media' }), 'night', 'the English field wins');
  check.equal(packageKind(null), '');
  check.equal(packageKind({}), '');
  /** A reader without the fallback. @param {any} info @returns {unknown} */
  function onlyKind(info) { return info?.kind; }
  check.equal(onlyKind({ 'art': 'media' }), undefined, 'Gegenprobe: a reader without the fallback misses the old package');
});
