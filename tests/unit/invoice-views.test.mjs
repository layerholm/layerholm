// What the views show about invoices: the customer card agrees with the invoice book, a row without all columns of status() is
// refused, a small-amount invoice without a customer has no e-invoice (and no advice to cancel it), and the book of one year points at
// money still open in other years.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { source, cut, iconHtml } from './browser-source.mjs';
import { HttpError } from './http-fakes.mjs';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createSales } from '../../layerholm/lib/billing/sales.js';
import { createInvoice } from '../../layerholm/lib/billing/invoice.js';
import { createPayments } from '../../layerholm/lib/billing/invoice-payments.js';
import { createInvoiceBook } from '../../layerholm/lib/billing/invoice-book.js';
import { createReceiptBlocks } from '../../layerholm/lib/billing/invoice-blocks.js';
import { createReceiptCreation } from '../../layerholm/lib/billing/invoice-issue.js';
import { createReceiptOutput } from '../../layerholm/lib/billing/invoice-output.js';
import { createReceiptsStorage } from '../../layerholm/lib/billing/receipt-archive-receipts.js';

/** A part the test does not need. */
const nothing = () => {};

/** Core with an in-memory database. @param {string} day the app's "today" @returns {Record<string, any>} */
function core(day) {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  const settings = { biz_name: 'W', biz_street: 'Weg 1', biz_zip: '12345', biz_city: 'Ort', biz_taxno: '1/2/3', biz_email: 'w@example.org', biz_phone: '1',
    quote_vat_pct: 19, biz_pay_days: 14 };
  /** The settings above. */
  const getSettings = () => settings, today = () => day;
  /** Runs at once. @param {() => any} f */
  const transaction = (f) => f();
  const deps = { db, HttpError, send: nothing, readBody: nothing, getSettings, today, transaction, plannedProgress: nothing };
  const invoiceMod = createInvoice(/** @type {any} */ (deps));
  db.exec(`CREATE TABLE IF NOT EXISTS dunnings (id INTEGER PRIMARY KEY, invoice_id INTEGER, level INTEGER, date TEXT, fee REAL);
    INSERT INTO customers (id, name, street, zip, city) VALUES (1, 'Firma', 'S 1', '2', 'C')`);
  return { db, deps, invoiceMod, getSettings, today, transaction };
}

