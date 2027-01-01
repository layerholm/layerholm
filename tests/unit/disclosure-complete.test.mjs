// Disclosure under Art. 15: a guest gets the shipping data of their project, a customer the cost contributions and the booking notes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { guestInfo } from '../../layerholm/lib/guests/guest-info.js';
import { infoWork } from '../../layerholm/lib/guests/customer-info.js';
import { guestDataRemove } from '../../layerholm/lib/guests/guest-data.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** An object under the names people read. @param {...[string, unknown]} pairs @returns {Record<string, unknown>} */
const named = (...pairs) => Object.fromEntries(pairs);

test('guest disclosure: shipping service, tracking number and day of the project of a wish', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, title TEXT, project_id INTEGER);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, stage TEXT, person TEXT, created_at TEXT);
    CREATE TABLE project_slips (project_id INTEGER, carrier TEXT, tracking_no TEXT, shipped_on TEXT);
    INSERT INTO users VALUES (3, 'Gisela', 'guest');
    INSERT INTO wishes VALUES (1, 3, 'Vase', 7);
    INSERT INTO projects VALUES (7, 'Vase', NULL, NULL, NULL);
    INSERT INTO project_slips VALUES (7, 'DHL', 'PKG-1', '2026-12-01')`);
  const info = /** @type {any} */ (guestInfo(db, 3, ''));
  assert.deepEqual({ ...info.wishes[0].project['Versand'] }, named(['Versanddienst', 'DHL'], ['Sendungsnummer', 'PKG-1'], ['Versanddatum', '2026-12-01']));
});

test('customer disclosure: cost contributions and notes on bookings of their projects only', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE overhead_contributions (id INTEGER PRIMARY KEY, date TEXT, amount REAL, person TEXT, note TEXT, project_id INTEGER);
    CREATE TABLE product_moves (id INTEGER PRIMARY KEY, date TEXT, qty INTEGER, note TEXT, project_id INTEGER);
    INSERT INTO overhead_contributions VALUES (1, '2026-12-02', 5, 'Zora', NULL, 7), (2, '2026-12-02', 9, 'Fremd', NULL, 8);
    INSERT INTO product_moves VALUES (1, '2026-12-03', 2, 'Für Zora zurückgelegt', 7), (2, '2026-12-03', 1, NULL, 7), (3, '2026-12-03', 1, 'Fremd', 8)`);
  const work = infoWork(db, [7]);
  assert.deepEqual(work['Unkostenbeiträge'], [named(['Datum', '2026-12-02'], ['Betrag', 5], ['Name', 'Zora'])]);
  assert.deepEqual(work['Buchungsnotizen'], [named(['Datum', '2026-12-03'], ['Menge', 2], ['Notiz', 'Für Zora zurückgelegt'])]);
});

