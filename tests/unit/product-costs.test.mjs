// What finished pieces cost (lib/inventory/product-costs.js): moving average, frozen cost of a booking that takes out, unknown cost, shared plates,
// parts, prints of a project. Every number is worked out by hand in the comments.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createProductTables } from '../../layerholm/lib/inventory/product-tables.js';
import { variantCosts, freezeCost, printCostPerPiece, reservedCosts } from '../../layerholm/lib/inventory/product-costs.js';

const PRINTS_SQL = 'CREATE TABLE prints (id INTEGER PRIMARY KEY, review INTEGER DEFAULT 0, success INTEGER DEFAULT 1, parts_ok INTEGER,'
  + ' parts_total INTEGER, date TEXT, cost_total REAL, project_id INTEGER, created_at TEXT)';
let seconds = 0;
/** A new booking moment, one second after the last. */
const stamp = () => new Date(Date.UTC(2026, 2, 1, 10, 0, ++seconds)).toISOString();

/** A product with one variant, optionally with parts [name, pieces per product]. */
function product(db, grams = null, parts = []) {
  const id = Number(db.prepare('INSERT INTO products (name, piece_g, created_at) VALUES (?, ?, ?)').run('P', grams, stamp()).lastInsertRowid);
  const variant = Number(db.prepare('INSERT INTO product_variants (product_id, name) VALUES (?, ?)').run(id, '').lastInsertRowid);
  const insert = db.prepare('INSERT INTO product_parts (product_id, name, per_product) VALUES (?, ?, ?)');
  return { variant, ids: parts.map(([name, per]) => Number(insert.run(id, name, per).lastInsertRowid)) };
}

