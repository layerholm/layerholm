// Delete list (lib/db/delete-list.js) after audit run 6: salted check value without clear names, older unsalted entries still count,
// a broken file does not count as empty (previous version, otherwise error instead of overwriting), merging without duplicates,
// the media package does not restore photos of deleted guests (lib/core/package-info.js). The entries use the English form (kind, name_check,
// salt, gateway_ref); the old German form is tested in delete-list-legacy.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { environment as makeEnvironment } from './delete-list-fixture.mjs';
import { namedChecksum, deleteListRead, deleteListMerge, DELETE_LIST_FILE } from '../../layerholm/lib/db/delete-list.js';
import { createPackageImport, writePackage } from '../../layerholm/lib/core/package-info.js';
import { OLD_KIND_FIELD } from '../legacy/german-data.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

/** The data folder, database and list of one test. @returns {ReturnType<typeof makeEnvironment>} */
const environment = () => makeEnvironment('delete-list-');

test('salted: no clear name, no equal check value for two entries, guest is deleted again after a restore', () => {
  const { dir, db, list } = environment();
  list.rememberGuest(5, 'Gerda');
  list.rememberGuest(6, 'Gerda');
  const raw = fs.readFileSync(path.join(dir, DELETE_LIST_FILE), 'utf8');
  assert.ok(!/gerda/i.test(raw));
  const [a, b] = JSON.parse(raw);
  assert.ok(a.salt && a.salt !== b.salt && a.name_check !== b.name_check, 'every entry has its own salt');
  assert.notEqual(a.name_check, namedChecksum('Gerda'), 'not the unsalted value');
  db.exec("INSERT INTO users VALUES (5, 'gerda', 'guest'), (6, 'Someone Else', 'guest')");
  assert.equal(list.applyList(), 1);
  assert.deepEqual(db.prepare('SELECT id FROM users').all().map((r) => r.id), [6], 'only the guest with the same name is gone, the other person stays');
});

test('after a restore of an older state no deleted number is given out again, and a number of somebody else is not a deleted guest', () => {
  const { dir, db, list } = environment();
  db.exec(`DROP TABLE users; DROP TABLE wishes;
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, role TEXT);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, photo TEXT, file_name TEXT, gateway_ref TEXT)`);
  db.exec("INSERT INTO users VALUES (1, 'chef', 'admin')");
  list.rememberGuest(7, 'Temp');
  list.rememberWish(9);
  const { inst } = /** @type {any} */ (deleteListRead(dir)[0]);
  fs.writeFileSync(path.join(dir, DELETE_LIST_FILE), JSON.stringify([...deleteListRead(dir), { kind: 'guest', id: 900, name_check: 'x', inst: `${inst}-other` }]));
  list.applyList();
  /** Number of the next row. @param {string} sql @returns {number} */
  const next = (sql) => Number(db.prepare(sql).run().lastInsertRowid);
  assert.equal(next("INSERT INTO users (name, role) VALUES ('Fresh', 'guest')"), 8, 'the next guest gets a fresh number; a foreign installation does not count');
  assert.equal(next('INSERT INTO wishes (user_id) VALUES (8)'), 10, 'the next wish, too');
  assert.deepEqual(list.guestIds(), [7]);
  db.exec("INSERT INTO users VALUES (7, 'Somebody', 'guest')"); // a state from before the counters were raised
  assert.deepEqual(list.guestIds(), [], 'the number belongs to somebody else now');
});

test('older entries without salt still count', () => {
  const { dir, db, list } = environment();
  fs.writeFileSync(path.join(dir, DELETE_LIST_FILE), JSON.stringify([{ kind: 'guest', id: 3, name_check: namedChecksum('Paul') }]));
  db.exec("INSERT INTO users VALUES (3, 'Paul', 'guest')");
  assert.equal(list.applyList(), 1);
});

test('broken file: rebuilt from the previous version and the log without loss; if the previous one is broken too, an error instead of "empty"', () => {
  const { dir, list } = environment();
  list.rememberGuest(1, 'A');
  list.rememberGuest(2, 'B'); // now a previous version (only A) lies next to it, the log has both
  fs.writeFileSync(path.join(dir, DELETE_LIST_FILE), '[{"kind":"guest", broken');
  assert.deepEqual(deleteListRead(dir).map((e) => e.id), [1, 2], 'the latest deletion is not lost (before only the previous version)');
  assert.ok(fs.readdirSync(dir).some((f) => /^delete-list\.broken-\d+\.json$/.test(f)), 'broken file kept as a copy');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, DELETE_LIST_FILE), 'utf8')).map((/** @type {any} */ e) => e.id), [1, 2], 'main file repaired');
  list.rememberGuest(3, 'C');
  assert.deepEqual(deleteListRead(dir).map((e) => e.id), [1, 2, 3], 'the next deletion loses nothing');
  fs.writeFileSync(path.join(dir, DELETE_LIST_FILE), '[{"kind":"guest", broken');
  fs.writeFileSync(path.join(dir, 'delete-list.before.json'), 'also broken');
  assert.throws(() => deleteListRead(dir), /beschädigt/);
  assert.throws(() => list.applyList(), /beschädigt/, 'restore stops (trash.js: inside the transaction)');
  assert.throws(() => list.rememberGuest(4, 'D'), /Nicht gelöscht: .*beschädigt/, 'deleting stops instead of replacing the list');
  assert.match(fs.readFileSync(path.join(dir, DELETE_LIST_FILE), 'utf8'), /broken/, 'file unchanged');
});

