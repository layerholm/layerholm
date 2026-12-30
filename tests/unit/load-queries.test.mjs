// How often the database is asked on a large stock: the maintenance overview and the year sum once until something changes, the
// reminder list with the same number of reads for one invoice as for many, and the two indexes that carry the sums. No time limits.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema, ensureIndexes } from '../../layerholm/lib/db/schema.js';
import { COUNTERS_SQL, createMaintenance } from '../../layerholm/lib/core/maintenance.js';
import { createPrintCosts } from '../../layerholm/lib/printing/print-costs.js';
import { createEvaluations } from '../../layerholm/lib/billing/evaluations.js';
import { createDunning } from '../../layerholm/lib/billing/dunning.js';
import { createProductTables } from '../../layerholm/lib/inventory/product-tables.js';
import { reservedCosts, variantCosts } from '../../layerholm/lib/inventory/product-costs.js';
import { consumptionCounts } from '../../layerholm/lib/inventory/spool-booking.js';
import { zoneSqlRegister } from '../../layerholm/lib/core/time-zone.js';
import { keptUntilChange } from '../../layerholm/lib/util/change-cache.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { HttpError } from './http-fakes.mjs';

/** Database with the real schema. @param {string} [file] @returns {DatabaseSync} */
function database(file = ':memory:') {
  const db = new DatabaseSync(file);
  zoneSqlRegister(db);
  setupSchema(db);
  return db;
}

/** Record the SQL of every statement prepared from now on. @param {DatabaseSync} db @returns {string[]} */
function record(db) {
  const seen = [], prepare = db.prepare.bind(db);
  /** Note the text, then prepare as usual. @param {string} sql */
  db.prepare = (sql) => { seen.push(sql); return prepare(sql); };
  return seen;
}

/** The plan of a query as one text. @param {DatabaseSync} db @param {string} sql @returns {string} */
const plan = (db, sql) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((r) => r.detail).join(' | ');

test('maintenance counters and the taken-back check are answered by their indexes, also on a database from before', () => {
  const db = database();
  assert.doesNotMatch(plan(db, COUNTERS_SQL.replace('?', '1')), /COVERING INDEX/, 'a database from before this change');
  ensureIndexes(db);
  assert.match(plan(db, COUNTERS_SQL.replace('?', '1')), /COVERING INDEX prints_printer_sums/);
  assert.match(plan(db, `SELECT SUM(delta_g) FROM usage_log WHERE ${consumptionCounts()}`), /usage_log_undo/);
});

test('a kept value is computed again after a write, a write from outside and a new stamp, never kept in a transaction', () => {
  const file = path.join(tempDir('lh-kept-'), 'k.db'), db = new DatabaseSync(file);
  db.exec('CREATE TABLE t (n INTEGER)');
  let day = 'a', runs = 0;
  const get = keptUntilChange(db, () => day, () => { runs++; return db.prepare('SELECT COUNT(*) AS n FROM t').get().n; });
  assert.deepEqual([get(), get(), runs], [0, 0, 1]);
  db.exec('INSERT INTO t VALUES (1)');
  assert.deepEqual([get(), get(), runs], [1, 1, 2]);
  const other = new DatabaseSync(file);
  other.exec('INSERT INTO t VALUES (2)');
  other.close();
  assert.deepEqual([get(), runs], [2, 3]);
  day = 'b';
  assert.deepEqual([get(), runs], [2, 4]);
  db.exec('BEGIN; INSERT INTO t VALUES (3)');
  assert.equal(get(), 3);
  db.exec('ROLLBACK');
  assert.equal(get(), 2);
  db.close();
});

test('several questions about maintenance calculate once; a new print counts at once', () => {
  const db = database();
  db.exec('DELETE FROM printers');
  const printer = Number(db.prepare("INSERT INTO printers (name, active) VALUES ('P', 1)").run().lastInsertRowid);
  const maintenance = createMaintenance(/** @type {any} */ ({ db, HttpError, today: () => '2026-12-28' }));
  db.prepare("INSERT INTO maint_tasks (printer_id, title, every_hours) VALUES (?, 'T', 1)").run(printer);
  const seen = record(db);
  /** How often the prints were counted so far. @returns {number} */
  const runs = () => seen.filter((sql) => sql === COUNTERS_SQL).length;
  const first = /** @type {any[]} */ (maintenance.list());
  maintenance.dueCount();
  first[0].tasks.length = 0; // a caller's own copy
  assert.equal(/** @type {any[]} */ (maintenance.list(printer))[0].tasks.length, 1);
  assert.equal(runs(), 1);
  db.prepare("INSERT INTO prints (name, date, duration_s, printer_id) VALUES ('x', '2026-12-28', 7200, ?)").run(printer);
  assert.equal(maintenance.dueCount(), 1);
  assert.equal(runs(), 2);
});

