// Data of guests in the app and deleting a guest completely

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { guestDataRemove, timeMs, infoFrame, DELETE_TEXT } from '../../layerholm/lib/guests/guest-data.js';
import { DELETED_NAME } from '../../layerholm/lib/gateway/gateway-guest-delete.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { NEUTRAL_PRINT, NEUTRAL_ENTRY, NEUTRAL_PROJECT, namesInLogDelete } from '../../layerholm/lib/guests/guest-workshop.js';
import { createDeleteList } from '../../layerholm/lib/db/delete-list.js';
import { databaseSet } from '../../layerholm/lib/db/database-start.js';
import { addressesShorten } from '../../layerholm/lib/util/log.js';
import { roomsIpLog } from '../../layerholm/gateway/lib/ip-log.js';

// ---------- guest data ----------
// Data of guests in the app (lib/guests/guest-data.js) with a fixed "now": deleting a guest (all wishes with photo and file gone, also accepted ones; projects stay without
// name and wish), timestamps, material help. (Deadlines for app guests no longer exist since M9.)

/**
 * In-memory database with the tables that the maintenance needs.
 * @returns {DatabaseSync}
 */
function testDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT, created_at TEXT, last_login TEXT, blocked_at TEXT, extended_at TEXT,
    permanent INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER, last_seen TEXT);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, title TEXT, status TEXT, project_id INTEGER, planned_id INTEGER,
      photo TEXT, file_name TEXT, file_size INTEGER, file_state TEXT, file_note TEXT, note TEXT, link TEXT, answer TEXT, material TEXT, color TEXT, qty INTEGER, purpose TEXT,
      guest_reply TEXT, guest_reply_at TEXT);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, notes TEXT, person TEXT);
    CREATE TABLE wish_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, wish_id INTEGER NOT NULL, sender TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL)`);
  return db;
}

test('timeMs liest ISO und SQLite-Zeitstempel (UTC)', () => {
  assert.equal(timeMs('2026-12-01 10:00:00'), Date.parse('2026-12-01T10:00:00Z'));
  assert.equal(timeMs(null), 0);
});

/**
 * Create accounts, sessions, wishes (open and accepted), project and messages for the maintenance run.
 * @param {DatabaseSync} db database
 * @returns {void}
 */
function guestDataCreate(db) {
  const fresh = db.prepare('INSERT INTO users (id, name, role, created_at, last_login, blocked_at, permanent) VALUES (?, ?, ?, ?, ?, ?, ?)');
  fresh.run(1, 'old', 'guest', '2026-11-01 08:00:00', null, null, 0); // 61 days -> block
  fresh.run(2, 'permanent', 'guest', '2025-01-01T00:00:00Z', null, null, 1); // permanent -> stays
  fresh.run(3, 'gone', 'guest', '2026-01-01T00:00:00Z', '2026-09-01T00:00:00Z', '2026-10-01T00:00:00Z', 0); // blocked for 92 days -> delete
  fresh.run(4, 'fresh', 'guest', '2026-12-20T00:00:00Z', null, null, 0); // 12 days -> nothing
  fresh.run(5, 'active', 'guest', '2026-10-01T00:00:00Z', null, null, 0); // uses their session -> nothing
  fresh.run(6, 'chef', 'admin', '2020-01-01T00:00:00Z', null, null, 0); // not a guest -> never
  db.prepare("INSERT INTO sessions VALUES ('s1', 1, '2026-11-01T09:00:00Z'), ('s5', 5, '2026-12-28T00:00:00Z')").run();
  db.prepare(`INSERT INTO wishes (id, user_id, user_name, title, status, project_id, photo, file_name) VALUES (10, 3, 'gone', 'offen', 'new', NULL, '10.jpg', 'a.stl'),
    (11, 3, 'gone', 'accepted', 'accepted', 7, '11.jpg', 'b.stl')`).run();
  db.prepare(`UPDATE wishes SET note = 'For a birthday', link = 'https://example.invalid/m/1', answer = 'Welche Farbe?', material = 'PLA',
    color = 'Rot', qty = 2, purpose = 'deko' WHERE id = 11`).run();
  db.prepare("INSERT INTO projects VALUES (7, 'accepted', 'For a birthday', 'gone')").run();
  db.prepare(`INSERT INTO wish_messages (wish_id, sender, text, created_at) VALUES (10, 'workshop', 'Wirklich?', 'x'), (11, 'workshop', 'Welche Farbe?', 'x'),
    (11, 'gast', 'Rot', 'x'), (99, 'gast', 'fremder Wunsch bleibt', 'x')`).run();
  db.prepare("INSERT INTO sessions VALUES ('s3', 3, '2026-09-01T00:00:00Z')").run();
}

/**
 * Create photos and quarantine files of wishes 10 and 11.
 * @param {string} data data folder
 * @returns {void}
 */
function guestFilesCreate(data) {
  fs.mkdirSync(path.join(data, 'wish-photos'), { recursive: true });
  for (const id of [10, 11]) {
    fs.writeFileSync(path.join(data, 'wish-photos', `${id}.jpg`), 'x');
    fs.mkdirSync(path.join(data, 'quarantine', String(id)), { recursive: true });
    fs.writeFileSync(path.join(data, 'quarantine', String(id), 'model.stl'), 'x');
  }
}

/**
 * Create test data and delete guest 3 (data, then account).
 * @returns {{ db: DatabaseSync, dir: string, numberFn: any, u: (id: number) => any }}
 */
function maintained() {
  const db = testDb();
  const data = tempDir('lh-guest-');
  guestDataCreate(db);
  guestFilesCreate(data);
  guestDataRemove(db, data, 3);
  db.prepare('DELETE FROM users WHERE id = 3').run();
  const number = null;
  /** Read account by id. @type {(id: number) => any} */
  const u = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return { db, dir: data, numberFn: number, u };
}

test('Löschen eines Gasts: offener Wunsch, Fotos, Dateien und Sitzungen weg', () => {
  const { db, dir: data } = maintained();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE id = 10').get().n, 0, 'offener Wunsch gelöscht');
  for (const id of [10, 11]) {
    assert.ok(!fs.existsSync(path.join(data, 'wish-photos', `${id}.jpg`)), `Foto ${id} gelöscht`);
    assert.ok(!fs.existsSync(path.join(data, 'quarantine', String(id))), `Datei ${id} (Quarantäne) gelöscht`);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = 3').get().n, 0, 'Sitzungen des gelöschten Gasts weg');
  fs.rmSync(data, { recursive: true, force: true });
});

test('Löschen eines Gasts: auch der angenommene Wunsch ist ganz weg (Entscheidung Inhaber 10.12.), das Projekt bleibt ohne Namen, Wunsch und Text', () => {
  const { db, dir: data } = maintained();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE user_id = 3 OR user_name IN (?, ?)').get('gone', DELETED_NAME).n,
    0, 'kein Wunsch des Gasts übrig, auch keiner ohne Namen');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE id = 11').get().n, 0, 'angenommener Wunsch gelöscht');
  assert.deepEqual(db.prepare('SELECT wish_id FROM wish_messages').all().map((m) => m.wish_id), [99], 'Nachrichtenverlauf des Gasts gelöscht, fremder bleibt');
  assert.deepEqual({ ...db.prepare('SELECT * FROM projects WHERE id = 7').get() }, { id: 7, name: 'Projekt aus gelöschtem Wunsch', notes: null, person: null },
    'Projekt der Werkstatt bleibt; Name (war der Titel des Wunsches), die übernommene Nachricht des Gasts (hier die ganze Notiz) und die Person sind weg');
  fs.rmSync(data, { recursive: true, force: true });
});

test('Löschtext und Rahmen der Auskunft: Frist der Pforte, Kontakt, keine Fristen der App mehr', () => {
  assert.ok(DELETE_TEXT.length > 100);
  const without = infoFrame({ workshop: '', contact: '' });
  assert.match(without.privacy_contact, /Frage die Person, die dich eingeladen hat/);
  const withValue = infoFrame({ workshop: 'Werkstatt Beispiel', contact: 'Erika Beispiel' }, { gatewayDeleteDays: 45 });
  assert.equal(withValue.privacy_contact, 'Erika Beispiel');
  const account = withValue.retention_periods.find((z) => z.what.startsWith('Konto'));
  assert.ok(account && account.deadline.includes('45 Tage nach Ablauf'), 'Löschfrist der Pforte steht in der Auskunft');
  assert.ok(!JSON.stringify(withValue).includes('Sperre nach'), 'keine Frist „Sperre nach Nichtbenutzung“ der App');
});

test('Material-Hilfe: Grundart, eigene Texte, unbekannt ohne Text', async () => {
  const { helpFor, materialHelp, materialHelpNormalize, purposeOut:
    purposeOut } = await import('../../layerholm/lib/inventory/material-help.js');
  const help = materialHelp({ material_help: materialHelpNormalize({ 'pa-cf': 'faserverstärkt', pla: '' }) });
  assert.match(helpFor('PETG HF', help), /robust/);
  assert.equal(helpFor('PA-CF', help), 'faserverstärkt');
  assert.equal(helpFor('PLA Matte', help), null, 'leerer eigener Text = keine Zeile');
  assert.equal(helpFor('Holz', help), null);
  assert.equal(purposeOut('outdoor'), 'outdoor');
  assert.equal(purposeOut('<script>'), null);
});

// ---------- guest delete complete ----------
// Delete guest (owner's decision 10.12.): everything of the guest is gone, also accepted wishes with their files; the workshop keeps print archive, costs and roll usage
// without a guest link. In addition: secure_delete (no name left in the file), restoring an older backup (deletion list) and the 7-day deadline for the addresses.

const NAME = 'Quirinus-Einzigartig-Zebra';

/**
 * Tables of the workshop, as far as the deletion needs them.
 * @param {DatabaseSync} db
 * @returns {void}
 */
function schemaCreate(db) {
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT);
    CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, title TEXT, status TEXT, project_id INTEGER, planned_id INTEGER, photo TEXT, file_name TEXT,
      file_size INTEGER, file_state TEXT, file_note TEXT, note TEXT, link TEXT, answer TEXT, purpose TEXT, guest_reply TEXT, guest_reply_at TEXT, created_at TEXT,
      termin_text TEXT);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, notes TEXT, person TEXT);
    CREATE TABLE planned_prints (id INTEGER PRIMARY KEY, wish_id INTEGER, name TEXT, file TEXT, done INTEGER, model_id INTEGER);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, project_id INTEGER, name TEXT, file_name TEXT, notes TEXT, person TEXT, thumb TEXT, created_at TEXT, cost REAL, grams REAL);
    CREATE TABLE app_log (id INTEGER PRIMARY KEY, user TEXT, text TEXT);
    CREATE TABLE wish_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, wish_id INTEGER NOT NULL, sender TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL)`);
}