test('merge: new entries are added, no duplicates, a broken package list is skipped', () => {
  const { dir, list } = environment();
  list.rememberGuest(1, 'A');
  list.rememberCustomer(9, 'K-0009');
  const foreign = path.join(dir, 'package-list.json');
  const own = deleteListRead(dir);
  fs.writeFileSync(foreign, JSON.stringify([...own, { kind: 'customer', id: 10, customer_no: 'K-0010' }]));
  assert.equal(deleteListMerge(dir, foreign), 1);
  assert.deepEqual(deleteListRead(dir).map((e) => e.id), [1, 9, 10]);
  fs.writeFileSync(foreign, 'not json');
  assert.equal(deleteListMerge(dir, foreign), 0);
  assert.equal(deleteListRead(dir).length, 3);
});

test('media package: photos and models without a wish (deleted guest) do not come back, others do', async () => {
  const { dir, db } = environment();
  db.exec("INSERT INTO wishes (id, user_id, photo, file_name) VALUES (1, 7, '1.jpg', 'part.3mf')");
  const source = tempDir('media-');
  for (const f of ['1.jpg', '2.jpg']) fs.writeFileSync(path.join(source, f), 'x');
  fs.mkdirSync(path.join(source, 'q1')); fs.writeFileSync(path.join(source, 'q1', 'part.3mf'), 'x');
  fs.mkdirSync(path.join(source, 'q2')); fs.writeFileSync(path.join(source, 'q2', 'old.3mf'), 'x');
  const tar = path.join(source, 'layerholm-media-2026-11-30.tar');
  const out = fs.createWriteStream(tar);
  await writePackage(out, { dbFile: null, info: { [OLD_KIND_FIELD]: 'media' }, files: [['wish-photos/1.jpg', path.join(source, '1.jpg'), 1],
    ['wish-photos/2.jpg', path.join(source, '2.jpg'), 1], ['quarantine/1/part.3mf', path.join(source, 'q1', 'part.3mf'), 1],
    ['quarantine/2/alt.3mf', path.join(source, 'q2', 'old.3mf'), 1]] });
  await new Promise((r) => out.end(r));
  const imp = createPackageImport({ db: /** @type {any} */ (db), DATA_DIR: dir, HttpError: /** @type {any} */ (Error), trash: /** @type {any} */ ({}), today: () => '2026-11-30' });
  const r = await imp.importFile(tar);
  assert.equal(r.media, true);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'wish-photos')), ['1.jpg']);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'quarantine')), ['1']);
});

test('installation ID: entries count only for data of the same installation (move of foreign data)', () => {
  const { db, list } = environment();
  const own = JSON.parse(/** @type {any} */ (db.prepare("SELECT value FROM settings WHERE key = 'installation_id'").get()).value);
  assert.match(own, /^[0-9a-f]{16}$/, 'created at the start');
  list.rememberGuest(7, 'Testgast');
  db.exec("INSERT INTO users VALUES (7, 'Testgast', 'guest')");
  db.prepare("UPDATE settings SET value = ? WHERE key = 'installation_id'").run(JSON.stringify('foreign0000000000')); // data of another installation
  assert.equal(list.applyList(), 0, 'an own old deletion does not hit foreign data');
  db.prepare("UPDATE settings SET value = ? WHERE key = 'installation_id'").run(JSON.stringify(own));
  assert.equal(list.applyList(), 1, 'own data: applied');
});

test('a wish deleted on its own stays deleted (decision of 01.12.)', () => {
  const { db, list } = environment();
  list.rememberWish(42);
  db.exec("INSERT INTO wishes (id, user_id, photo, file_name) VALUES (42, NULL, NULL, NULL), (43, NULL, NULL, NULL); INSERT INTO wish_messages VALUES (1, 42)");
  assert.equal(list.applyList(), 1);
  assert.deepEqual(db.prepare('SELECT id FROM wishes').all().map((/** @type {any} */ w) => w.id), [43], 'only the deleted wish is gone');
  assert.equal(/** @type {any} */ (db.prepare('SELECT COUNT(*) AS n FROM wish_messages').get()).n, 0, 'with its history');
});