/** One document. @param {DatabaseSync} db @param {Record<string, any>} fields columns of invoices @returns {void} */
function document(db, fields) {
  const columns = Object.keys(fields);
  db.prepare(`INSERT INTO invoices (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...Object.values(fields));
}
/** A payment. @param {DatabaseSync} db @param {number} invoiceId @param {number} amount @returns {void} */
const payment = (db, invoiceId, amount) => { db.prepare("INSERT INTO payments (invoice_id, date, amount) VALUES (?, '2026-12-02', ?)").run(invoiceId, amount); };

test('customer card and invoice book agree after a cancellation that keeps the dunning fee', () => {
  const { db, deps, invoiceMod } = core('2026-12-20');
  document(db, { id: 1, no: '2026-001', type: 'invoice', customer_id: 1, date: '2026-11-01', total: 50, cancelled_by: 2, keep_fees: 1, due_date: '2026-11-15' });
  document(db, { id: 2, no: '2026-002', type: 'cancellation', customer_id: 1, date: '2026-12-01', total: 50, ref_id: 1 });
  payment(db, 1, 90);
  payment(db, 2, 50);
  db.exec("INSERT INTO dunnings (invoice_id, level, date, fee) VALUES (1, 2, '2026-11-20', 40)");
  const sales = createSales(/** @type {any} */ ({ ...deps, invoiceMod }));
  const card = sales.customers(1)[0].invoices.find((r) => r.id === 1);
  const book = invoiceMod.status(db.prepare('SELECT * FROM invoices WHERE id = 1').get());
  assert.deepEqual([card.status, card.refund_due, card.label], [book.status, book.refund_due, book.label]);
  assert.deepEqual([card.status, card.refund_due], ['cancelled', 0]);
  assert.ok(!('keep_fees' in card), 'the card gets no new field');
});

test('status() refuses a row that lacks one of its columns', () => {
  const { db } = core('2026-12-20');
  const money = createPayments({ db, HttpError, today: () => '2026-12-20', transaction: nothing, getInv: nothing });
  document(db, { id: 1, no: '2026-001', type: 'invoice', date: '2026-11-01', total: 50 });
  const full = db.prepare('SELECT * FROM invoices WHERE id = 1').get();
  assert.equal(money.status(full).open, 50);
  for (const column of ['id', 'type', 'total', 'cancelled_by', 'keep_fees', 'due_date']) {
    const { [column]: _, ...partial } = full;
    assert.throws(() => money.status(partial), new RegExp(column), column);
  }
});

/** A small-amount invoice of a project without a customer, and the output module. @returns {Record<string, any>} */
function walkIn() {
  const c = core('2026-12-20');
  const { db, getSettings, today, transaction } = c;
  const blocks = { ...createReceiptBlocks({ db, HttpError, getSettings, today }), HttpError, getSettings, featOn: () => false };
  const creation = createReceiptCreation({ db, HttpError, today, transaction, blocks });
  const project = Number(db.prepare("INSERT INTO projects (name, price_agreed) VALUES ('Clip', 40)").run().lastInsertRowid);
  const invoice = creation.issue(project, {});
  const output = createReceiptOutput(/** @type {any} */ ({ HttpError, getSettings, dataDir: null, blocks, offer: nothing }));
  return { ...c, invoice, output };
}

test('small-amount invoice without a customer: no e-invoice, and no advice to cancel a valid invoice', () => {
  const { invoice, output } = walkIn();
  for (const make of [output.xml, output.cii]) {
    assert.throws(() => make(invoice.id), (e) => e.status === 400 && /gibt es keine/.test(e.message) && !/storniere|Trag es nach|fehlt/.test(e.message));
  }
});

/** One run of the receipt archive. @param {string} format default e-invoice @returns {Promise<{ names: string[], warnings: string[] }>} */
async function archived(format) {
  const { db, invoiceMod, output } = walkIn();
  db.exec('CREATE TABLE receipt_archive_files (target TEXT, name TEXT, size INTEGER, hash TEXT, at TEXT, PRIMARY KEY (target, name))');
  const names = [];
  /** A network target that takes every file. */
  const net = { list: async () => null, ensureDir: nothing,
    /** Takes every file. */
    writeNewMany: async (_a, _sub, items) => { names.push(...items.map((i) => i.name)); return items.map((i) => ({ name: i.name })); } };
  /** XML through the real module, PDF as a stand-in (no fonts needed). */
  const attachmentsFor = (id, kind) => {
    if (kind === 'xrechnung') return [{ content: Buffer.from(output.xml(id).xml) }];
    if (kind === 'zugferd') output.cii(id);
    return [{ content: Buffer.from('pdf') }];
  };
  const storage = createReceiptsStorage(/** @type {any} */ ({ db, net, dunning: {}, needAccess: () => ({ target: 't' }), state: {},
    invoiceMod: { ...invoiceMod, defaultFormat: () => format, attachmentsFor } }));
  const run = await storage.archiveReceipts();
  return { names, warnings: [...run.warnings, ...run.errors] };
}

test('receipt archive: the walk-in invoice is stored as PDF only, without a lasting warning', async () => {
  for (const format of ['xrechnung', 'zugferd']) {
    const { names, warnings } = await archived(format);
    assert.deepEqual(warnings, [], format);
    assert.deepEqual(names.map((n) => n.split('.').pop()), ['pdf'], format);
  }
});

test('invoice window and mail dialog offer no e-invoice for the walk-in invoice', () => {
  const ctx = vm.createContext({ iconHtml });
  const rule = /const invoiceHasNoEInvoice = .*;/.exec(source('invoice.js'))[0];
  vm.runInContext(`${rule}\n${cut(source('invoice.js'), 'function invoiceReceiptEHtml')}
    ${cut(source('invoice.js'), 'function invoiceEWhyHtml')}
    ${cut(source('invoice-mail.js'), 'function invoiceMailFormats')}`, ctx);
  const walk = { small_amount: true, to: {} }, known = { small_amount: true, to: { name: 'Kim' } };
  assert.doesNotMatch(ctx.invoiceReceiptEHtml(walk), /data-bdl/);
  assert.match(ctx.invoiceReceiptEHtml(known), /data-bdl="xml"/);
  assert.deepEqual(Array.from(ctx.invoiceMailFormats(1, walk), (f) => f[0]), ['pdf', 'none']);
  assert.equal(ctx.invoiceMailFormats(1, known).length, 4);
});

test('in January the book of the new year points at the invoices of last year that are still open', () => {
  const { db, invoiceMod, today } = core('2027-01-20');
  document(db, { id: 1, no: '2026-001', type: 'invoice', customer_id: 1, date: '2026-12-01', total: 30, due_date: '2026-12-15' });
  document(db, { id: 2, no: '2026-002', type: 'invoice', customer_id: 1, date: '2026-12-28', total: 20, due_date: '2027-02-10' });
  document(db, { id: 3, no: '2026-003', type: 'invoice', customer_id: 1, date: '2026-12-01', total: 99, due_date: '2026-12-15' });
  payment(db, 3, 99);
  const book = createInvoiceBook({ db, status: invoiceMod.status, loadMaps: invoiceMod.loadMaps });
  assert.equal(today(), '2027-01-20');
  assert.deepEqual(book.ledger({ year: '2027' }).elsewhere, { count: 2, open: 50, overdue: 1 });
  assert.deepEqual(book.ledger({ year: '2026' }).elsewhere, { count: 0, open: 0, overdue: 0 });
  assert.equal(book.ledger({ year: '' }).elsewhere.count, 0);
  assert.equal(book.ledger({ year: '2027', customer: 2 }).elsewhere.count, 0);
});

test('the hint names count and amount and offers all years', () => {
  const ctx = vm.createContext({ iconHtml, plural: (n, one, many) => (n === 1 ? one : many), fmtEur: (n) => `${n} €` });
  vm.runInContext(cut(source('invoice-ledger.js'), 'function ledgerElsewhereHtml'), ctx);
  assert.equal(ctx.ledgerElsewhereHtml({ count: 0, open: 0, overdue: 0 }), '');
  assert.match(ctx.ledgerElsewhereHtml({ count: 1, open: 30, overdue: 0 }), /ist noch 1 Rechnung offen: 30 €\./);
  assert.match(ctx.ledgerElsewhereHtml({ count: 2, open: 50, overdue: 1 }), /sind noch 2 Rechnungen offen: zusammen 50 €, davon 1 überfällig\.[\s\S]*Alle Jahre zeigen/);
});
