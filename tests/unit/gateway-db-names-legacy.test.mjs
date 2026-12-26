// german-all: allow legacy names (conversion of a gateway database with the German names, and the way back)
// Gateway database, English names (E1b3): conversion of a file with the German names (schema 5, previous gateway) at the start, the copy before it,
// the way back (`namesBack`), abort after every part, a second run changes nothing, and a fresh file equals a converted one.
// Counter-check: a conversion that is not one transaction leaves a half state, and the fingerprint sees it (last test).
// Run: node --test tests/unit/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { legacyUpgrade } from '../../layerholm/gateway/legacy/db-legacy.js';
import { namesForward, namesBack, namesOf, BACKUP_SUFFIX, TABLES } from '../../layerholm/gateway/legacy/db-names.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * Run one statement with arguments.
 * @param {DatabaseSync} db
 * @param {string} sql
 * @param {...any} args
 * @returns {unknown}
 */
function runOn(db, sql, ...args) {
  return db.prepare(sql).run(...args);
}

/**
 * A file with the German names and one row (or more) in every table, with German values.
 * @returns {string} path
 */
function germanFile() {
  const dir = tempDir('gw-nm-');
  const file = path.join(dir, 'gateway.db');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON');
  legacyUpgrade(db, 0);
  db.exec('PRAGMA user_version=5');
  fillWishes(db);
  fillRest(db);
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  return file;
}

/**
 * Accounts, wishes, messages, files, photos and events with German values.
 * @param {DatabaseSync} db
 * @returns {void}
 */
function fillWishes(db) {
  runOn(db, "INSERT INTO konten (id, ext_id, name, name_klein, pass_hash, status, created_at) VALUES ('k1', 7, 'Anna', 'anna', 'h', 'gesperrt', 100)");
  runOn(db, "INSERT INTO konten (id, ext_id, name, name_klein, pass_hash, status, created_at) VALUES ('k2', 8, 'Bert', 'bert', 'h', 'aktiv', 100)");
  runOn(db, 'INSERT INTO wuensche (ref, konto_id, titel, stand, created_at, updated_at, termin_von, termin_stand, anzahl) '
    + "VALUES ('w1', 'k1', 'Vase', 'abholbereit', 1, 2, 'gast', 'bestaetigt', 3)");
  runOn(db, "INSERT INTO wuensche (ref, konto_id, titel, stand, created_at, updated_at) VALUES ('w2', 'k2', 'Dose', 'zurueckgezogen', 1, 2)");
  runOn(db, "INSERT INTO nachrichten (wunsch_ref, von, text, created_at, art) VALUES ('w1', 'werkstatt', 'frage', 5, 'frage')");
  runOn(db, "INSERT INTO nachrichten (wunsch_ref, von, text, created_at) VALUES ('w1', 'gast', 'info', 6)");
  runOn(db, 'INSERT INTO dateien (id, konto_id, wunsch_ref, name_original, groesse, sha256, scan_status, pfad, app_status, erzeugt_am) '
    + "VALUES ('d1', 'k1', 'w1', 'a.stl', 10, 'x', 'uebersprungen', 'p', 'geprueft', 9)");
  runOn(db, "INSERT INTO wunsch_fotos (wunsch_ref, typ, bytes, sha256, groesse, erzeugt_am) VALUES ('w1', 'image/png', ?, 's', 3, 4)", new Uint8Array([1, 2, 3]));
  runOn(db, 'INSERT INTO guest_images (id, account_id, wish_ref, message_id, type, bytes, sha256, size, width, height, created_at) '
    + "VALUES ('g1', 'k1', 'w1', 1, 'image/png', ?, 's', 3, 1, 1, 5)", new Uint8Array([9]));
  const insertEvent = "INSERT INTO ereignisse (art, konto_id, nutzlast, erzeugt_am) VALUES (?, 'k1', '{\"konto_id\":\"k1\"}', 3)";
  for (const kindName of ['konto_angelegt', 'wunsch_neu', 'datei_virus']) runOn(db, insertEvent, kindName);
  runOn(db, 'DELETE FROM ereignisse WHERE seq = 3'); // the counter stays at 3 although the highest row is 2
}

/**
 * The remaining tables with German names.
 * @param {DatabaseSync} db
 * @returns {void}
 */
