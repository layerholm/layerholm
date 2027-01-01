// Linking a sliced file to a wish with several rows in the parts list: only the reminder of the chosen row is replaced, its row and open quantity go to
// the file, colours are not mixed up and the other reminders (open or ticked) stay. Every test is red with the old link function.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createStockWorkshopTables } from '../../layerholm/lib/inventory/stock-workshop-tables.js';
import { createGatewayWishes } from '../../layerholm/lib/gateway/gateway-wishes.js';
import { createWishMaterial } from '../../layerholm/lib/guests/wish-material.js';
import { createWishState } from '../../layerholm/lib/guests/wish-state.js';
import { partsLoad } from '../../layerholm/lib/guests/wish-parts.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';

/** Nothing to do. @returns {void} */
const nothing = () => { /* not needed */ };

/** App database with an accepted wish of 4x white PLA and its reminder. @returns {any} */
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE planned_prints (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, plate INTEGER, qty INTEGER DEFAULT 1, ticked_qty INTEGER NOT NULL DEFAULT 0,
    filaments TEXT, created_at TEXT, wish_id INTEGER, model_id INTEGER, file TEXT, done INTEGER DEFAULT 0);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, stage TEXT, closed INTEGER DEFAULT 0, handover TEXT, notes TEXT, quote_qty INTEGER);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, project_id INTEGER);`);
  createStockWorkshopTables(db);
  createGatewayWishes({ db, gateway: () => null, notify: nothing, log: nothing }).onDeleted('zzzzzzzzzzzz');
  db.prepare(`INSERT INTO wishes (id, user_name, title, qty, material, color, status, created_at, updated_at)
    VALUES (1, 'Anna', 'Vase', 4, 'PLA', 'Weiß', 'accepted', 'x', 'x')`).run();
  createStockWorkshopTables(db);
  const part = db.prepare('SELECT id FROM wish_parts WHERE wish_id = 1').get().id;
  db.prepare("INSERT INTO planned_prints (name, qty, filaments, created_at, wish_id, wish_part_id) VALUES ('🙋 Vase', 4, '[]', 'x', 1, ?)").run(part);
  return db;
}
/** Services on the database. @param {any} db */
function services(db) {
  /** The wish row. @returns {any} */
  const wish = () => db.prepare('SELECT * FROM wishes WHERE id = 1').get();
  /** No real transaction. */
  const transaction = (/** @type {() => any} */ fn) => fn();
  const state = createWishState({ db, HttpError, transaction });
  const material = createWishMaterial({ db, HttpError, transaction, wishById: wish, wishPublic: (w) => w });
  return { wish, state, material,
    /** Parts list as [qty, color, done]. */
    rows: () => partsLoad(db, wish()).map((r) => [r.qty, r.color, r.done_qty]),
    /** Change the list: keeps the old rows, changes, appends. @param {any[]} parts */
    edit: (parts) => material.handle(1, { parts }),
    /** Reminder of a row (by colour). @param {string} color */
    note: (color) => db.prepare(`SELECT e.* FROM planned_prints e JOIN wish_parts p ON p.id = e.wish_part_id WHERE p.color = ? AND e.file IS NULL AND e.done = 0`).get(color),
    /** A sliced file in the queue. @param {number} qty @param {number} [plate] */
    file: (qty, plate = 1) => Number(db.prepare("INSERT INTO planned_prints (name, qty, plate, filaments, created_at, file) VALUES ('vase', ?, ?, '[\"own\"]', 'x', 'v.3mf')")
      .run(qty, plate).lastInsertRowid),
    /** Link entries to the wish. @param {number[]} ids @param {number} [noteId] */
    link: (ids, noteId) => state.linkPrintFile(wish(), { planned_ids: ids, ...(noteId ? { note_id: noteId } : {}) }),
    /** Printed: the entry is ticked off. @param {number} id */
    tick: (id) => { db.prepare('UPDATE planned_prints SET done = 1 WHERE id = ?').run(id); state.reconcile(); },
    /** Queue entry. @param {number} id */
    entry: (id) => db.prepare('SELECT * FROM planned_prints WHERE id = ?').get(id),
  };
}
/** Split into 2 white + 2 red. @param {any} db @param {ReturnType<typeof services>} s */
function split(db, s) {
  const id = db.prepare('SELECT id FROM wish_parts').get().id;
  s.edit([{ id, qty: 2, material: 'PLA', color: 'Weiß' }, { qty: 2, material: 'PLA', color: 'Rot' }]);
}

test('Verknüpfen ersetzt nur den Merkposten der angetippten Zeile, die Farben bleiben getrennt', () => {
  const db = setup(), s = services(db);
  split(db, s);
  const white = s.note('Weiß'), red = s.note('Rot'), f = s.file(2);
  assert.throws(() => s.link([f]), (e) => e.status === 400 && /mehrere Einträge ohne Datei/.test(e.message), 'ohne Zeile wird nichts erraten');
  s.link([f], white.id);
  assert.equal(s.entry(red.id).qty, 2, 'der rote Merkposten bleibt');
  assert.equal(s.entry(white.id), undefined, 'der weiße ist ersetzt');
  assert.equal(s.entry(f).qty, 2, 'nur die offenen Teile der Zeile');
  s.tick(f);
  assert.deepEqual(s.rows(), [[2, 'Weiß', 2], [2, 'Rot', 0]]);
  assert.equal(s.wish().status, 'accepted');
  const g = s.file(2);
  s.link([g], red.id);
  s.tick(g);
  assert.deepEqual(s.rows(), [[2, 'Weiß', 2], [2, 'Rot', 2]]);
  assert.equal(s.wish().status, 'printed');
});

test('Nachgelegte Zeile nach „Gedruckt“: die Datei bekommt ein Stück, der abgehakte Merkposten bleibt', () => {
  const db = setup(), s = services(db);
  const first = db.prepare('SELECT id FROM wish_parts').get().id;
  s.material.handle(1, { mark: 'all' });
  s.edit([{ id: first, qty: 4, material: 'PLA', color: 'Weiß' }, { qty: 1, material: 'PLA', color: 'Rot' }]);
  const red = s.note('Rot'), done = db.prepare('SELECT id FROM planned_prints WHERE wish_part_id = ?').get(first).id, f = s.file(4);
  s.link([f], red.id);
  assert.ok(s.entry(done), 'der weiße Merkposten bleibt');
  assert.equal(s.entry(f).qty, 1);
  assert.deepEqual(s.rows(), [[4, 'Weiß', 4], [1, 'Rot', 0]]);
  s.tick(f);
  assert.equal(s.wish().status, 'printed');
});

test('Zwei Platten an einer Zeile zählen erst, wenn beide gedruckt sind; Ändern der Liste lässt Filamente und Stand der Datei', () => {
  const db = setup(), s = services(db);
  split(db, s);
  const red = s.note('Rot'), a = s.file(2, 1), b = s.file(2, 2);
  s.link([a, b], red.id);
  s.tick(a);
  assert.deepEqual(s.rows(), [[2, 'Weiß', 0], [2, 'Rot', 0]], 'eine von zwei Platten');
  const [w, r] = db.prepare('SELECT id FROM wish_parts ORDER BY position').all().map((x) => x.id);
  s.edit([{ id: w, qty: 2, material: 'PLA', color: 'Blau' }, { id: r, qty: 2, material: 'PLA', color: 'Rot' }]);
  assert.equal(s.entry(b).filaments, '["own"]', 'Filamente aus der Datei bleiben');
  assert.equal(s.entry(a).done, 1, 'gedruckte Platte bleibt gedruckt');
  s.tick(b);
  assert.deepEqual(s.rows()[1], [2, 'Rot', 2]);
});

test('Entfernte Zeile: die verknüpfte Datei bleibt in der Warteschlange und gehört nicht mehr zum Wunsch', () => {
  const db = setup(), s = services(db);
  split(db, s);
  const f = s.file(2);
  s.link([f], s.note('Rot').id);
  s.edit([{ id: db.prepare('SELECT id FROM wish_parts ORDER BY position').get().id, qty: 2, material: 'PLA', color: 'Weiß' }]);
  assert.equal(s.entry(f)?.wish_id, null);
  assert.equal(s.entry(f)?.wish_part_id, null);
});