test('the bookings of the finished pieces are replayed once until something changes; a new booking counts at once', () => {
  const db = database(), now = new Date().toISOString();
  createProductTables(db);
  db.exec("INSERT INTO products (id, name, created_at) VALUES (1, 'Vase', '')");
  db.exec("INSERT INTO product_variants (id, product_id, name) VALUES (1, 1, 'Rot')");
  /** Opening stock at this price. @param {number} price */
  const book = (price) => db.prepare(`INSERT INTO product_moves (variant_id, kind, qty, unit_cost, date, created_at)
    VALUES (1, 'opening', 10, ?, '2026-12-01', ?)`).run(price, now);
  book(2);
  const seen = record(db);
  for (let i = 0; i < 3; i++) assert.equal(variantCosts(db).get(1)?.unit_cost, 2);
  for (let i = 0; i < 3; i++) assert.equal(reservedCosts(db).size, 0);
  assert.equal(seen.filter((sql) => sql.startsWith('SELECT * FROM product_moves ORDER BY')).length, 2, 'once per figure, not once per question');
  book(4);
  assert.equal(variantCosts(db).get(1)?.unit_cost, 3);
  db.close();
});

test('the print hours of the last year are added up once for all printers', () => {
  const db = database();
  for (const name of ['A', 'B', 'C']) db.prepare('INSERT INTO printers (name, active) VALUES (?, 1)').run(name);
  const core = /** @type {any} */ ({ db, getSettings: () => ({}), getRow: (t, id) => db.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(id), pv: {} });
  createPrintCosts(core);
  const seen = record(db);
  core.ratesOverview();
  assert.equal(seen.filter((sql) => sql.includes('SUM(duration_s),0) AS s FROM prints WHERE date >=')).length, 1);
});

/** Reads of the reminder list with this many overdue invoices. @param {number} count @returns {Promise<{ reads: number, list: any[] }>} */
async function reminderList(count) {
  const db = database();
  db.exec(`CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY, no TEXT, type TEXT, project_id INTEGER, customer_id INTEGER, date TEXT, total REAL,
    ref_id INTEGER, cancelled_by INTEGER, keep_fees INTEGER, data TEXT, due_date TEXT, is_test INTEGER)`);
  let list = [];
  const open = { status: 'overdue', open: 10, fees_open: 0, due_date: '2026-01-01' };
  const dunning = createDunning(/** @type {any} */ ({ db, HttpError, today: () => '2026-06-01', getSettings: () => ({}), send: (_r, _s, body) => { list = body.items; },
    invoiceMod: { loadMaps: () => ({}), status: () => open, receiptInfo: () => ({ to: {} }) } }));
  for (let id = 1; id <= count; id++) {
    db.prepare("INSERT INTO invoices (id, no, type, date, total, due_date) VALUES (?, 'R', 'invoice', '2026-01-01', 10, '2026-01-01')").run(id);
    db.prepare("INSERT INTO dunnings (invoice_id, level, date, pay_until, fee, open_amount) VALUES (?, 1, '2026-02-01', '2026-02-10', 0, 10)").run(id);
  }
  const seen = record(db);
  await dunning.handle({ method: 'GET', url: '/api/invoices/reminder-list' }, {}, ['invoices', 'reminder-list']);
  return { reads: seen.length, list };
}

test('the reminder list asks the database as often for twenty invoices as for one', async () => {
  const one = await reminderList(1), many = await reminderList(20);
  assert.equal(many.list.length, 20);
  assert.equal(many.reads, one.reads);
  assert.deepEqual([many.list[19].next_level, many.list[19].last.level, many.list[19].customer_kind], [2, 1, 'private']);
});

/** Database that counts how often the manufacturer of a stocked spool is read. @param {DatabaseSync} db @param {{ n: number }} reads @returns {any} */
function countingStock(db, reads) {
  /** Rows of the stock with a counting manufacturer, every other query unchanged. @param {string} sql */
  const prepare = (sql) => {
    const st = db.prepare(sql);
    if (!/^SELECT \* FROM spools WHERE status/.test(sql)) return st;
    /** The row with a manufacturer that counts its reads. @param {any} row */
    const counting = ({ manufacturer, ...row }) => Object.defineProperty(row, 'manufacturer', { get() { reads.n += 1; return manufacturer; } });
    return { all: () => st.all().map(counting) };
  };
  return { prepare, exec: (/** @type {string} */ sql) => db.exec(sql) };
}

test('the range per type looks at every spool once, not once per type', () => {
  const db = database(), kinds = 40, reads = { n: 0 };
  const day = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10); // 20 days ago: a range needs 14 days of consumption
  for (let i = 0; i < kinds; i++) {
    const id = Number(db.prepare("INSERT INTO spools (manufacturer, material, color, weight_g, remaining_g) VALUES ('M', 'PLA', ?, 1000, 500)").run(`c${i}`).lastInsertRowid);
    db.prepare('INSERT INTO usage_log (spool_id, date, delta_g) VALUES (?, ?, -100)').run(id, day);
  }
  const core = { db: countingStock(db, reads), effRemaining: (/** @type {any} */ s) => s.remaining_g, today: () => day, getSettings: () => ({}),
    publicSettings: () => ({}), ratesOverview: () => ({}) };
  createEvaluations(/** @type {any} */ (core));
  const { reach } = /** @type {any} */ (core).insights();
  assert.equal(reach.length, 10, 'the ten scarcest types');
  assert.equal(reach[0].remaining_g, 500);
  assert.ok(reads.n <= kinds * 3, `${reads.n} reads for ${kinds} spools`);
});