test('customer disclosure: names of the work steps and shop orders of their projects only', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE projects (id INTEGER PRIMARY KEY, created_at TEXT);
    CREATE TABLE project_work_steps (id INTEGER PRIMARY KEY, project_id INTEGER, name TEXT, minutes REAL);
    CREATE TABLE slip_steps (id INTEGER PRIMARY KEY, project_id INTEGER, name TEXT);
    CREATE TABLE shop_orders (id INTEGER PRIMARY KEY, channel TEXT, order_no TEXT, order_date TEXT, order_total REAL, project_id INTEGER, project_at TEXT);
    INSERT INTO projects VALUES (7, 'a'), (8, 'a');
    INSERT INTO project_work_steps VALUES (1, 7, 'Gravur für Zora', 12), (2, 8, 'Fremd', 5);
    INSERT INTO slip_steps VALUES (1, 7, 'Einpacken für Zora');
    INSERT INTO shop_orders VALUES (1, 'etsy', 'E-1', '2026-12-01', 20, 7, 'a'), (2, 'etsy', 'E-2', '2026-12-01', 20, 7, 'other project'), (3, 'etsy', 'E-3', NULL, 1, 8, 'a')`);
  const work = infoWork(db, [7]);
  assert.deepEqual(work['work_steps'], [{ project_id: 7, name: 'Gravur für Zora' }, { project_id: 7, name: 'Einpacken für Zora' }]);
  assert.deepEqual(work['shop_orders'], [{ project_id: 7, channel: 'etsy', order_no: 'E-1', order_date: '2026-12-01', order_total: 20 }]);
});

/** Minimal tables of a guest with one project and one foreign project. @returns {DatabaseSync} */
function guestWithMoney() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, title TEXT, project_id INTEGER);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, stage TEXT, person TEXT, created_at TEXT);
    CREATE TABLE overhead_contributions (id INTEGER PRIMARY KEY, date TEXT, amount REAL, person TEXT, note TEXT, project_id INTEGER);
    CREATE TABLE product_moves (id INTEGER PRIMARY KEY, date TEXT, qty INTEGER, note TEXT, project_id INTEGER);
    INSERT INTO users VALUES (3, 'Gisela', 'guest');
    INSERT INTO wishes VALUES (1, 3, 'Vase', 7), (2, 3, 'Haken', 9);
    INSERT INTO projects VALUES (7, 'Vase', NULL, NULL, NULL), (9, 'Haken', NULL, NULL, NULL), (8, 'Fremd', NULL, NULL, NULL);
    INSERT INTO overhead_contributions VALUES (1, '2026-12-02', 5, 'Gisela', 'bar', 7), (2, '2026-12-02', 9, 'Fremd', NULL, 8);
    INSERT INTO product_moves VALUES (1, '2026-12-03', 2, 'Für Gisela zurückgelegt', 7), (2, '2026-12-03', 1, 'Fremd', 8)`);
  return db;
}

test('guest disclosure: cost contributions and booking notes of the guest projects only', () => {
  const info = /** @type {any} */ (guestInfo(guestWithMoney(), 3, ''));
  const [vase, hook] = info.wishes.map((/** @type {any} */ w) => w.project);
  assert.deepEqual(vase['Unkostenbeiträge'], [named(['Datum', '2026-12-02'], ['Betrag', 5], ['Name', 'Gisela'], ['Notiz', 'bar'])]);
  assert.deepEqual(vase['Buchungsnotizen'], [named(['Datum', '2026-12-03'], ['Menge', 2], ['Notiz', 'Für Gisela zurückgelegt'])]);
  assert.equal('Unkostenbeiträge' in hook || 'Buchungsnotizen' in hook, false, 'no empty lists');
  assert.equal(JSON.stringify(info).includes('Fremd'), false);
});

test('deleting a guest still cleans the cost contributions and booking notes: a field that only names the guest is emptied', () => {
  const db = guestWithMoney();
  db.exec(`ALTER TABLE wishes ADD COLUMN user_name TEXT; ALTER TABLE wishes ADD COLUMN status TEXT; ALTER TABLE wishes ADD COLUMN planned_id INTEGER;
    ALTER TABLE wishes ADD COLUMN photo TEXT; ALTER TABLE wishes ADD COLUMN file_name TEXT; ALTER TABLE wishes ADD COLUMN note TEXT; ALTER TABLE wishes ADD COLUMN link TEXT;
    ALTER TABLE wishes ADD COLUMN answer TEXT; ALTER TABLE wishes ADD COLUMN purpose TEXT;
    ALTER TABLE wishes ADD COLUMN guest_reply TEXT; ALTER TABLE projects ADD COLUMN notes TEXT;
    CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER, last_seen TEXT);
    CREATE TABLE wish_messages (id INTEGER PRIMARY KEY, wish_id INTEGER, sender TEXT, text TEXT, created_at TEXT)`);
  db.exec("UPDATE overhead_contributions SET note = 'Gisela' WHERE id = 1; UPDATE product_moves SET note = 'Gisela' WHERE id = 1");
  guestDataRemove(db, tempDir('gd-'), 3);
  const texts = [db.prepare('SELECT person, note FROM overhead_contributions WHERE project_id = 7').all(), db.prepare('SELECT note FROM product_moves WHERE project_id = 7').all()];
  assert.equal(JSON.stringify(texts).includes('Gisela'), false);
});