/** A print with rows [variant, pieces, part]. */
function print(db, cost, rows, over = {}) {
  const p = { date: '2026-03-01', success: 1, parts_ok: null, parts_total: null, project_id: null, ...over };
  const id = Number(db.prepare('INSERT INTO prints (date, cost_total, success, parts_ok, parts_total, project_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(p.date, cost, p.success, p.parts_ok, p.parts_total, p.project_id, stamp()).lastInsertRowid);
  const insert = db.prepare('INSERT INTO print_products (print_id, variant_id, product_part_id, qty) VALUES (?, ?, ?, ?)');
  for (const [variant, qty, part = 0] of rows) insert.run(id, variant, part, qty);
  return id;
}

/** A booking; a booking that takes out is frozen like the server does. */
function move(db, variant, kind, qty, over = {}) {
  const m = { date: '2026-03-01', project_id: null, unit_cost: null, ...over };
  const id = Number(db.prepare('INSERT INTO product_moves (variant_id, kind, qty, date, project_id, created_at, unit_cost) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(variant, kind, qty, m.date, m.project_id, stamp(), m.unit_cost).lastInsertRowid);
  freezeCost(db, id);
  return db.prepare('SELECT * FROM product_moves WHERE id = ?').get(id);
}

/** A database with the product tables and as much of prints as the computation reads, with the helpers bound to it. */
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(PRINTS_SQL);
  createProductTables(db);
  return { db, product: product.bind(null, db), print: print.bind(null, db), move: move.bind(null, db),
    cost: (/** @type {number} */ variant) => variantCosts(db).get(variant) };
}

/** Compare amounts to a millionth. */
const near = (got, want, what) => assert.ok(Math.abs(got - want) < 1e-6, `${what}: ${got} statt ${want}`);

test('moving average, frozen cost of a sale, later prints do not change it, taking it back restores the stock', () => {
  const t = setup(), { variant } = t.product();
  t.print(2.0, [[variant, 4]]);
  t.print(2.4, [[variant, 8]]);
  near(t.cost(variant).unit_cost, 4.4 / 12, 'Schnitt 4,40 € / 12');
  assert.equal(t.cost(variant).value, 4.4);
  assert.deepEqual(t.cost(variant).plates.map((p) => [p.pieces, Math.round(p.per_piece * 100)]), [[8, 30], [4, 50]], 'volle gegen kleinere Platte');
  const sale = t.move(variant, 'sold', 3, { project_id: 7 });
  near(sale.unit_cost, 4.4 / 12, 'eingefroren');
  near(sale.unit_cost * (sale.qty - sale.cost_unknown), 1.1, '3 Stück = 1,10 €');
  t.print(3.0, [[variant, 3]]);
  near(t.cost(variant).unit_cost, (3.3 + 3.0) / 12, 'neuer Schnitt 6,30 / 12');
  near(t.db.prepare('SELECT unit_cost FROM product_moves WHERE id = ?').get(sale.id).unit_cost, 4.4 / 12, 'alte Buchung unverändert');
  t.db.prepare('DELETE FROM product_moves WHERE id = ?').run(sale.id);
  near(t.cost(variant).value, 7.4, 'Rücknahme: 2,00 + 2,40 + 3,00');
  near(t.cost(variant).unit_cost, 7.4 / 15, '7,40 / 15');
});

test('unknown cost is never 0: opening stock without price, a print without costs; unknown pieces leave first', () => {
  const t = setup(), { variant } = t.product();
  t.move(variant, 'opening', 5);
  assert.equal(t.cost(variant).unit_cost, null);
  assert.equal(t.cost(variant).unknown_cost, 5);
  t.print(0, [[variant, 2]]);
  assert.equal(t.cost(variant).unknown_cost, 7, 'ein Druck ohne Kosten ist unbekannt');
  t.move(variant, 'opening', 2, { unit_cost: 1.5 });
  near(t.cost(variant).unit_cost, 1.5, 'nur die bekannten');
  assert.equal(t.cost(variant).value, 3);
  const taken = t.move(variant, 'sold', 8);
  assert.equal(taken.cost_unknown, 7);
  near(taken.unit_cost, 1.5, 'das eine bekannte Stück');
  assert.equal(t.cost(variant).unknown_cost, 0);
  assert.equal(t.cost(variant).value, 1.5);
});

test('a failed plate adds nothing, a partly good one is split over the good pieces only', () => {
  const t = setup(), { variant } = t.product();
  t.print(9.9, [[variant, 8]], { success: 0 });
  assert.equal(t.cost(variant).unit_cost, null);
  t.print(2.4, [[variant, 8]], { success: 0, parts_ok: 6, parts_total: 8 });
  near(t.cost(variant).unit_cost, 0.4, '2,40 € / 6 gute Stück');
  t.print(5, [[variant, 4]], { success: 0, parts_ok: 0, parts_total: 4 });
  near(t.cost(variant).value, 2.4, '0 gute Stück: nichts');
});

test('several products on one plate: by grams when every one has a weight, else by pieces', () => {
  const t = setup(), a = t.product(10), b = t.product(40);
  t.print(3.0, [[a.variant, 4], [b.variant, 2]]);
  near(t.cost(a.variant).unit_cost, 0.25, '4×10 g von 120 g = 1,00 € / 4');
  near(t.cost(b.variant).unit_cost, 1.0, '2×40 g = 2,00 € / 2');
  assert.equal(t.cost(a.variant).share_basis, 'grams');
  const c = t.product(), d = t.product(40);
  t.print(3.0, [[c.variant, 4], [d.variant, 2]]);
  near(t.cost(c.variant).unit_cost, 0.5, 'nach Stück: 4 von 6 = 2,00 € / 4');
  near(t.cost(d.variant).unit_cost, 0.5, '2 von 6 = 1,00 € / 2');
  assert.equal(t.cost(c.variant).share_basis, 'pieces');
  assert.equal(printCostPerPiece(t.db).size, 4);
});

test('a product of parts costs the sum of its parts', () => {
  const t = setup(), { variant, ids: [box, lid] } = t.product(null, [['Box', 1], ['Deckel', 2]]);
  t.print(4.0, [[variant, 4, box]]);
  assert.equal(t.cost(variant).value, 0, 'ohne Deckel noch kein Produkt');
  t.print(2.0, [[variant, 8, lid]]);
  near(t.cost(variant).unit_cost, 1.5, '1,00 € Box + 2 × 0,25 €');
  near(t.cost(variant).value, 6, '4 × 1,50 €');
});

test('a print that belongs to a project: its cost is not charged to the same project again, and others are told', () => {
  const t = setup(), { variant } = t.product();
  t.print(2.0, [[variant, 4]], { project_id: 1 });
  const same = t.move(variant, 'sold', 2, { project_id: 1 });
  near(same.unit_cost, 0, 'steht schon beim Druck');
  near(same.cost_own, 1.0, '2 × 0,50 € stehen schon dort');
  const other = t.move(variant, 'sold', 2, { project_id: 2 });
  near(other.unit_cost, 0.5, 'anderes Projekt zahlt');
  near(other.cost_elsewhere, 1.0, 'und erfährt, dass es schon woanders steht');
});

test('rounding: thirds add up to the print', () => {
  const t = setup(), { variant } = t.product();
  t.print(1.0, [[variant, 3]]);
  const one = t.move(variant, 'sold', 1), two = t.move(variant, 'sold', 2);
  assert.equal(Math.round((one.unit_cost + two.unit_cost * 2) * 100) / 100, 1);
  near(t.cost(variant).value, 0, 'nichts mehr da');
});

test('more taken than there is: the missing pieces are unknown and the next print fills them up', () => {
  const t = setup(), { variant } = t.product();
  const short = t.move(variant, 'sold', 2);
  assert.equal(short.cost_unknown, 2);
  t.print(3.0, [[variant, 3]]);
  near(t.cost(variant).value, 1.0, '2 Stück füllen das Minus, 1 bleibt');
  near(t.cost(variant).unit_cost, 1.0, '1,00 € je Stück');
});

/** What a booking added to its project. */
const paid = (/** @type {any} */ m) => (m.unit_cost || 0) * (m.qty - m.cost_unknown);

test('a project takes its own pieces first: they cost nothing again, the pool keeps the money of the others', () => {
  const t = setup(), { variant } = t.product();
  t.print(2.84, [[variant, 4]]);
  t.print(2.84, [[variant, 4]], { project_id: 1 });
  const own = t.move(variant, 'sold', 4, { project_id: 1 });
  near(paid(own), 0, 'steht ganz beim Druck');
  near(own.cost_own, 2.84, 'die eigenen 4 Stück');
  near(own.cost_elsewhere, 0, 'nichts von anderen');
  near(t.cost(variant).value, 2.84, 'die freien 4 Stück');
});

test('taking out neither loses nor invents money: free pieces go before those of other projects', () => {
  const t = setup(), { variant } = t.product();
  t.print(4, [[variant, 4]]);
  t.print(2, [[variant, 4]], { project_id: 1 });
  t.print(8, [[variant, 4]], { project_id: 2 });
  const loose = t.move(variant, 'sold', 2);
  near(paid(loose), 2, 'freie Stück, keine Projektkosten');
  const one = t.move(variant, 'sold', 6, { project_id: 1 });
  near(paid(one), 2, 'eigene 4 kosten nichts, 2 freie zu 1,00 €');
  near(one.cost_own, 2, 'selbst gedruckt');
  const two = t.move(variant, 'sold', 4, { project_id: 2 });
  near(paid(two), 0, 'auch Projekt 2 hat noch alle eigenen');
  near(paid(loose) + paid(one) + paid(two), 4, 'zusammen der freie Druck');
  near(t.cost(variant).value, 0, 'nichts mehr da');
});

test('without own or free pieces a project pays the average of the others and hears of it', () => {
  const t = setup(), { variant } = t.product();
  t.print(2, [[variant, 4]], { project_id: 1 });
  t.print(8, [[variant, 4]], { project_id: 2 });
  const third = t.move(variant, 'sold', 4, { project_id: 3 });
  near(paid(third), 5, '4 × 10 € / 8');
  near(third.cost_elsewhere, 5, 'steht schon bei anderen');
  near(t.cost(variant).value, 5, 'der Rest');
  t.db.prepare('DELETE FROM product_moves WHERE id = ?').run(third.id);
  near(t.cost(variant).value, 10, 'zurückgelegt: alles wieder da');
});

test('own pieces of unknown cost stay with their project and stay unknown', () => {
  const t = setup(), { variant } = t.product();
  t.print(2, [[variant, 2]]);
  t.print(0, [[variant, 2]], { project_id: 1 });
  const own = t.move(variant, 'sold', 2, { project_id: 1 });
  assert.equal(own.cost_unknown, 2);
  assert.equal(own.unit_cost, null);
  near(t.cost(variant).value, 2, 'die freien bleiben');
  assert.equal(t.cost(variant).unknown_cost, 0);
});

test('reservations take in their order, each project its own pieces', () => {
  const t = setup(), { variant } = t.product();
  t.print(4, [[variant, 4]]);
  t.print(2, [[variant, 4]], { project_id: 1 });
  const other = t.move(variant, 'reserved', 4, { project_id: 2 }), own = t.move(variant, 'reserved', 4, { project_id: 1 });
  const prices = reservedCosts(t.db);
  near(prices.get(other.id).per, 1, 'Projekt 2 nimmt die freien');
  near(prices.get(own.id).per, 0, 'Projekt 1 hat seine noch');
});

test('a product of parts takes the parts of the same project; only the free part costs it again', () => {
  const t = setup(), { variant, ids: [box, lid] } = t.product(null, [['Box', 1], ['Deckel', 1]]);
  t.print(4, [[variant, 2, box]]);
  t.print(2, [[variant, 2, box]], { project_id: 1 });
  t.print(1, [[variant, 2, lid]], { project_id: 1 });
  const own = t.move(variant, 'sold', 2, { project_id: 1 });
  near(paid(own), 0, 'Box und Deckel aus den eigenen Drucken');
  near(own.cost_own, 3, '2,00 € + 1,00 €');
  t.print(3, [[variant, 2, lid]], { project_id: 2 });
  const mixed = t.move(variant, 'sold', 2, { project_id: 2 });
  near(paid(mixed), 4, 'die freien Boxen, der eigene Deckel nicht noch einmal');
  near(mixed.cost_own, 3, 'sein Deckeldruck');
});

test('a booking changed or entered later costs what it would have cost in time; project and stock add up to the prints', () => {
  const t = setup(), { variant } = t.product();
  t.print(10, [[variant, 10]], { date: '2026-03-01' });
  const sale = t.move(variant, 'sold', 8, { project_id: 7, date: '2026-03-02' });
  t.print(30, [[variant, 10]], { date: '2026-03-03' });
  /** Money of the project and of the stock. */
  const both = () => t.db.prepare('SELECT SUM(unit_cost * qty) AS s FROM product_moves').get().s + t.cost(variant).value;
  for (const qty of [9, 8]) {
    t.db.prepare('UPDATE product_moves SET qty = ? WHERE id = ?').run(qty, sale.id);
    freezeCost(t.db, sale.id);
    near(t.db.prepare('SELECT unit_cost FROM product_moves WHERE id = ?').get(sale.id).unit_cost, 1, `${qty} Stück: 10,00 € / 10`);
    near(both(), 40, `${qty} Stück: Projekt und Lager`);
  }
  t.db.prepare('DELETE FROM product_moves').run();
  near(t.move(variant, 'sold', 8, { project_id: 7, date: '2026-03-02' }).unit_cost, 1, 'nachgetragen mit dem Datum zwischen den Drucken');
  near(both(), 40, 'nachgetragen: Projekt und Lager');
});

test('a booking dated before its pieces takes the cost of the pieces that make up for it', () => {
  const t = setup(), { variant } = t.product();
  t.print(10, [[variant, 10]], { date: '2026-03-05' });
  const sale = t.move(variant, 'sold', 4, { project_id: 7, date: '2026-03-01' });
  near(sale.unit_cost, 1, 'nicht unbekannt, nur weil das Datum davor liegt');
  assert.equal(sale.cost_unknown, 0);
});