/**
 * Data folder, file database with guest, accepted wish, project, print, queue and all files.
 * @returns {{ dir: string, db: DatabaseSync, places: Record<string, any> }}
 */
function workshop() {
  const dir = tempDir('guest-full-');
  const places = { dataDir: dir, queueDir: path.join(dir, 'queue'), archiveDir: path.join(dir, 'archive'), thumbDir: path.join(dir, 'photos') };
  for (const o of ['wish-photos', 'quarantine/10', 'queue', 'archive', 'photos']) fs.mkdirSync(path.join(dir, o), { recursive: true });
  /** Create a small file in the data folder. */
  const file = (/** @type {string} */ p) => fs.writeFileSync(path.join(dir, p), 'x');
  ['wish-photos/10.jpg', 'quarantine/10/vase.3mf', 'quarantine/10/vase.3mf.thumb.cache', 'queue/ab12-vase.3mf', 'archive/vase.3mf',
    'photos/preview-1.png'].forEach(file);
  const db = new DatabaseSync(path.join(dir, 'x.db'));
  databaseSet(db);
  schemaCreate(db);
  db.exec(`INSERT INTO users VALUES (3, '${NAME}', 'guest');
    INSERT INTO sessions VALUES ('s', 3);
    INSERT INTO wishes (id, user_id, user_name, title, status, project_id, photo, file_name, note, created_at)
      VALUES (10, 3, '${NAME}', 'Vase', 'accepted', 1, '10.jpg', 'vase.3mf', 'Hallo von ${NAME}', '2026-12-01T10:00:00Z');
    INSERT INTO projects VALUES (1, 'Vase', 'Hallo von ${NAME}', '${NAME}');
    INSERT INTO planned_prints VALUES (1, 10, 'vase.3mf', 'ab12-vase.3mf', 1, NULL);
    INSERT INTO prints (id, project_id, name, file_name, person, thumb, created_at, cost, grams)
      VALUES (1, 1, 'Vase', 'vase.3mf', '${NAME}', 'preview-1.png', '2026-12-02 09:00:00', 1.5, 20);
    INSERT INTO app_log (user, text) VALUES ('${NAME}', 'Anmeldung: ${NAME} von 1.2.3.0');
    INSERT INTO wish_messages (wish_id, sender, text, created_at) VALUES (10, 'guest', 'Gruß ${NAME}', 'x')`);
  return { dir, db, places };
}

