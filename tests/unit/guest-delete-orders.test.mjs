// Deleting a guest finds what is left of their wishes in every order: the project, the print or the wish itself deleted before the guest
// (K13-1). Self deletion and deletion by the admin share guestDataRemove.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { guestDataRemove } from '../../layerholm/lib/guests/guest-data.js';
import { wishTraceKeep } from '../../layerholm/lib/guests/wish-traces.js';
import { createDeleteList } from '../../layerholm/lib/db/delete-list.js';
import { tempDir } from '../../tools/temp-run.mjs';

const SECRET = /Greta|0170 555|example\.invalid/;

/** A guest with an accepted wish that became a project with a print. */
function guestDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT);
    CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, title TEXT, status TEXT, project_id INTEGER, note TEXT, link TEXT,
      color TEXT, material TEXT, more_colors TEXT, model_id INTEGER, model_from_wish INTEGER, gateway_ref TEXT, planned_id INTEGER);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, notes TEXT, person TEXT, quote_for TEXT, public_token TEXT);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, project_id INTEGER, name TEXT, file_name TEXT, thumb TEXT, notes TEXT, person TEXT);
    CREATE TABLE trash (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, label TEXT, data TEXT NOT NULL);
    CREATE TABLE wish_messages (id INTEGER PRIMARY KEY, wish_id INTEGER, sender TEXT, text TEXT, created_at TEXT)`);
  db.exec(`INSERT INTO users VALUES (3, 'Greta', 'guest');
    INSERT INTO wishes (id, user_id, user_name, title, project_id, note, link) VALUES (10, 3, 'Greta', 'Gretas Schild', 7, 'Tel 0170 555', 'https://example.invalid/m');
    INSERT INTO projects VALUES (7, 'Gretas Schild', 'Tel 0170 555\nhttps://example.invalid/m', 'Greta', 'Greta', 'abc');
    INSERT INTO prints VALUES (20, 7, 'Gretas Schild', 'greta.3mf', NULL, 'Tel 0170 555', 'Greta')`);
  return db;
}
/** Move a row into the trash, as the app does when the workshop deletes it. */
function toTrash(db, table, id) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  db.prepare('INSERT INTO trash (kind, label, data) VALUES (?, ?, ?)').run(table === 'prints' ? 'print' : 'projects', row.name, JSON.stringify({ rows: { [table]: [row] } }));
  db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
}
/** The workshop deletes the wish (route DELETE wishes/:id). */
function deleteWish(db) {
  wishTraceKeep(db, 10);
  db.prepare('DELETE FROM wishes WHERE id = 10').run();
}
/** The workshop deletes the project. @param {DatabaseSync} db @returns {void} */
const projectGone = (db) => toTrash(db, 'projects', 7);
/** The workshop deletes the print. @param {DatabaseSync} db @returns {void} */
const printGone = (db) => toTrash(db, 'prints', 20);
/** What the workshop does before the guest is deleted, in this order. */
const ORDERS = {
  'project deleted first': [projectGone],
  'print deleted first': [printGone],
  'print and project deleted first': [printGone, projectGone],
  'wish deleted first': [deleteWish],
  'wish, then project and print deleted first': [deleteWish, printGone, projectGone],
  'project, then wish deleted first': [projectGone, deleteWish],
  'nothing deleted before': [],
};

for (const [name, before] of Object.entries(ORDERS)) {
  test(`deleting a guest, ${name}: nothing of the guest is left`, () => {
    const db = guestDb();
    for (const step of before) step(db);
    guestDataRemove(db, tempDir('lh-orders-'), 3);
    db.prepare('DELETE FROM users WHERE id = 3').run();
    const all = ['wishes', 'projects', 'prints', 'trash'].map((t) => JSON.stringify(db.prepare(`SELECT * FROM ${t}`).all())).join('\n');
    assert.doesNotMatch(all, SECRET);
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'wish_traces'").get()) assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wish_traces').get().n, 0);
  });
}

test('a wish without account or without anything made from it keeps nothing', () => {
  const db = guestDb();
  db.exec('UPDATE wishes SET project_id = NULL');
  wishTraceKeep(db, 10);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'wish_traces'").get(), undefined);
});

test('restore: the guest deletion runs again for links of a wish the workshop had deleted', () => {
  const db = guestDb(), dir = tempDir('lh-orders-list-');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const list = createDeleteList({ db, DATA_DIR: dir, transaction: (fn) => fn(), deleteGuestData: (id) => guestDataRemove(db, dir, id) });
  deleteWish(db);
  list.rememberGuest(3, 'Greta');
  db.exec('DELETE FROM users'); // accounts stay current: the guest is gone, the restored project and the links are back
  assert.equal(list.applyList(), 1);
  assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM projects').all()), SECRET);
});