function fillRest(db) {
  runOn(db, "INSERT INTO nonces (nonce, bis) VALUES ('n', 50)");
  runOn(db, 'INSERT INTO lebenszeichen (id, app_zuletzt, schluessel_version) VALUES (1, 11, 2)');
  runOn(db, "INSERT INTO einstellungen (schluessel, wert) VALUES ('loesch_tage', '30'), ('funktion_abholung', '1'), ('db_id', 'abc')");
  runOn(db, "INSERT INTO einladungen (token_hash, name, ext_id, gueltig_bis, aktiv) VALUES ('t', 'Cara', 9, 70, 1)");
  runOn(db, "INSERT INTO sitzungen (token_hash, konto_id, created_at, last_seen, gueltig_bis, aussen, mfa) VALUES ('s', 'k1', 1, 1, 9, 1, 0)");
  runOn(db, "INSERT INTO befehle_gesehen (befehl_id, zeit) VALUES ('b', 4)");
  runOn(db, "INSERT INTO kontingent (art, schluessel, tag, wert) VALUES ('hinweis', 'bremse', '2026-12-16', 2), ('upload_wunsch', 'w1', '2026-12-16', 1)");
  runOn(db, "INSERT INTO ip_protokoll (zeit, art, adresse, ext_id) VALUES (1, 'anmeldung_ok', '1.2.3.4', 7), (2, 'bremse_greift', '1.2.3.4', NULL), (3, 'x', 'y', 1)");
  runOn(db, 'DELETE FROM ip_protokoll WHERE id = 3');
  runOn(db, "INSERT INTO wunsch_anfragen (konto_id, anfrage_id, ref, created_at) VALUES ('k1', 'r1', 'w1', 1)");
  runOn(db, "INSERT INTO einladung_dauer (token_hash, tage) VALUES ('t', 14)");
}

/**
 * A row as plain values (bytes as numbers) so that it can be hashed.
 * @param {Record<string, any>} r
 * @returns {any[]}
 */
function plainRow(r) {
  return Object.values(r).map((v) => (v instanceof Uint8Array ? [...v] : v));
}

/**
 * Feed every table and index (and, if asked, its CREATE statement) into the hash.
 * @param {DatabaseSync} db
 * @param {crypto.Hash} hash
 * @param {boolean} withSchema
 * @returns {void}
 */
function hashObjects(db, hash, withSchema) {
  const objects = db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();
  for (const o of objects) {
    hash.update(`${o.type}|${o.name}|${withSchema ? o.sql : ''}\n`);
    if (o.type === 'table') hash.update(JSON.stringify(db.prepare(`SELECT * FROM "${o.name}"`).all().map(plainRow)));
  }
}

/**
 * Fingerprint of all tables (rows and schema) and the version.
 * @param {string} file
 * @param {boolean} [withSchema] include the CREATE statements (not comparable between the two name sets)
 * @returns {string}
 */
function fingerprint(file, withSchema = true) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const hash = crypto.createHash('sha256');
    hashObjects(db, hash, withSchema);
    const seq = db.prepare('SELECT name, seq FROM sqlite_sequence ORDER BY name').all();
    hash.update(`v${db.prepare('PRAGMA user_version').get().user_version}${JSON.stringify(seq)}`);
    return hash.digest('hex');
  } finally { db.close(); }
}

/**
 * Open a file, run the forward conversion and close it.
 * @param {string} file
 * @param {() => void} [step]
 * @returns {boolean}
 */
function forward(file, step) {
  const db = new DatabaseSync(file);
  try { return namesForward(db, file, { step }); } finally { db.close(); }
}

test('forward: names, values, counters, blobs and the copy before it', () => {
  const file = germanFile();
  const before = fingerprint(file);
  assert.equal(forward(file), true);
  const db = new DatabaseSync(file);
  assert.equal(namesOf(db), 'english');
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 6);
  assert.deepEqual(db.prepare('SELECT id, status, name_lower FROM accounts ORDER BY id').all().map((r) => ({ ...r })), [
    { id: 'k1', status: 'blocked', name_lower: 'anna' }, { id: 'k2', status: 'active', name_lower: 'bert' }]);
  const w = db.prepare("SELECT title, state, appointment_by, appointment_state, quantity FROM wishes WHERE ref = 'w1'").get();
  assert.deepEqual({ ...w }, { title: 'Vase', state: 'ready_for_pickup', appointment_by: 'guest', appointment_state: 'confirmed', quantity: 3 });
  assert.equal(db.prepare("SELECT state FROM wishes WHERE ref = 'w2'").get().state, 'withdrawn');
  assert.deepEqual(db.prepare('SELECT sender, kind FROM messages ORDER BY id').all().map((r) => ({ ...r })),
    [{ sender: 'workshop', kind: 'question' }, { sender: 'guest', kind: null }]);
  assert.deepEqual({ ...db.prepare('SELECT kind, scan_status, app_status, original_name FROM files').get() },
    { kind: 'model', scan_status: 'skipped', app_status: 'checked', original_name: 'a.stl' });
  checkForwardRest(db);
  db.close();
  assert.equal(fingerprint(file + BACKUP_SUFFIX), before, 'the copy is the file as it was, with the old names');
});

