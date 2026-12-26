// Gaps a mutation test found: overdue only after the due date (M1), consumables of the last 365 days (M4), an issued number counter
// counts as a real document (M5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createPrintCosts } from '../../layerholm/lib/printing/print-costs.js';
import { createPayments } from '../../layerholm/lib/billing/invoice-payments.js';
import { hasRealReceipts } from '../../layerholm/lib/billing/test-data.js';
import { zoneSqlRegister } from '../../layerholm/lib/core/time-zone.js';
import { HttpError } from './http-fakes.mjs';

/** Database with the real schema. @returns {DatabaseSync} */
function database() {
  const db = new DatabaseSync(':memory:');
  zoneSqlRegister(db);
  setupSchema(db);
  return db;
}

test('an invoice is open on its due date and overdue from the next day, also when partly paid', () => {
  const invoice = { id: 1, type: 'invoice', total: 100, due_date: '2026-06-15', cancelled_by: null, keep_fees: null };
  /** Status on a day, with `paid` € received. @param {string} day @param {number} paid @returns {string} */
  const on = (day, paid) => createPayments({ db: null, HttpError, today: () => day, transaction: null, getInv: null })
    .status(invoice, { paid: new Map([[1, paid]]), credits: new Map(), fees: new Map() }).status;
  assert.equal(on('2026-06-15', 0), 'open');
  assert.equal(on('2026-06-15', 40), 'partly_paid');
  assert.equal(on('2026-06-16', 0), 'overdue');
  assert.equal(on('2026-06-16', 40), 'overdue');
});

/** Day `days` before today as the database writes it. @param {DatabaseSync} db @param {number} days @returns {string} */
const daysAgo = (db, days) => db.prepare("SELECT date('now', local_offset(), ?) AS d").get(`-${days} day`).d;

/**
 * Cost rates with prints over `hours` hours and these expenses.
 * @param {number} hours printed yesterday
 * @param {[number, number, number][]} expenses [days ago, price, counts_for_print]
 * @returns {Record<string, any>}
 */
function rates(hours, expenses) {
  const db = database();
  db.prepare('INSERT INTO prints (name, date, duration_s) VALUES (?, ?, ?)').run('P', daysAgo(db, 1), hours * 3600);
  db.prepare('INSERT INTO prints (name, date, duration_s) VALUES (?, ?, ?)').run('old', daysAgo(db, 400), 3600 * 1000);
  const add = db.prepare("INSERT INTO expenses (category, description, date, price, counts_for_print) VALUES ('x', ?, ?, ?, ?)");
  for (const [days, price, counts] of expenses) add.run('x', daysAgo(db, days), price, counts);
  const core = { db, getSettings: () => ({ consumables_min_hours: 50, consumables_default_per_h: 0.07 }), getRow: () => null, parseNumber: Number,
    spoolLabel: () => '', pv: null };
  createPrintCosts(core);
  return core.costRates();
}

test('consumables: only marked expenses of the last 365 days, per printed hour of the last 365 days', () => {
  // 20 € + 30 € within 365 days (day 364 counts, day 366 and older do not), 100 h → 0.50 €/h
  const r = rates(100, [[10, 20, 1], [364, 30, 1], [366, 500, 1], [800, 900, 1], [10, 70, 0]]);
  assert.deepEqual([r.consumables_sum, r.consumables_hours, r.consumables_per_h, r.consumables_source], [50, 100, 0.5, 'real']);
});

test('consumables: below the minimum hours the flat rate applies, from it on the real one', () => {
  const below = rates(49, [[10, 49, 1]]), reached = rates(50, [[10, 25, 1]]);
  assert.deepEqual([below.consumables_per_h, below.consumables_source], [0.07, 'flat']);
  assert.deepEqual([reached.consumables_per_h, reached.consumables_source], [0.5, 'real']);
});

test('old expenses are marked once by their description, when the column is new', () => {
  const db = database();
  db.exec('ALTER TABLE expenses DROP COLUMN counts_for_print');
  const add = db.prepare("INSERT INTO expenses (category, description, date, price) VALUES ('x', ?, '2026-01-01', 1)");
  for (const description of ['Super Lube', 'Isopropanol 1 l', 'Mikrofasertuch', 'Schraubendreher']) add.run(description);
  setupSchema(db);
  /** Marks of the expenses in order. @returns {number[]} */
  const marks = () => db.prepare('SELECT counts_for_print AS c FROM expenses ORDER BY id').all().map((r) => r.c);
  assert.deepEqual(marks(), [1, 1, 1, 0]);
  db.exec('UPDATE expenses SET counts_for_print = 0');
  setupSchema(db);
  assert.deepEqual(marks(), [0, 0, 0, 0], 'a second start keeps what the user chose');
});

test('each sign of a real document locks the test mode on its own, test numbers do not', () => {
  const signs = {
    'a number counter above zero': "INSERT INTO settings (key, value) VALUES ('invoice_seq_2026', '1')",
    'an issued number': "INSERT INTO invoice_numbers_issued (no) VALUES ('2026-001')",
    'an invoice number on a project': "INSERT INTO projects (name, invoice_no) VALUES ('P', '2026-001')",
    'an invoice': "INSERT INTO invoices (no, type, date) VALUES ('2026-001', 'invoice', '2026-01-01')",
  };
  const harmless = ["INSERT INTO settings (key, value) VALUES ('invoice_seq_2026', '0')", "INSERT INTO invoice_numbers_issued (no) VALUES ('TEST-2026-001')",
    "INSERT INTO projects (name, invoice_no) VALUES ('P', 'TEST-2026-001')", "INSERT INTO invoices (no, type, date, is_test) VALUES ('TEST-1', 'invoice', '2026-01-01', 1)"];
  const tables = `CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY, no TEXT, type TEXT, date TEXT, is_test INTEGER);
    CREATE TABLE IF NOT EXISTS invoice_numbers_issued (no TEXT PRIMARY KEY);`;
  /** Is a fresh database with these rows real? @param {string[]} rows @returns {boolean} */
  const real = (rows) => { const db = database(); db.exec(tables); for (const row of rows) db.exec(row); return hasRealReceipts(db); };
  assert.equal(real(harmless), false);
  for (const [sign, row] of Object.entries(signs)) assert.equal(real([row]), true, sign);
});