test('Selbstlöschung: Wunsch, Verlauf, Foto, Datei und Kopien weg; Druckarchiv, Kosten und Rollenverbrauch bleiben ohne Gast-Bezug', () => {
  const { dir, db, places } = workshop();
  assert.equal(guestDataRemove(db, places, 3), 1);
  db.prepare('DELETE FROM users WHERE id = 3').run();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes').get().n, 0, 'angenommener Wunsch weg');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wish_messages').get().n, 0, 'Verlauf weg');
  const way = ['wish-photos/10.jpg', 'quarantine/10', 'queue/ab12-vase.3mf', 'archive/vase.3mf', 'photos/preview-1.png'];
  for (const p of way) assert.ok(!fs.existsSync(path.join(dir, p)), `${p} gelöscht`);
  const printRow = db.prepare('SELECT * FROM prints WHERE id = 1').get();
  assert.deepEqual([printRow.name, printRow.file_name, printRow.thumb, printRow.person, printRow.cost, printRow.grams], [NEUTRAL_PRINT, null, null, null, 1.5, 20],
    'Druck bleibt, Kosten und Rolle auch');
  assert.deepEqual({ ...db.prepare('SELECT name, notes, person FROM projects WHERE id = 1').get() }, { name: NEUTRAL_PROJECT, notes: null, person: null });
  assert.deepEqual({ ...db.prepare('SELECT wish_id, file, name FROM planned_prints WHERE id = 1').get() }, { wish_id: null, file: null, name: NEUTRAL_ENTRY });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM app_log').get().n, 0, 'Protokollzeilen mit dem Namen weg');
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('secure_delete: nach dem Löschen und dem Prüfpunkt steht der Name nirgends mehr in der Datenbankdatei (Gegenprobe: vorher stand er drin)', () => {
  const { dir, db, places } = workshop();
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  assert.ok(fs.readFileSync(path.join(dir, 'x.db')).includes(NAME), 'Gegenprobe: vor dem Löschen steht der Name in der Datei');
  guestDataRemove(db, places, 3);
  db.prepare('DELETE FROM users WHERE id = 3').run();
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  assert.ok(!fs.readFileSync(path.join(dir, 'x.db')).includes(NAME), 'Name nach dem Löschen nicht mehr lesbar');
  assert.ok(!fs.existsSync(path.join(dir, 'x.db-wal')) || !fs.readFileSync(path.join(dir, 'x.db-wal')).includes(NAME), 'auch nicht im Schreibprotokoll');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Zurückspielen einer Sicherung von vor dem Löschen: die Löschliste entfernt Gast und alle Daten erneut', () => {
  const { dir, db, places } = workshop();
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  /** Deletion list for a database (the installation ID is already in the backup). */
  const listFor = (/** @type {DatabaseSync} */ d) => createDeleteList({ db: /** @type {any} */ (d), DATA_DIR: dir, transaction: (/** @type {Function} */ fn) => fn(),
    deleteGuestData: (id) => guestDataRemove(d, places, id) });
  const list = listFor(db);
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  fs.copyFileSync(path.join(dir, 'x.db'), path.join(dir, 'backup.db')); // state before the deletion
  list.rememberGuest(3, NAME);
  guestDataRemove(db, places, 3);
  db.prepare('DELETE FROM users WHERE id = 3').run();
  db.close();
  fs.copyFileSync(path.join(dir, 'backup.db'), path.join(dir, 'x.db')); // restore the backup: the guest is back
  fs.rmSync(path.join(dir, 'x.db-wal'), { force: true });
  const back = new DatabaseSync(path.join(dir, 'x.db'));
  assert.equal(back.prepare('SELECT COUNT(*) AS n FROM users WHERE id = 3').get().n, 1, 'Ausgangslage: Gast ist in der Sicherung');
  assert.equal(back.prepare('SELECT COUNT(*) AS n FROM wishes').get().n, 1, 'Ausgangslage: angenommener Wunsch ist in der Sicherung');
  assert.equal(listFor(back).applyList(), 1);
  assert.equal(back.prepare('SELECT COUNT(*) AS n FROM users WHERE id = 3').get().n, 0, 'Konto wieder weg');
  assert.equal(back.prepare('SELECT COUNT(*) AS n FROM wishes').get().n, 0, 'angenommener Wunsch wieder weg');
  assert.equal(back.prepare('SELECT COUNT(*) AS n FROM projects WHERE person IS NOT NULL OR notes IS NOT NULL').get().n, 0, 'Projekt ohne Gast-Bezug');
  back.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Adressen: Einträge der Pforte sind nach 7 Tagen weg, auch bei einem größeren eingestellten Wert; ältere Anmeldezeilen der App werden gekürzt', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE ip_log (id INTEGER PRIMARY KEY, time INTEGER, kind TEXT, address TEXT, ext_id INTEGER);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  const now = 1_800_000_000, tag = 86400;
  db.prepare('INSERT INTO ip_log (time, kind, address) VALUES (?, ?, ?)').run(now - 6 * tag, 'login_ok', '203.0.113.5');
  db.prepare('INSERT INTO ip_log (time, kind, address) VALUES (?, ?, ?)').run(now - 8 * tag, 'login_ok', '203.0.113.6');
  db.exec("INSERT INTO settings VALUES ('ip_days', '30')");
  assert.equal(roomsIpLog(db, now), 1, 'der 8 Tage alte Eintrag ist weg, der 6 Tage alte bleibt');
  const app = new DatabaseSync(':memory:');
  app.exec(`CREATE TABLE app_log (id INTEGER PRIMARY KEY, user TEXT, text TEXT); INSERT INTO app_log (text) VALUES
    ('Anmeldung: mia von 203.0.113.77'), ('Anmeldung: mia von 203.0.113.0')`);
  assert.equal(addressesShorten(/** @type {any} */ (app)), 1);
  assert.ok(app.prepare('SELECT text FROM app_log').all().every((z) => !/203\.0\.113\.77/.test(String(z.text))), 'keine volle Adresse mehr');
});

