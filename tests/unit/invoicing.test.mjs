// Invoices: rounding, cancellation, tax rates and dunning fees

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createReceiptBlocks } from '../../layerholm/lib/billing/invoice-blocks.js';
import { round2 } from '../../layerholm/lib/util/util.js';
import { customerKindFrom, customerKindDetect, feeFrame, flatRateOut, MAX_FLAT_RATE } from '../../layerholm/lib/billing/dunning-fees.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { mwstWithSource, vatRate } from '../../layerholm/lib/billing/invoice-basics.js';
import { dunningFilter, dunningState } from '../../layerholm/lib/billing/dunning-list.js';
import { normalizeVatRates } from '../../layerholm/lib/core/settings.js';
import { HttpError } from './http-fakes.mjs';

// ---------- invoice regression ----------
// Unit tests for invoice, dunning, receipt reader (template: domain tester, audit run 27.11.2026).
// In-memory database, adjustable "today", no servers. The "Finding n" tests were red before the fixes
// (tax rate, dunning fees after cancellation, reminder before due date, e-credit note).

const LIB = new URL('../../layerholm/lib/', import.meta.url).href;
const { setupSchema: setupSchemaInvoiceRegression } = await import(`${LIB}db/schema.js`);
const { createReceiptBlocks: createReceiptBlocksInvoiceRegression } = await import(`${LIB}billing/invoice-blocks.js`);
const { createReceiptCreation } = await import(`${LIB}billing/invoice-issue.js`);
const { createReceiptOutput } = await import(`${LIB}billing/invoice-output.js`);
const { createPayments } = await import(`${LIB}billing/invoice-payments.js`);
const { createDunning } = await import(`${LIB}billing/dunning.js`);
const { readEInvoice } = await import(`${LIB}billing/receipt-reader/e-invoice.js`);
const { pickKeep, COMPLETE_LEVELS_DEFAULT } = await import(`${LIB}core/retention.js`);
const { METHODS } = await import(`${LIB}billing/invoice-basics.js`);

/**
 * Create the tables that createInvoice or createDunning would otherwise create (invoices, payments, invoice_logos).
 * @param {DatabaseSync} db database
 * @returns {void}
 */
function receiptTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT NOT NULL UNIQUE, type TEXT NOT NULL, project_id INTEGER, customer_id INTEGER,
    date TEXT NOT NULL, total REAL NOT NULL DEFAULT 0, ref_id INTEGER, cancelled_by INTEGER, keep_fees INTEGER, data TEXT, due_date TEXT, is_test INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, date TEXT NOT NULL, amount REAL NOT NULL, method TEXT, note TEXT,
    reversed_of INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS wishes (id INTEGER PRIMARY KEY, project_id INTEGER, status TEXT);
    CREATE TABLE IF NOT EXISTS invoice_logos (hash TEXT PRIMARY KEY, data TEXT NOT NULL);`);
}

/**
 * Reminder via the route (create is not exported).
 * @param {{ db: DatabaseSync, numberFn: any, today: () => string, getSettings: () => object }} umg environment of the core
 * @param {number} id invoice
 * @param {object} [body] request body
 * @returns {Promise<{ s: number, b: any }>} response of the route
 */
async function dunningOverRoute({ db, numberFn: number, today, getSettings }, id, body = {}) {
  let out;
  const m = createDunning({ db, HttpError, send: (_r, s, b) => { out = { s, b }; }, readBody: async () => body, today, getSettings,
    invoiceMod: { status: number.status, loadMaps: number.loadMaps, receiptInfo: () => ({ to: { name: 'K', email: '' } }), invoiceData: () => ({}), withLogo: (d) => d, fonts:
      () => null } });
  await m.handle({ method: 'POST' }, {}, ['invoices', String(id), 'reminder']);
  return out;
}

/** Invoice core with in-memory database; today adjustable. */
function core(settings = {}) {
  const db = new DatabaseSync(':memory:');
  setupSchemaInvoiceRegression(db);
  let todayValue = '2026-06-01';
  const today = () => todayValue;
  const st = { biz_name: 'W', biz_street: 'Weg 1', biz_zip: '12345', biz_city: 'Ort', biz_taxno: '1/2/3', quote_vat_pct: 19, biz_pay_days: 14, ...settings };
  const getSettings = () => st;
  const transaction = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  receiptTables(db); // createInvoice or createDunning would otherwise create these
  const blocks = { ...createReceiptBlocksInvoiceRegression({ db, HttpError, getSettings, today }), HttpError, getSettings, functionAn: () => false }; // like lib/billing/invoice.js
  const places = createReceiptCreation({ db, HttpError, today, transaction, blocks });
  const number = createPayments({ db, HttpError, today, transaction, getInv: blocks.getInv });
  const cust = Number(db.prepare("INSERT INTO customers (name, street, zip, city) VALUES ('K', 'S 1', '2', 'C')").run().lastInsertRowid);
  /**
   * Create a project for the test customer.
   * @param {number} price agreed price
   * @param {{ quote_vat?: number }} [extra] deviating VAT rate
   * @returns {number} id
   */
  const project = (price, extra = {}) => Number(db.prepare('INSERT INTO projects (name, price_agreed, customer_id, quote_vat) VALUES (?, ?, ?, ?)')
    .run('P', price, cust, extra.quote_vat ?? null).lastInsertRowid);
  /** Reminder via the route. @type {(id: number, body?: object) => Promise<{ s: number, b: any }>} */
  const dun = (id, body) => dunningOverRoute({ db, numberFn: number, today, getSettings }, id, body);
  return { db, blocks, sites: places, numberFn: number, project: project, dunFn: dun, setToday: (d) => { todayValue = d; } };
}

// ---------- green (correct today, as a safeguard) ----------
test('Receipt numbers: year change, restore without counter, above 999', () => {
  const k = core();
  k.setToday('2026-12-31');
  assert.equal(k.sites.issue(k.project(10), {}).no, '2026-001');
  k.setToday('2027-01-01');
  assert.equal(k.sites.issue(k.project(10), {}).no, '2027-001');
  k.db.prepare("DELETE FROM settings WHERE key = 'invoice_seq_2027'").run();
  assert.equal(k.sites.issue(k.project(10), {}).no, '2027-002');
  k.db.prepare("UPDATE settings SET value = '999' WHERE key = 'invoice_seq_2027'").run();
  assert.equal(k.sites.issue(k.project(10), {}).no, '2027-1000');
});
test('issue: the amount the window showed must be the stored one, otherwise no invoice', () => {
  const k = core();
  const pid = k.project(1234.5);
  k.db.prepare('UPDATE projects SET price_agreed = 1300 WHERE id = ?').run(pid); // changed in another window
  assert.throws(() => k.sites.issue(pid, { price_seen: 1234.5 }), (e) => e.status === 409 && /1\.?300,00 €/.test(e.message) && e.message.endsWith('.'));
  assert.equal(k.db.prepare('SELECT COUNT(*) AS n FROM invoices').get().n, 0);
  assert.equal(k.sites.issue(pid, { price_seen: 1300 }).total, 1300);
  assert.equal(k.sites.issue(k.project(9.995), { price_seen: 9.995 }).no, '2026-002');
  assert.equal(k.sites.issue(k.project(5), {}).total, 5); // API without the amount: as before
});
test('Due date across year end and leap year', () => {
  const k = core();
  k.setToday('2026-12-31'); assert.equal(k.sites.issue(k.project(10), {}).due_date, '2027-01-14');
  k.setToday('2028-02-20'); assert.equal(k.sites.issue(k.project(10), {}).due_date, '2028-03-05');
});
test('Credit notes + cancellation cancel net and tax cent-exactly (7 × 0.07 € on 10 €)', () => {
  const k = core();
  const inv = k.sites.issue(k.project(10), {}); // 8,40 + 1,60
  for (let i = 0; i < 7; i++) k.sites.creditNote(inv.id, { amount: '0,07', reason: `Nachlass ${i + 1}` });
  k.sites.cancel(inv.id, { reason: 'y' });
  const docs = k.db.prepare('SELECT data FROM invoices WHERE ref_id = ?').all(inv.id).map((r) => JSON.parse(r.data));
  const sum = (f) => Math.round(docs.reduce((s, d) => s + d[f], 0) * 100) / 100;
  assert.equal(sum('net'), 8.4); assert.equal(sum('tax'), 1.6); assert.equal(sum('total'), 10);
});
test('Partial payment, dunning fee, payment beyond the invoice covers the fee first', async () => {
  const k = core();
  k.setToday('2026-01-01');
  const inv = k.sites.issue(k.project(119), {});
  k.setToday('2026-02-15');
  k.numberFn.addPayment(inv.id, { amount: 19 });
  // first level free of charge, private customer at most 5 € in total (lib/billing/dunning-fees.js)
  assert.equal((await k.dunFn(inv.id, {})).s, 201);
  // levels given: directly one after another, without a level the double-click lock would apply (F9c-10)
  assert.equal((await k.dunFn(inv.id, { level: 2, fee: '2,50' })).s, 201);
  assert.equal((await k.dunFn(inv.id, { level: 3, fee: 2.5 })).s, 201);
  let st = k.numberFn.status(k.sites && k.db.prepare('SELECT * FROM invoices WHERE id = ?').get(inv.id));
  assert.equal(st.open, 100); assert.equal(st.fees_open, 5);
  assert.throws(() => k.numberFn.addPayment(inv.id, { amount: 105.01 }), /105,00/);
  k.numberFn.addPayment(inv.id, { amount: 103 });
  st = k.numberFn.status(k.db.prepare('SELECT * FROM invoices WHERE id = ?').get(inv.id));
  assert.equal(st.status, 'paid'); assert.equal(st.fees_open, 2);
});
test('Complete backup 2/2/3/0 with weekly backup: 7 versions', () => {
  const add = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const items = Array.from({ length: 30 }, (_, i) => { const d = add('2026-11-22', -7 * i); return { name: `komplett-${d}.tar`, date: d }; });
  assert.equal(pickKeep(items, COMPLETE_LEVELS_DEFAULT).keep.length, 7);
});

// ---------- red before the fixes ----------
test('Finding 1: negative or nonsensical tax rate must not create an invoice', () => {
  const k = core();
  assert.throws(() => k.sites.issue(k.project(100, { quote_vat: -19 }), {}), /Satz|MwSt/);
  assert.throws(() => k.sites.issue(k.project(100, { quote_vat: 1000 }), {}), /Satz|MwSt/);
});
test('Finding 4: no dunning fees withheld after cancellation (decision of the user)', async () => {
  const k = core();
  k.setToday('2026-01-01');
  const inv = k.sites.issue(k.project(119), {});
  k.setToday('2026-02-15');
  await k.dunFn(inv.id, {});
  await k.dunFn(inv.id, { level: 2, fee: 5 });
  k.numberFn.addPayment(inv.id, { amount: 119 });
  k.sites.cancel(inv.id, { reason: 'falsch gestellt' });
  const st = k.numberFn.status(k.db.prepare('SELECT * FROM invoices WHERE id = ?').get(inv.id));
  assert.equal(st.refund_due, 119); // before: 114, 5 € fee was offset although the invoice is cancelled
});
test('Finding 5: no reminder for an invoice that is not yet due', async () => {
  const k = core();
  k.setToday('2026-06-01');
  const inv = k.sites.issue(k.project(50), {}); // due 15.06.
  await assert.rejects(k.dunFn(inv.id, {}), (e) => e.status === 400 && /noch nicht fällig/.test(e.message));
});
test('Finding 7: do not read the supplier e-credit note (381) as a positive expense', async () => {
  const fs = await import('node:fs');
  const xml = fs.readFileSync(new URL('../data/zf/B-credit-note.xml', import.meta.url), 'utf8');
  const r = readEInvoice(xml);
  assert.ok(r.credit === true && r.total < 0, JSON.stringify(r));
});
test('Finding 7: detect foreign currency (text and e-invoice)', async () => {
  const { readText } = await import(`${LIB}billing/receipt-reader/rules.js`);
  const t = readText('Shop Ltd.\nInvoice\nDate: 03/04/2026\nTotal due: USD 1,234.56', Date.parse('2026-06-01'));
  assert.equal(t.total, 1234.56);
  assert.equal(t.currency, 'USD');
  assert.equal(t.confidence.total, 'medium');
  assert.equal(readText('Summe 12,50 €').currency, 'EUR');
  const fs = await import('node:fs');
  const e = readEInvoice(fs.readFileSync(new URL('../data/zf/B-credit-note.xml', import.meta.url), 'utf8'));
  assert.equal(e.currency, 'EUR');
});

test('Year list: credit note before the payment lowers the tax of the payment, dunning fee stays tax-free (F8-3)', async () => {
  const { createInvoiceBook } = await import(`${LIB}billing/invoice-book.js`);
  const k = core();
  const book = createInvoiceBook({ db: k.db, status: k.numberFn.status, loadMaps: k.numberFn.loadMaps });
  const tax = (year) => Math.round(book.yearRows(year).reduce((s, r) => s + Number(r[5] || 0), 0) * 100) / 100;
  // case b: invoice 119 € (19 € VAT), credit note 19 €, customer pays 102 € (2 € dunning fee) → VAT 15.97 € (formerly 16.29 €)
  const inv = k.sites.issue(k.project(119), {});
  assert.equal(inv.tax, 19);
  k.sites.creditNote(inv.id, { amount: '19', reason: 'Nachlass' });
  k.setToday('2026-06-10');
  k.db.prepare("INSERT INTO payments (invoice_id, date, amount, method) VALUES (?, '2026-06-10', 102, ?)").run(inv.id, METHODS[0]);
  assert.equal(tax(2026), 15.97);
  // first paid in full, then credit note: the payment keeps 19 € (the refund for the credit note books its tax back itself)
  const k2 = core();
  const book2 = createInvoiceBook({ db: k2.db, status: k2.numberFn.status, loadMaps: k2.numberFn.loadMaps });
  const inv2 = k2.sites.issue(k2.project(119), {});
  k2.db.prepare("INSERT INTO payments (invoice_id, date, amount, method) VALUES (?, '2026-06-01', 119, ?)").run(inv2.id, METHODS[0]);
  k2.setToday('2026-06-20');
  k2.sites.creditNote(inv2.id, { amount: '19', reason: 'Nachlass' });
  assert.equal(book2.yearRows(2026).reduce((s, r) => s + Number(r[5] || 0), 0), 19);
});

test('Deleted invoice: its number stays blocked, even without a counter (invoice_numbers_issued, F8-1)', () => {
  const k = core();
  const a = k.sites.issue(k.project(10), {});
  assert.equal(a.no, '2026-001');
  k.db.prepare('DELETE FROM invoices WHERE id = ?').run(a.id);
  k.db.prepare("DELETE FROM settings WHERE key = 'invoice_seq_2026'").run();
  assert.equal(k.sites.issue(k.project(10), {}).no, '2026-002', 'not 2026-001 again');
  assert.equal(/** @type {any} */ (k.db.prepare("SELECT COUNT(*) AS n FROM invoice_numbers_issued WHERE no = '2026-001'").get()).n, 1);
});

// ---------- invoice rounding ----------
// Unit tests: invoice rounding (lib/billing/invoice-blocks.js split, linesFor) – gross → net + tax and EN 16931
// BR-S-09 (tax = net × rate, ±1 cent). Usage: node --test tests/unit/

// split and linesFor need neither a database nor settings
const { split, linesFor } = createReceiptBlocks({ db: null, HttpError: Error, getSettings: () => ({}), today: () => '2026-11-25' });

test('Gross → net + tax (gross stays exact)', () => {
  assert.deepEqual(split(119, 19), { net: 100, tax: 19, total: 119 });      // 119 / 1.19 = 100
  assert.deepEqual(split(10, 19), { net: 8.4, tax: 1.6, total: 10 });       // 10 / 1.19 = 8.4034 → 8.40 · 10 − 8.40 = 1.60
  assert.deepEqual(split(0.99, 19), { net: 0.83, tax: 0.16, total: 0.99 }); // 0.99 / 1.19 = 0.8319 → 0.83
  assert.deepEqual(split(9.99, 7), { net: 9.34, tax: 0.65, total: 9.99 });  // 9.99 / 1.07 = 9.3364 → 9.34
  assert.deepEqual(split(1.07, 7), { net: 1, tax: 0.07, total: 1.07 });
  assert.deepEqual(split(5, 0), { net: 5, tax: 0, total: 5 });              // tax-free (small business)
  assert.deepEqual(split(2.985, 19), split(2.99, 19));                      // gross is rounded to the cent first
});

test('BR-S-09: tax differs from net × rate by at most 1 cent (all amounts 0.01–200.00 €)', () => {
  for (const rate of [19, 7, 16, 5]) {
    for (let c = 1; c <= 20000; c++) {
      const large = c / 100;
      const { net, tax, total } = split(large, rate);
      assert.equal(total, large);
      assert.equal(round2(net + tax), large, `Net + tax ≠ gross at ${large} € / ${rate} %`);
      assert.ok(Math.abs(tax - round2(net * rate / 100)) <= 0.0101, `BR-S-09 at ${large} € / ${rate} %: tax ${tax}, net ${net}`);
    }
  }
});

test('Line item: unit price only if it divides evenly', () => {
  // 4 pieces, 8.40 € net / 10.00 € gross: 840 and 1000 cents divisible by 4 → 4 × 2.10 € (2.50 € gross)
  const [a] = linesFor('Haken', null, 4, 8.4, 10);
  assert.equal(a.qty, 4); assert.equal(a.piece, 2.1); assert.equal(a.piece_gross, 2.5); assert.equal(a.text, 'Haken');
  // 7 pieces, 0.59 € / 0.70 €: 59 cents not divisible by 7 → one line item "7 × Halter" with quantity 1
  const [b] = linesFor('Halter', 'rot', 7, 0.59, 0.7);
  assert.equal(b.qty, 1); assert.equal(b.text, '7 × Halter'); assert.equal(b.net, 0.59); assert.equal(b.total, 0.7);
  assert.equal(b.sub, '3D-Druck: rot');
});

// ---------- dunning fees ----------
// Unit test: cap on dunning fees (lib/billing/dunning-fees.js) - first level free, private customer and club at most 5 € in total,
// company/authority flat rate once per invoice up to 40 €; customer kind only from the field on the customer, pre-fill for existing customers.
// Also the regression cases from audit run 3 (private customer with buyer reference or contact person, support club with a school word).

const FEES = [0, 2, 4];

test('Customer kind: only the field counts, otherwise private', () => {
  assert.equal(customerKindFrom({ customer_type: 'company' }), 'company');
  assert.equal(customerKindFrom({ customer_type: 'club' }), 'club');
  assert.equal(customerKindFrom({ customer_type: 'authority' }), 'authority');
  assert.equal(customerKindFrom({ name: 'Muster GmbH', vat_id: 'DE123456789' }), 'private', 'without the field nothing is guessed');
  assert.equal(customerKindFrom({ name: 'Erika Beispiel', buyer_ref: 'Order of 3 Nov' }), 'private', 'a buyer reference does not make an authority');
  assert.equal(customerKindFrom({ name: 'Familie Beispiel', contact_person: 'Erika Beispiel' }), 'private', 'a contact person does not make a company');
  assert.equal(customerKindFrom({ customer_type: 'nonsense' }), 'private');
  assert.equal(customerKindFrom(null), 'private');
});

test('Pre-fill for existing customers: cautious, private when in doubt', () => {
  assert.equal(customerKindDetect({ name: 'Erika Mustermann' }), 'private');
  assert.equal(customerKindDetect({ name: 'Erika Beispiel', buyer_ref: 'Order of 3 Nov' }), 'private');
  assert.equal(customerKindDetect({ name: 'Erika Beispiel', buyer_ref: 'WhatsApp' }), 'private');
  assert.equal(customerKindDetect({ name: 'Familie Beispiel', contact_person: 'Erika Beispiel' }), 'private');
  assert.equal(customerKindDetect({ name: 'Irgendwer', buyer_ref: '04011000-1234512345-06' }), 'authority', 'Leitweg-ID with valid check digit');
  assert.equal(customerKindDetect({ name: 'Irgendwer', buyer_ref: '991-33333TEST-33' }), 'authority', 'Leitweg-ID with letters');
  assert.equal(customerKindDetect({ name: 'Erika Beispiel', buyer_ref: '12-34' }), 'private', 'F4-1: form like a Leitweg-ID, check digit wrong');
  assert.equal(customerKindDetect({ name: 'Erika Beispiel', buyer_ref: '991-12345-67' }), 'private', 'wrong check digit');
  assert.equal(customerKindDetect({ name: 'Stadt Musterstadt' }), 'private', 'an authority word in the name alone is not enough');
  assert.equal(customerKindDetect({ name: 'Förderverein Gymnasium Musterstadt e.V.' }), 'club', 'club before authority');
  assert.equal(customerKindDetect({ name: 'Förderverein Schule', buyer_ref: '04011000-1234512345-06' }), 'club', 'club also before Leitweg-ID');
  assert.equal(customerKindDetect({ name: 'TSV Musterstadt e.V.' }), 'club');
  assert.equal(customerKindDetect({ name: 'Muster GmbH', contact_person: 'Frau Lehmann' }), 'company');
  assert.equal(customerKindDetect({ name: 'Erika Mustermann', vat_id: 'DE123456789' }), 'company');
  assert.equal(customerKindDetect({ name: 'Paket 5 kg' }), 'private', '"kg" is not a legal form');
});

test('Schema: customer kind column is pre-filled once and not touched afterwards', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT, address TEXT, notes TEXT, created_at TEXT)');
  const rein = db.prepare('INSERT INTO customers (id, name) VALUES (?, ?)');
  rein.run(1, 'Erika Beispiel'); rein.run(2, 'Muster GmbH'); rein.run(3, 'Förderverein Gymnasium e.V.'); rein.run(4, 'Max Muster');
  // fill columns that migrateCustomers would otherwise create beforehand (existing data before the update)
  for (const c of ['contact_person', 'buyer_ref', 'vat_id']) db.exec(`ALTER TABLE customers ADD COLUMN ${c} TEXT`);
  db.prepare("UPDATE customers SET buyer_ref = 'Order of 3 Nov', contact_person = 'Erika' WHERE id = 1").run();
  db.prepare("UPDATE customers SET buyer_ref = '04011000-1234512345-06' WHERE id = 4").run();
  setupSchema(db);
  const kind = () => db.prepare('SELECT id, customer_type FROM customers ORDER BY id').all().map((r) => r.customer_type);
  assert.deepEqual(kind(), ['private', 'company', 'club', 'authority']);
  db.prepare("UPDATE customers SET customer_type = 'private' WHERE id = 2").run();
  setupSchema(db);
  assert.equal(kind()[1], 'private', 'second run changes nothing');
});

test('Regression audit run 3: private customer with buyer reference gets at most 5 €', () => {
  const r = feeFrame({ kind: customerKindFrom({ name: 'Erika Beispiel', buyer_ref: 'WhatsApp' }), level: 2, earlier: 0, fees: [0, 2, 2], flatFee: 40 });
  assert.ok(r.max <= 5, `private customer at most 5 €, is ${r.max}`);
});

test('Cent rounding as everywhere (round2): 1.005 € → 1.01 €', () => {
  assert.equal(feeFrame({ kind: 'private', level: 2, earlier: 0, fees: [0, 1.005, 0], flatFee: 40 }).suggestion, 1.01);
});

test('first level is always free of charge', () => {
  for (const kind of ['private', 'company', 'club', 'authority']) {
    const r = feeFrame({ kind, level: 1, earlier: 0, fees: [3, 3, 3], flatFee: 40 });
    assert.equal(r.max, 0, kind);
    assert.equal(r.suggestion, 0, kind);
  }
});

test('Private customer: at most 5 € in total', () => {
  // level 2: 2 € proposed, 5 € still free
  assert.deepEqual([feeFrame({ kind: 'private', level: 2, earlier: 0, fees: FEES, flatFee: 40 })].map((r) => [r.suggestion, r.max])[0], [2, 5]);
  // level 3 after 2 €: 4 € configured, but only 3 € left → proposal 3
  const r3 = feeFrame({ kind: 'private', level: 3, earlier: 2, fees: FEES, flatFee: 40 });
  assert.equal(r3.max, 3);
  assert.equal(r3.suggestion, 3);
  // already 5 € → nothing more
  assert.equal(feeFrame({ kind: 'private', level: 3, earlier: 5, fees: FEES, flatFee: 40 }).max, 0);
  // cent-exact: 5 − 1.90 = 3.10 (not 3.0999…)
  assert.equal(feeFrame({ kind: 'private', level: 3, earlier: 1.9, fees: FEES, flatFee: 40 }).max, 3.1);
});

test('Mahngebühr über der Grenze: die Meldung nennt den Grund einmal', () => {
  const reason = (/** @type {string} */ kind) => feeFrame({ kind, level: 2, earlier: 0, fees: FEES, flatFee: 40 }).reason;
  assert.equal(`Mahngebühr höchstens 5 €: ${reason('private')}`, 'Mahngebühr höchstens 5 €: Bei Privatkunden zählen nur die tatsächlichen Kosten.');
  assert.equal(reason('club'), 'Bei Vereinen zählen nur die tatsächlichen Kosten.');
});

test('Company, authority: flat rate once per invoice; club never', () => {
  const f2 = feeFrame({ kind: 'company', level: 2, earlier: 0, fees: FEES, flatFee: 40 });
  assert.deepEqual([f2.suggestion, f2.max], [40, 40]);
  const f3 = feeFrame({ kind: 'company', level: 3, earlier: 40, fees: FEES, flatFee: 40 });
  assert.deepEqual([f3.suggestion, f3.max], [0, 0]);
  // not charged at the 1st reminder → still possible at the 2nd
  assert.equal(feeFrame({ kind: 'authority', level: 3, earlier: 0, fees: FEES, flatFee: 25 }).max, 25);
  // club: no flat rate, like private customers only actual costs up to 5 €
  const v = feeFrame({ kind: 'club', level: 2, earlier: 0, fees: FEES, flatFee: 40 });
  assert.deepEqual([v.suggestion, v.max], [2, 5]);
});

test('Flat rate from the settings: only downwards', () => {
  assert.equal(flatRateOut(undefined), MAX_FLAT_RATE);
  assert.equal(flatRateOut(''), MAX_FLAT_RATE);
  assert.equal(flatRateOut(100), 40);
  assert.equal(flatRateOut('12,5'), 12.5);
  assert.equal(flatRateOut(-3), 0);
  assert.equal(flatRateOut('abc'), 40);
});

// ---------- tax rate dunning filter ----------
// Unit tests: precedence of the tax rate (order > customer > setting, lib/billing/invoice-basics.js mwstWithSource) and
// filter of the dunning list (lib/billing/dunning-list.js dunningFilter, dunningState).

const SETTING = { quote_vat_pct: 19 };

test('Tax rate: order takes precedence over customer, customer over setting', () => {
  assert.deepEqual(mwstWithSource({ quote_vat: 10 }, SETTING, { vat_pct: 7 }), { rate: 10, source: 'project' });
  assert.deepEqual(mwstWithSource({ quote_vat: null }, SETTING, { vat_pct: 7 }), { rate: 7, source: 'customer' });
  assert.deepEqual(mwstWithSource({ quote_vat: null }, SETTING, { vat_pct: null }), { rate: 19, source: 'setting' });
  assert.deepEqual(mwstWithSource({}, SETTING, null), { rate: 19, source: 'setting' });
});

test('Tax rate: 0 % on the order or customer is a deliberate value, empty is not', () => {
  assert.deepEqual(mwstWithSource({ quote_vat: 0 }, SETTING, { vat_pct: 7 }), { rate: 0, source: 'project' });
  assert.deepEqual(mwstWithSource({ quote_vat: '' }, SETTING, { vat_pct: 0 }), { rate: 0, source: 'customer' });
  assert.equal(vatRate({ quote_vat: 'broken' }, SETTING), 0); // unreadable = 0 (as before)
  assert.equal(vatRate({}, {}), 0);
});

test('Dunning: state derived from the invoice state', () => {
  for (const s of ['open', 'partly_paid', 'overdue']) assert.equal(dunningState(s), 'open');
  assert.equal(dunningState('paid'), 'paid');
  for (const s of ['cancelled', 'refund_due', 'correction']) assert.equal(dunningState(s), 'done');
});

test('Dunning list: filter by level, state, year and search', () => {
  const rows = [
    { level: 1, status: 'open', date: '2026-03-01', no: '2026-004', customer: 'Sample GmbH', customer_no: 'K0001' },
    { level: 2, status: 'paid', date: '2026-04-01', no: '2026-004', customer: 'Sample GmbH', customer_no: 'K0001' },
    { level: 1, status: 'done', date: '2025-12-01', no: '2025-017', customer: 'Verein Blau', customer_no: 'K0002' },
  ];
  const hit = (query) => rows.filter(dunningFilter(query)).map((r) => `${r.no}/${r.level}`);
  assert.deepEqual(hit({}), ['2026-004/1', '2026-004/2', '2025-017/1']);
  assert.deepEqual(hit({ level: '1' }), ['2026-004/1', '2025-017/1']);
  assert.deepEqual(hit({ status: 'paid' }), ['2026-004/2']);
  assert.deepEqual(hit({ year: '2025' }), ['2025-017/1']);
  assert.deepEqual(hit({ q: '017' }), ['2025-017/1']); // part of the invoice number
  assert.deepEqual(hit({ q: 'sample', level: 2 }), ['2026-004/2']);
  assert.deepEqual(hit({ q: 'k0002' }), ['2025-017/1']); // customer number, case-insensitive
  assert.deepEqual(hit({ year: 'x' }).length, 3); // unusable year does not filter
});

// ---------- tax rate list ----------
// Unit tests: list of tax rates ('Einstellungen › Rechnungen & Angebote' (Settings › Invoices & Offers), lib/core/settings.js normalizeVatRates).

test('Steuersätze: Komma, Beschreibung gekürzt, leere und doppelte Zeilen fallen weg', () => {
  const out = normalizeVatRates([
    { pct: '19', label: ' Regelsatz  Deutschland ' }, { pct: '8,1', label: 'Schweiz' }, { pct: '', label: '' },
    { pct: 19, label: 'Regelsatz Deutschland' }, { pct: 0, label: 'tax-free' }, { pct: '7', label: 'x'.repeat(200) },
  ], HttpError);
  assert.deepEqual(out.slice(0, 4), [
    { pct: 19, label: 'Regelsatz Deutschland' }, { pct: 8.1, label: 'Schweiz' }, { pct: 0, label: 'tax-free' }, { pct: 7, label: 'x'.repeat(80) },
  ]);
  assert.equal(out.length, 4);
});

test('Steuersätze: ungültige Sätze und falsche Form werden mit 400 abgelehnt', () => {
  for (const pct of ['-19', '150', 'abc', '0,5']) {
    assert.throws(() => normalizeVatRates([{ pct, label: 'Test' }], HttpError), (e) => e.status === 400, `Satz ${pct}`);
  }
  assert.throws(() => normalizeVatRates([{ pct: '', label: 'nur Text' }], HttpError), (e) => e.status === 400);
  assert.throws(() => normalizeVatRates('19', HttpError), (e) => e.status === 400);
});

test('Steuersätze: höchstens 20 Einträge', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ pct: String(i + 1), label: `Satz ${i + 1}` }));
  assert.equal(normalizeVatRates(many, HttpError).length, 20);
});

test('ledger CSV: money paid back is negative, the column sum equals the money kept', async () => {
  const { createInvoiceBook } = await import(`${LIB}billing/invoice-book.js`);
  const k = core();
  const book = createInvoiceBook({ db: k.db, status: k.numberFn.status, loadMaps: k.numberFn.loadMaps });
  const inv = k.sites.issue(k.project(100), {});
  k.numberFn.addPayment(inv.id, { amount: 100 });
  const voidDoc = k.sites.cancel(inv.id, { reason: 'Test' });
  k.numberFn.addPayment(voidDoc.id, { amount: 100 });
  const other = k.sites.issue(k.project(50), {});
  k.numberFn.addPayment(other.id, { amount: 30 });
  const lines = book.bookCsv({}).split('\r\n');
  const column = lines[0].replace(/^\uFEFF/, '').split(';').indexOf('bezahlt €');
  const paid = lines.slice(1).map((line) => Number(line.split(';')[column].replace(',', '.')));
  assert.deepEqual(paid.sort((a, b) => a - b), [-100, 30, 100]);
  assert.equal(paid.reduce((s, v) => s + v, 0), book.ledger({}).sums.paid);
});

test('one more payment on a paid or cancelled invoice says so instead of naming 0,00 €', () => {
  const k = core();
  const inv = k.sites.issue(k.project(100), {});
  k.numberFn.addPayment(inv.id, { amount: 100 });
  assert.throws(() => k.numberFn.addPayment(inv.id, { amount: 5 }), 
    { message: /^Die Rechnung ist schon bezahlt, es ist nichts mehr offen\. Zu viel gezahltes Geld zahlst du zurück/ });
  const open = k.sites.issue(k.project(100), {});
  assert.throws(() => k.numberFn.addPayment(open.id, { amount: 101 }), { message: /^Offen sind nur noch 100,00 €/ });
  k.sites.cancel(open.id, { reason: 'Test' });
  assert.throws(() => k.numberFn.addPayment(open.id, { amount: 5 }), { message: /^Die Rechnung ist storniert/ });
});

test('e-invoice of an issued document: the message says it is frozen and how to get out', () => {
  const k = core();
  const id = k.sites.issue(k.project(500), {}).id;
  const out = createReceiptOutput({ HttpError, getSettings: () => ({}), dataDir: null, blocks: k.blocks, offer: () => null });
  assert.throws(() => out.xml(id), /im Beleg: .*Telefonnummer.*ändern ihn nicht mehr\. .*storniere die Rechnung und stell sie neu/);
  const cancelled = k.sites.cancel(id, { reason: 'Test' });
  for (const doc of [id, cancelled.id]) {
    assert.throws(() => out.xml(doc), (e) => /ändern ihn nicht mehr/.test(e.message) && !/storniere/.test(e.message) && /PDF/.test(e.message));
  }
});