/**
 * Events, counters, quota, settings, photos and the small tables after the forward conversion.
 * @param {DatabaseSync} db
 * @returns {void}
 */
function checkForwardRest(db) {
  assert.deepEqual(db.prepare('SELECT kind FROM events ORDER BY seq').all().map((r) => r.kind), ['account_created', 'wish_new']);
  assert.equal(db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'events'").get().seq, 3, 'an event number is never used twice');
  assert.equal(db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'ip_log'").get().seq, 3);
  assert.deepEqual(db.prepare('SELECT kind FROM ip_log ORDER BY id').all().map((r) => r.kind), ['login_ok', 'throttle_hit']);
  assert.deepEqual(db.prepare('SELECT kind, key, value FROM quota ORDER BY kind').all().map((r) => ({ ...r })), [
    { kind: 'hint', key: 'bremse', value: 2 }, { kind: 'upload_wish', key: 'w1', value: 1 }]);
  assert.deepEqual(db.prepare('SELECT key FROM settings ORDER BY key').all().map((r) => r.key), ['db_id', 'delete_days', 'feature_pickup']);
  assert.deepEqual([...db.prepare('SELECT bytes FROM wish_photos').get().bytes], [1, 2, 3]);
  assert.equal(db.prepare('SELECT until FROM nonces').get().until, 50);
  assert.equal(db.prepare('SELECT days FROM invitation_duration').get().days, 14);
  assert.equal(db.prepare('SELECT outside FROM sessions').get().outside, 1);
}

/**
 * The CREATE statements of a file, in a fixed order.
 * @param {string} f
 * @returns {string[]}
 */
function schema(f) {
  const db = new DatabaseSync(f, { readOnly: true });
  const sql = "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name";
  const out = db.prepare(sql).all().map((o) => `${o.type} ${o.name} ${o.sql}`);
  db.close();
  return out;
}

test('a second run changes nothing and a fresh file has the same schema as a converted one', () => {
  const file = germanFile();
  forward(file);
  const once = fingerprint(file);
  assert.equal(forward(file), false);
  assert.equal(fingerprint(file), once);
  const fresh = path.join(tempDir('gw-nm-'), 'gateway.db');
  openDb(fresh).close();
  openDb(file).close(); // the reset table is not part of the conversion, openDb adds it to both files
  assert.deepEqual(schema(file), schema(fresh));
});

test('the way back gives the file back, row for row, in schema 5 with the German names', () => {
  const file = germanFile();
  const before = fingerprint(file);
  forward(file);
  assert.equal(namesBack(file), true);
  assert.equal(fingerprint(file), before, 'schema, rows, counters and version as before the conversion');
  assert.equal(namesBack(file), false, 'already back: nothing to do');
  assert.equal(forward(file), true, 'forward again works after a way back');
});

/**
 * A step function that throws at the n-th call.
 * @param {number} stop
 * @returns {() => void}
 */
function abortAt(stop) {
  let n = 0;
  return () => { if (++n === stop) throw new Error('abort'); };
}

test('abort after every part: nothing half, the next run converts completely', () => {
  const file = germanFile();
  const before = fingerprint(file);
  let total = 0;
  forward(germanFile(), () => { total++; });
  assert.ok(total > 10, `parts counted: ${total}`);
  for (let stop = 1; stop <= total; stop++) {
    const copy = germanFile();
    const original = fingerprint(copy);
    assert.throws(() => forward(copy, abortAt(stop)), /abort/);
    assert.equal(fingerprint(copy), original, `after an abort at part ${stop} the file is as before`);
    assert.equal(forward(copy), true);
    assert.equal(namesOf(new DatabaseSync(copy)), 'english');
  }
  assert.equal(fingerprint(file), before);
});

test('abort on the way back leaves the English file as it was', () => {
  const file = germanFile();
  forward(file);
  const english = fingerprint(file);
  assert.throws(() => namesBack(file, { step: abortAt(5) }), /abort/);
  assert.equal(fingerprint(file), english);
  assert.equal(namesBack(file), true);
});

test('counter-check: without a transaction the same abort leaves a half state, and the fingerprint sees it', () => {
  const file = germanFile();
  const before = fingerprint(file);
  const db = new DatabaseSync(file);
  db.exec('ALTER TABLE konten RENAME TO accounts'); // what a conversion without BEGIN would have left after its first part
  db.close();
  assert.notEqual(fingerprint(file), before);
});

test('every table of the conversion list exists in the German and the English schema', () => {
  const file = germanFile();
  const db = new DatabaseSync(file);
  for (const t of TABLES) assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t.de), t.de);
  db.close();
  forward(file);
  const en = new DatabaseSync(file);
  for (const t of TABLES) assert.ok(en.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t.en), t.en);
  en.close();
});