test('Fremder Druck ohne Projekt mit gleichem Namen (Werkstatt, später gedruckt) bleibt mit Name, Datei, Vorschau und Archivdatei unverändert', () => {
  const { dir, db, places } = workshop();
  fs.writeFileSync(path.join(dir, 'photos/preview-2.png'), 'y');
  db.exec(`INSERT INTO prints (id, project_id, name, file_name, notes, person, thumb, created_at, cost, grams)
      VALUES (2, NULL, 'vase.3mf', 'vase.3mf', 'eigene Notiz', 'Werkstatt', 'preview-2.png', '2026-12-05 09:00:00', 2, 30),
             (3, NULL, 'Vase', NULL, NULL, NULL, 'preview-1.png', '2026-12-06 09:00:00', 3, 40)`);
  guestDataRemove(db, places, 3);
  const foreign = db.prepare('SELECT name, file_name, thumb, notes, person FROM prints WHERE id = 2').get();
  assert.deepEqual({ ...foreign }, { name: 'vase.3mf', file_name: 'vase.3mf', thumb: 'preview-2.png', notes: 'eigene Notiz', person: 'Werkstatt' },
    'Druck ohne Projekt unangetastet');
  assert.equal(db.prepare('SELECT name FROM prints WHERE id = 3').get().name, 'Vase', 'auch der zweite Druck ohne Projekt');
  assert.ok(fs.existsSync(path.join(dir, 'photos/preview-2.png')), 'Vorschau des fremden Drucks bleibt');
  assert.ok(fs.existsSync(path.join(dir, 'photos/preview-1.png')), 'Vorschau, die ein fremder Druck mitnutzt, bleibt');
  assert.ok(fs.existsSync(path.join(dir, 'archive/vase.3mf')), 'Archivdatei, die ein fremder Druck nennt, bleibt');
  assert.equal(db.prepare('SELECT name FROM prints WHERE id = 1').get().name, NEUTRAL_PRINT, 'der Druck im Projekt des Wunsches ist neutral');
  assert.ok(!fs.existsSync(path.join(dir, 'quarantine/10')), 'Gast-Datei weg');
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- guest names delete ----------
// Deleting a guest removes the log lines and the waiting notices that name them, and nothing of other people. The queue stores each
// message as JSON, so the name is compared with the decoded text. Control: before, LIKE 'Anna: %' on the whole JSON hit nothing.

/** Database with the queue and the log. @param {Array<[string, string]>} queued pairs of type and text @param {string[]} [lines] @returns {any} */
function database(queued, lines = []) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, type TEXT, msg TEXT); CREATE TABLE app_log (id INTEGER PRIMARY KEY, user TEXT, text TEXT)');
  for (const [type, text] of queued) db.prepare('INSERT INTO notify_queue (type, msg) VALUES (?, ?)').run(type, JSON.stringify({ title: 'Neuer Druckwunsch', text }));
  for (const text of lines) db.prepare('INSERT INTO app_log (user, text) VALUES (NULL, ?)').run(text);
  return db;
}
/** Texts still waiting. @param {any} db @returns {string[]} */
const waiting = (db) => db.prepare('SELECT msg FROM notify_queue ORDER BY id').all().map((r) => JSON.parse(r.msg).text);

for (const name of ['Anna', 'Jürgen Öz', 'Ed "Flash" O\'Neil', '100%_Tim', 'A\\B']) {
  test(`waiting notices with the name ${name} are deleted`, () => {
    const db = database([['wish', `${name}: Vase`], ['wish', `Datei von „${name}“ gelöscht`], ['wish', 'Bert: Vase']]);
    namesInLogDelete(db, [name]);
    assert.deepEqual(waiting(db), ['Bert: Vase']);
  });
}

test('only the whole name counts, and only notices about wishes', () => {
  const kept = [['wish', 'Maximal: Vase'], ['wish', 'Max Meier: Vase'], ['wish', '100 Teile: für Max'], ['dry', 'Max: 2 Rollen getrocknet']];
  const db = database([...kept, ['wish', 'Max: Vase']]);
  db.prepare("INSERT INTO notify_queue (type, msg) VALUES ('wish', 'not JSON')").run();
  namesInLogDelete(db, ['Max']);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notify_queue').get().n, kept.length + 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notify_queue WHERE msg LIKE '%\"Max: Vase\"%'").get().n, 0);
});

test('old log lines with the name in brackets go, only for the whole name', () => {
  /** The two lines an earlier version wrote, with and without the area in front. */
  const lines = (name) => [`Reset-Link für Gast 3 (${name}) erzeugt durch chef`, `Gast-Pforte: Wunsch abc für Gast 3 (${name}) eingetragen durch chef`];
  const kept = [...lines('Maximal'), ...lines('Max Meier'), 'Kunde (Max) hat bezahlt'];
  const db = database([], [...lines('Max'), ...kept]);
  namesInLogDelete(db, ['Max']);
  assert.deepEqual(db.prepare('SELECT text FROM app_log ORDER BY id').all().map((r) => r.text), kept);
});

test('login lines of a person whose name starts the same way stay', () => {
  const db = database([], ['Anmeldung: Max angemeldet von 10.0.0.x', 'Anmeldung: Max von 10.0.0.x', 'Anmeldung: Max Meier angemeldet von 10.0.0.x']);
  namesInLogDelete(db, ['Max']);
  assert.deepEqual(db.prepare('SELECT text FROM app_log').all().map((r) => r.text), ['Anmeldung: Max Meier angemeldet von 10.0.0.x']);
});
