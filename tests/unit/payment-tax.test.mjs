// VAT in the annual list (lib/billing/payment-tax.js): the order of same-day events, hand-calculated cases and many random
// sequences of payments, reversals, credit notes, cancellations, dunning fees and refunds with the fixed rules. A dunning fee has no
// VAT: money that turns into the fee gives its VAT back in a row of its own (no money), and takes it again when a reversal needs it for
// the invoice. The rule checked for every day: the list up to that day carries the VAT of the money that counts for the invoice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createReceiptBlocks } from '../../layerholm/lib/billing/invoice-blocks.js';
import { createReceiptCreation } from '../../layerholm/lib/billing/invoice-issue.js';
import { createPayments } from '../../layerholm/lib/billing/invoice-payments.js';
import { createInvoiceBook } from '../../layerholm/lib/billing/invoice-book.js';
import { invoiceTaxes } from '../../layerholm/lib/billing/payment-tax.js';
import { round2 } from '../../layerholm/lib/util/util.js';
import { HttpError } from './http-fakes.mjs';

/** Only the VAT per payment and refund. */
const paymentTaxes = (...args) => invoiceTaxes(...args).taxes;

const TABLES = `CREATE TABLE invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT NOT NULL UNIQUE, type TEXT NOT NULL, project_id INTEGER, customer_id INTEGER,
  date TEXT NOT NULL, total REAL NOT NULL DEFAULT 0, ref_id INTEGER, cancelled_by INTEGER, keep_fees INTEGER, data TEXT, due_date TEXT, is_test INTEGER,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE payments (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, date TEXT NOT NULL, amount REAL NOT NULL, method TEXT, note TEXT,
  reversed_of INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS invoice_logos (hash TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS dunnings (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER, fee REAL, date TEXT, created_at TEXT);
  CREATE TABLE IF NOT EXISTS wishes (id INTEGER PRIMARY KEY, project_id INTEGER, status TEXT);`;
const SETTINGS = { biz_name: 'W', biz_street: 'Weg 1', biz_zip: '12345', biz_city: 'Ort', biz_taxno: '1/2/3', quote_vat_pct: 19, biz_pay_days: 14 };

/**
 * Clock of the test: every new row gets its own creation time, in the order of the actions.
 * @param {DatabaseSync} db
 * @returns {{ today: () => string, nextDay: () => void, goTo: (date: string) => void, stamp: (fn: () => any) => any }}
 */
function clock(db, start) {
  let date = start, seconds = 0;
  /** Today of the test. @returns {string} */
  const today = () => date;
  /** Highest ID of a table. @param {string} table @returns {number} */
  const maxId = (table) => db.prepare(`SELECT COALESCE(MAX(id), 0) AS m FROM ${table}`).get().m;
  /** Run an action and give its new rows the next second. @param {() => any} fn @returns {any} */
  const stamp = (fn) => {
    const last = { invoices: maxId('invoices'), payments: maxId('payments'), dunnings: maxId('dunnings') };
    const result = fn();
    const at = `${today()} 10:${String(Math.floor(++seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    for (const table of ['invoices', 'payments', 'dunnings']) db.prepare(`UPDATE ${table} SET created_at = ? WHERE id > ?`).run(at, last[table]);
    return result;
  };
  /** The next booking falls on the next day. */
  const nextDay = () => { date = new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10); };
  /** Jump to a date. @param {string} to */
  const goTo = (to) => { date = to; };
  return { today, stamp, nextDay, goTo };
}

/**
 * Invoice core in memory.
 * @param {Record<string, any>} [settings] changed settings
 * @param {string} [start] first day
 * @returns {Record<string, any>}
 */
function world(settings = {}, start = '2026-03-01') {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.exec(TABLES);
  const { today, stamp, nextDay, goTo } = clock(db, start);
  /** Fixed settings. @returns {Record<string, any>} */
  const getSettings = () => ({ ...SETTINGS, ...settings });
  /** All or nothing. @param {() => any} fn @returns {any} */
  const transaction = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const blocks = { ...createReceiptBlocks({ db, HttpError, getSettings, today }), HttpError, getSettings, featOn: () => false };
  const issuing = createReceiptCreation({ db, HttpError, today, transaction, blocks });
  const money = createPayments({ db, HttpError, today, transaction, getInv: blocks.getInv });
  const book = createInvoiceBook({ db, status: money.status, loadMaps: money.loadMaps });
  const customer = Number(db.prepare("INSERT INTO customers (name, street, zip, city) VALUES ('K', 'S 1', '2', 'C')").run().lastInsertRowid);
  return { db, money, book, today, stamp, nextDay, goTo, ...actions({ db, stamp, today, issuing, money, customer }) };
}

/** The actions of a user, each with its own time. @param {Record<string, any>} w @returns {Record<string, Function>} */
function actions({ db, stamp, today, issuing, money, customer }) {
  let notes = 0;
  return {
    /** Invoice over `price` €. */
    invoice: (price) => {
      const project = db.prepare('INSERT INTO projects (name, price_agreed, customer_id) VALUES (?, ?, ?)').run('P', price, customer);
      return stamp(() => issuing.issue(Number(project.lastInsertRowid), {}));
    },
    /** Book money on a document. */
    pay: (id, amount, date) => stamp(() => money.addPayment(id, { amount, date })),
    /** Credit note. */
    credit: (id, amount) => stamp(() => issuing.creditNote(id, { amount, reason: `credit ${++notes}` })),
    /** Cancellation invoice. */
    cancel: (id, keep) => stamp(() => issuing.cancel(id, { reason: 'Test', keep_fees: keep })),
    /** Reverse a payment. */
    reverse: (id, date) => stamp(() => money.reversePayment(id, { date })),
    /** Dunning fee. */
    fee: (id, amount = 40) => stamp(() => db.prepare('INSERT INTO dunnings (invoice_id, fee, date) VALUES (?, ?, ?)').run(id, amount, today())),
  };
}

/** VAT of all rows of the annual list, in cents exact. @param {Record<string, any>} w @returns {number} */
const listTax = (w) => round2(w.book.yearRows(2026).reduce((sum, r) => sum + Number(r[5] || 0), 0));
/** VAT column of the annual list in booking order. @param {Record<string, any>} w @returns {number[]} */
const taxColumn = (w) => w.book.yearRows(2026).map((r) => r[5] + 0);

// Hand calculations, 19 %: 119 € → 19.00; 100 € → 100 × 19 / 119 = 15.97
test('payment, then cancellation on the same day, then refund: nothing left (+19.00 −19.00)', () => {
  const w = world(), inv = w.invoice(119);
  w.pay(inv.id, 119);
  const voidDoc = w.cancel(inv.id);
  w.pay(voidDoc.id, 119);
  assert.deepEqual(taxColumn(w), [19, -19]);
});

test('payment, then credit note on the same day: the payment keeps 15.97, the refund books 3.19 back, 12.78 stay', () => {
  const w = world(), inv = w.invoice(100);
  w.pay(inv.id, 100);
  const note = w.credit(inv.id, 20);
  w.pay(note.id, 20);
  assert.deepEqual(taxColumn(w), [15.97, -3.19]);
});

test('dunning fee, credit note first, then payment on the same day: of 120 € only the 80 € of the invoice carry VAT (12.78)', () => {
  const w = world(), inv = w.invoice(100);
  w.fee(inv.id);
  w.credit(inv.id, 20);
  w.pay(inv.id, 120);
  assert.deepEqual(taxColumn(w), [12.78]);
});

test('partial payment 50 € (7.99), credit note 70 €, refund 20 €: what is left of 30 € carries 4.79 (refund −3.20)', () => {
  const w = world(), inv = w.invoice(100);
  w.pay(inv.id, 50);
  const note = w.credit(inv.id, 70);
  w.pay(note.id, 20);
  assert.deepEqual(taxColumn(w), [7.99, -3.2]);
});

test('dunning fee 40 € paid and dropped with the cancellation: refund of 140 € books back exactly 15.97', () => {
  const w = world(), inv = w.invoice(100);
  w.fee(inv.id);
  w.pay(inv.id, 140);
  const voidDoc = w.cancel(inv.id);
  w.pay(voidDoc.id, 40);
  w.pay(voidDoc.id, 100);
  // first 40 of the 100 with VAT: 15.97 × 60 / 100 = 9.58 stay, so 6.39 back; then the rest
  assert.deepEqual(taxColumn(w), [15.97, -6.39, -9.58]);
});

test('credit note not refunded, then cancellation: its refund covers both and books back 15.97', () => {
  const w = world(), inv = w.invoice(100);
  w.pay(inv.id, 100);
  w.credit(inv.id, 20);
  const voidDoc = w.cancel(inv.id);
  w.pay(voidDoc.id, 100);
  assert.deepEqual(taxColumn(w), [15.97, -15.97]);
});

test('cancellation with kept dunning fee, then the fee is paid on the same day: no VAT', () => {
  const w = world(), inv = w.invoice(100);
  w.fee(inv.id);
  w.cancel(inv.id, true);
  w.pay(inv.id, 40);
  assert.deepEqual(taxColumn(w), [0]);
});

test('same second or no creation time (old data): the money counts before the correction', () => {
  const d = { total: 100, tax: 15.97 };
  /** Payment of 100 € booked at `at`. @param {string|null} at @returns {any} */
  const payment = (at) => ({ id: 1, invoice_id: 7, date: '2026-03-01', amount: 100, created_at: at });
  /** Credit note of 20 € booked at `at`. @param {string|null} at @returns {any} */
  const note = (at) => ({ id: 8, date: '2026-03-01', total: 20, tax: 3.19, created_at: at });
  for (const [p, c] of [['2026-03-01 10:00:00', '2026-03-01 10:00:00'], [null, '2026-03-01 10:00:00'], ['2026-03-01 10:00:00', null], [null, null]]) {
    assert.equal(paymentTaxes(d, 7, [payment(p)], [note(c)]).get(1), 15.97, `${p} / ${c}`);
  }
  assert.equal(paymentTaxes(d, 7, [payment('2026-03-01 10:00:01')], [note('2026-03-01 10:00:00')]).get(1), 12.78);
});

/** Small seeded random generator (mulberry32), so a failing sequence can be repeated. @param {number} seed @returns {() => number} */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The documents of one invoice with their payments. @param {Record<string, any>} w @param {number} id @returns {Record<string, any>} */
function figures(w, id) {
  const docs = w.db.prepare('SELECT * FROM invoices WHERE id = ? OR ref_id = ?').all(id, id);
  const corrections = docs.filter((r) => r.id !== id).map((r) => ({ ...r, ...JSON.parse(r.data) }));
  const pays = w.db.prepare(`SELECT * FROM payments WHERE invoice_id IN (${docs.map((r) => r.id).join(',')})`).all();
  const money = round2(pays.reduce((sum, p) => sum + (p.invoice_id === id ? p.amount : -p.amount), 0));
  const inv = docs.find((r) => r.id === id);
  const owedTotal = round2(inv.total - corrections.reduce((sum, c) => sum + c.total, 0));
  const owedTax = owedTotal <= 0 ? 0 : round2(JSON.parse(inv.data).tax - corrections.reduce((sum, c) => sum + c.tax, 0));
  return { inv, corrections, pays, money, owedTotal, owedTax, state: w.money.status(inv) };
}

/** Open positive payments (not reversed). @param {any[]} pays @returns {any[]} */
const reversible = (pays) => pays.filter((p) => p.amount > 0 && !pays.some((q) => q.reversed_of === p.id));
/** One random action; an action the app refuses changes nothing. @param {Record<string, any>} w @param {number} id @param {() => number} rnd @returns {string} */
function action(w, id, rnd) {
  const f = figures(w, id);
  /** One of the list. @param {any[]} list @returns {any} */
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  /** All of it or a part. @param {number} amount @returns {number} */
  const part = (amount) => (rnd() < 0.5 ? amount : round2(Math.max(0.01, amount * rnd())));
  /** Now and then a date back. @returns {string|undefined} */
  const earlier = () => (rnd() < 0.15 ? '2026-03-01' : undefined);
  const target = pick(f.corrections);
  const todo = pick([
    ['pay', () => w.pay(id, part(round2(f.state.open + f.state.fees_open) || 1), earlier())],
    ['pay', () => w.pay(id, part(round2(f.state.open + f.state.fees_open) || 1), earlier())],
    ['refund', () => target && w.pay(target.id, part(f.state.refund_due || 1), earlier())],
    ['refund', () => target && w.pay(target.id, part(f.state.refund_due || 1))],
    ['reverse', () => { const paid = pick(reversible(f.pays)); if (paid) w.reverse(paid.id, rnd() < 0.5 ? w.today() : undefined); }],
    ['credit', () => w.credit(id, round2(f.owedTotal * rnd()))],
    ['cancel', () => w.cancel(id, rnd() < 0.5)],
    ['fee', () => { if (f.state.fees < 40 && f.state.open > 0 && !f.inv.cancelled_by) w.fee(id, rnd() < 0.5 ? 5 : 40); }], // as the app: only while open
    ['day', () => w.nextDay()],
  ]);
  try { todo[1](); } catch (e) {
    if (!(e instanceof HttpError)) throw e; // refused by the app
  }
  return todo[0];
}

/**
 * The rule for every day, calculated without the code under test: of the money booked up to that day, what is above the owed amount
 * pays the open fee and has no VAT; the rest counts for the invoice. Money above that (credit balance) may or may not carry VAT.
 * A refund dated back before what it pays back is left out: the list shows it on its own date, but it counts later.
 * @param {Record<string, any>} w
 * @param {number} id
 * @param {string} where
 */
function everyDay(w, id, where) {
  const f = figures(w, id), rows = w.book.yearRows(2026), dunnings = w.db.prepare('SELECT date, fee FROM dunnings').all();
  const backdated = f.pays.some((p) => p.invoice_id !== id && (f.corrections.some((c) => c.id === p.invoice_id && p.date < c.date)
    || f.pays.some((q) => q.invoice_id === id && q.id < p.id && p.date < q.date)));
  if (backdated) return;
  const full = JSON.parse(f.inv.data).tax;
  for (const day of new Set(rows.map((r) => r[0]))) {
    /** Sum of a field over the entries up to the day. @param {any[]} list @param {(x: any) => number} of @returns {number} */
    const upTo = (list, of) => round2(list.filter((x) => x.date <= day).reduce((sum, x) => sum + of(x), 0));
    const money = upTo(f.pays, (p) => (p.invoice_id === id ? p.amount : -p.amount));
    const total = Math.max(0, round2(f.inv.total - upTo(f.corrections, (c) => c.total)));
    const tax = total <= 0 ? 0 : round2(full - upTo(f.corrections, (c) => c.tax));
    const dropped = !f.inv.keep_fees && f.corrections.some((c) => c.id === f.inv.cancelled_by && c.date <= day);
    const fee = dropped ? 0 : Math.min(upTo(dunnings, (d) => d.fee), Math.max(0, money - total));
    const counts = round2(money - fee), part = Math.min(counts, total);
    const low = part >= total ? tax : part * tax / total;
    // the rounded tax of several credit notes can drift by cents from the rate of the invoice: the exact rate is right too
    const high = counts <= total ? low : Math.max(tax + (counts - total) * full / f.inv.total, counts * full / f.inv.total);
    const listed = round2(rows.filter((r) => r[0] <= day).reduce((sum, r) => sum + r[5], 0));
    assert.ok(listed >= round2(low) - 0.0101 && listed <= round2(high) + 0.0101, `${where} on ${day}: money ${money} owed ${total}/${tax} list ${listed} expected ${low}..${high}`);
  }
}

/** The fixed rules after every step. @param {Record<string, any>} w @param {number} id @param {string} where */
function rules(w, id, where) {
  const f = figures(w, id), tax = listTax(w), full = JSON.parse(f.inv.data).tax;
  const story = `${where} money ${f.money} owed ${f.owedTotal}/${f.owedTax} tax ${tax}`;
  if (f.money === 0) assert.equal(tax, 0, `everything paid back: ${story}`);
  const settled = f.state.open === 0 && f.state.refund_due === 0 && f.money > 0;
  // a credit note carries its own rounded tax, so money paid before it can be one cent off the rest of the invoice
  const slack = f.corrections.length ? 0.0101 : 0;
  if (settled) assert.ok(Math.abs(tax - f.owedTax) <= slack, `settled: ${story}`);
  assert.ok(tax >= -0.001 && tax <= full + 0.001, `tax stays between nothing and the tax of the invoice: ${story}`);
}

test('random sequences: settled invoices carry exactly the tax of what is left, after full refund none', () => {
  for (let seed = 1; seed <= 600; seed++) {
    const rnd = random(seed), w = world(), inv = w.invoice(rnd() < 0.5 ? 100 : round2(20 + rnd() * 900)), steps = [];
    for (let i = 0; i < 9; i++) {
      steps.push(action(w, inv.id, rnd));
      rules(w, inv.id, `seed ${seed}: ${steps.join(' ')}`);
      everyDay(w, inv.id, `seed ${seed}: ${steps.join(' ')}`);
    }
  }
});

test('a refund dated back before the payment counts after it: the payment keeps 15.97, the refund books 3.19 back', () => {
  const w = world(), inv = w.invoice(100);
  w.nextDay();
  w.pay(inv.id, 100);
  const note = w.credit(inv.id, 20);
  w.pay(note.id, 20, '2026-03-01');
  assert.deepEqual(taxColumn(w), [-3.19, 15.97]);
});

test('reversal while the other money still covers the invoice: the invoice keeps its 6.42', () => {
  const w = world(), inv = w.invoice(40.18);
  w.fee(inv.id);
  const [first] = w.pay(inv.id, 40);
  const second = w.pay(inv.id, 11.85).at(-1);
  w.reverse(first.id);
  w.pay(inv.id, 68.33);
  w.reverse(second.id);
  // After the first reversal 11.85 € count for the invoice: 11.85 × 6.42 / 40.18 = 1.89, so the row without money puts 1.86 on top of
  // the 0.03. The 68.33 € then add 6.42 − 1.89 = 4.53. Sum 6.42.
  assert.deepEqual(taxColumn(w), [6.39, 0.03, -6.39, 4.53, 0, 1.86]);
});

/** Text, money and VAT of the correction rows of a year. @param {Record<string, any>} w @param {number} [year] @returns {any[][]} */
const corrections = (w, year = 2026) => w.book.yearRows(year).filter((r) => r[1] === 'Einnahme (Korrektur)').map((r) => [r[0], r[3], r[4], r[5]]);

/** Invoice over 119 € (19 € VAT), dunning fee of 5 €, 100 € paid (15.97). @param {Record<string, any>} w @returns {{ inv: any, paid: any }} */
function partlyPaidWithFee(w) {
  const inv = w.invoice(119);
  const paid = w.pay(inv.id, 100).at(-1);
  w.fee(inv.id, 5);
  w.nextDay();
  return { inv, paid };
}

// Owed after the credit note of 23.80 € (3.80): 95.20 € with 15.20 €. 4.80 € of the 100 € now pay the fee: 15.97 − 15.20 = 0.77 back.
test('money turns into the dunning fee with a credit note: a row without money takes back 0.77, 15.20 stay', () => {
  const w = world(), { inv } = partlyPaidWithFee(w);
  w.credit(inv.id, 23.8);
  assert.deepEqual(taxColumn(w), [15.97, -0.77]);
  assert.deepEqual(corrections(w), [['2026-03-02', `Korrektur: Zahlung deckt jetzt die Mahngebühr, Rechnung ${inv.no}, K`, 0, -0.77]]);
  assert.equal(listTax(w), 15.2);
  assert.equal(w.money.status(w.db.prepare('SELECT * FROM invoices WHERE id = ?').get(inv.id)).fees_open, 0.2);
});

test('paid in the old year, credit note in the new one: the correction stands in the new year', () => {
  const w = world();
  w.goTo('2025-12-20');
  const inv = w.invoice(119);
  w.pay(inv.id, 100);
  w.fee(inv.id, 5);
  w.goTo('2026-01-05');
  w.credit(inv.id, 23.8);
  assert.deepEqual(w.book.yearRows(2025).map((r) => r[5]), [15.97]);
  assert.deepEqual(w.book.yearRows(2026).map((r) => [r[0], r[4], r[5]]), [['2026-01-05', 0, -0.77]]);
});

// The last 0.20 € pay the rest of the fee (no VAT). Cancellation drops the fee, 100.20 € go back: 95.20 € of them carry 15.20.
test('after the correction: rest of the fee paid, then cancellation and full refund leave no VAT', () => {
  const w = world(), { inv } = partlyPaidWithFee(w);
  w.credit(inv.id, 23.8);
  w.pay(inv.id, 0.2);
  const voidDoc = w.cancel(inv.id);
  w.pay(voidDoc.id, 100.2);
  assert.deepEqual(taxColumn(w), [15.97, 0, -15.2, -0.77]); // the row without money follows the payments of its day
});

test('after the correction: payment reversed on a later day puts 0.77 back, so nothing is booked back twice', () => {
  const w = world(), { inv, paid } = partlyPaidWithFee(w);
  w.credit(inv.id, 23.8);
  w.nextDay();
  w.reverse(paid.id, w.today());
  assert.deepEqual(taxColumn(w), [15.97, -0.77, -15.97, 0.77]);
  assert.equal(corrections(w)[1][1], `Korrektur: Zahlung der Mahngebühr zählt jetzt zur Rechnung, Rechnung ${inv.no}, K`);
});

// A second payment of 0.20 € stays; reversing the 100 € leaves it as the only money, and it counts for the invoice: 0.20 × 19 / 119 = 0.03.
test('after the correction: the main payment reversed, the small fee payment counts for the invoice', () => {
  const w = world(), { inv, paid } = partlyPaidWithFee(w);
  w.credit(inv.id, 23.8);
  w.pay(inv.id, 0.2);
  w.nextDay();
  w.reverse(paid.id, w.today());
  assert.deepEqual(taxColumn(w), [15.97, 0, -0.77, -15.97, 0.8]);
  assert.equal(listTax(w), 0.03);
});

// 50 € credit (7.98): owed 69.00 with 11.02. Fee 5 € of the 31 € surplus: 15.17 stay (−0.80). Refund of the other 26 €: 11.02 (−4.15).
test('surplus larger than the fee: only the fee part is corrected, the rest with the refund', () => {
  const w = world(), { inv } = partlyPaidWithFee(w);
  const note = w.credit(inv.id, 50);
  w.pay(note.id, 26);
  assert.deepEqual(taxColumn(w), [15.97, -4.15, -0.8]);
  assert.equal(listTax(w), 11.02);
});

// Second credit note of 11.90 € (1.90): owed 83.30 with 13.30. The last 0.20 € of the fee are covered (−0.03, in one row with the
// −0.77 of the same day), refund of 11.70 (−1.87).
test('second credit note: only the further 0.20 € of the fee are corrected', () => {
  const w = world(), { inv } = partlyPaidWithFee(w);
  w.credit(inv.id, 23.8);
  const note = w.credit(inv.id, 11.9);
  w.pay(note.id, 11.7);
  assert.deepEqual(taxColumn(w), [15.97, -1.87, -0.8]);
  assert.equal(listTax(w), 13.3);
});

// Cancellation with kept fee of 40 €: of 100 € 40 € are the fee (15.97 × 60 / 100 = 9.58 stay, −6.39), the refund of 60 € takes 9.58.
test('cancellation with kept fee: correction on the day of the cancellation, the refund leaves no VAT', () => {
  const w = world(), inv = w.invoice(119);
  w.pay(inv.id, 100);
  w.fee(inv.id, 40);
  w.nextDay();
  const voidDoc = w.cancel(inv.id, true);
  w.pay(voidDoc.id, 60);
  assert.deepEqual(taxColumn(w), [15.97, -9.58, -6.39]);
});

test('a row only where the invoice has VAT and a fee: none for a small business or a plain credit balance', () => {
  const small = world({ biz_small: '1' }), a = partlyPaidWithFee(small), taxed = world(), b = partlyPaidWithFee(taxed);
  small.credit(a.inv.id, 23.8);
  taxed.credit(b.inv.id, 23.8);
  const plain = world(), inv = plain.invoice(119);
  plain.pay(inv.id, 100);
  plain.credit(inv.id, 23.8);
  assert.deepEqual([corrections(small).length, corrections(plain).length, corrections(taxed).length], [0, 0, 1]);
  assert.deepEqual(taxColumn(plain), [15.97]);
});

// The reversal dated back to the day of the payment counts before the credit note: nothing turned into the fee at all.
// Dated later, the correction row of the credit note stays and a second one puts the 0.77 back.
test('payment reversed with its own date needs no correction row, reversed later it needs two', () => {
  const w = world(), { inv, paid } = partlyPaidWithFee(w), later = world(), b = partlyPaidWithFee(later);
  w.credit(inv.id, 23.8);
  w.reverse(paid.id);
  later.credit(b.inv.id, 23.8);
  later.nextDay();
  later.reverse(b.paid.id, later.today());
  assert.deepEqual([taxColumn(w), corrections(w).length, corrections(later).length], [[15.97, -15.97], 0, 2]);
});

// Both payments count at first: 119 € for the invoice (19.00), 5 € for the fee. After the reversal of the 119 € the 5 € are the only
// money and count for the invoice: 5 × 19 / 119 = 0.80.
test('a fee payment counts for the invoice after the main payment is reversed: a row puts its 0.80 on', () => {
  const w = world(), inv = w.invoice(119);
  w.fee(inv.id, 5);
  const main = w.pay(inv.id, 119).at(-1);
  w.pay(inv.id, 5);
  w.nextDay();
  w.reverse(main.id, w.today());
  assert.deepEqual(taxColumn(w), [19, 0, -19, 0.8]);
  assert.deepEqual(corrections(w), [['2026-03-02', `Korrektur: Zahlung der Mahngebühr zählt jetzt zur Rechnung, Rechnung ${inv.no}, K`, 0, 0.8]]);
});

test('that fee payment reversed too: its 0.80 go off again, nothing is left', () => {
  const w = world(), inv = w.invoice(119);
  w.fee(inv.id, 5);
  const main = w.pay(inv.id, 119).at(-1);
  const small = w.pay(inv.id, 5).at(-1);
  w.nextDay();
  w.reverse(main.id, w.today());
  w.nextDay();
  w.reverse(small.id, w.today());
  assert.deepEqual(taxColumn(w), [19, 0, -19, 0.8, 0, -0.8]);
  assert.equal(corrections(w)[1][1], `Korrektur: Zurückgenommene Gebührenzahlung zählte zur Rechnung, Rechnung ${inv.no}, K`);
});

// The four random sequences that broke the rule before, calculated by hand.
// 662.76 € (105.82). 180.84 (28.87), credit note 157.94, fee 40, 346.99 (51.73), reversal of 180.84 (346.99 × 80.60 / 504.82 = 55.40:
// +3.67), 191.46 (25.20), credit note 74.51: owed 430.31/68.70, 498.45 € count: 79.58 (−1.02). Rows of one day: +3.67 − 1.02 = 2.65.
test('sequence 1901: reversal while a part of the other payment was the fee', () => {
  const w = world(), inv = w.invoice(662.76);
  const first = w.pay(inv.id, 180.84).at(-1);
  w.credit(inv.id, 157.94);
  w.fee(inv.id);
  w.pay(inv.id, 346.99);
  w.reverse(first.id);
  w.pay(inv.id, 191.46);
  w.credit(inv.id, 74.51);
  assert.deepEqual(taxColumn(w), [28.87, 51.73, -28.87, 25.2, 2.65]);
  assert.equal(listTax(w), 79.58);
});

// 100 € (15.97), fee 40. 131.18 (15.97), 8.82 (0), reversal of 131.18 (8.82 count: +1.41), 126.83 (14.56), credit note 43.44:
// owed 56.56/9.03, 95.65 € count: 15.27 (−0.70). Rows of one day: +1.41 − 0.70 = 0.71.
test('sequence 2951: the small fee payment counts for the invoice between two payments', () => {
  const w = world(), inv = w.invoice(100);
  w.fee(inv.id);
  const first = w.pay(inv.id, 131.18).at(-1);
  w.pay(inv.id, 8.82);
  w.reverse(first.id);
  w.pay(inv.id, 126.83);
  w.credit(inv.id, 43.44);
  assert.deepEqual(taxColumn(w), [15.97, 0, -15.97, 14.56, 0.71]);
  assert.equal(listTax(w), 15.27);
});

// 318.61 € (50.87), fee 40. 1.75 (0.28), 356.86 (50.59), reversal of 1.75 (the other money still covers the invoice: 0.00), 0.45 (0),
// credit note 65.46: owed 253.15/40.42, 317.31 € count: 50.66 (−0.21).
test('sequence 4743: a small reversal and the credit note after it', () => {
  const w = world(), inv = w.invoice(318.61);
  w.fee(inv.id);
  const first = w.pay(inv.id, 1.75).at(-1);
  w.pay(inv.id, 356.86);
  w.reverse(first.id);
  w.pay(inv.id, 0.45);
  w.credit(inv.id, 65.46);
  assert.deepEqual(taxColumn(w), [0.28, 50.59, 0, 0, -0.21]);
  assert.equal(listTax(w), 50.66);
});

// 440.68 € (70.36). 166.51 (26.59), reversed on the next day; then a payment of 345.34 entered with the date of the first day. On the
// first day 71.17 of it are above the invoice (43.77, no VAT on the rest); on the second all 345.34 count: 55.14 (+11.37).
test('sequence 3720: a payment dated back before a reversal takes its full VAT once the reversal counts', () => {
  const w = world(), inv = w.invoice(440.68);
  const first = w.pay(inv.id, 166.51).at(-1);
  w.nextDay();
  w.reverse(first.id, w.today());
  w.credit(inv.id, 95.34);
  w.pay(inv.id, 345.34, '2026-03-01');
  assert.deepEqual(taxColumn(w), [26.59, 43.77, -26.59, 11.37]);
  assert.equal(corrections(w)[0][1], `Korrektur: Überzahlung zählt jetzt zur Rechnung, Rechnung ${inv.no}, K`);
});

// 333.73 € with 7 % (21.83). 117.16 (7.66) and 0.82 (0.05), credit note 215.75 (14.11): the money covers exactly the 117.98 € with 7.72 €.
test('a credit note that leaves exactly the money received: the VAT is that of the rest, the cent is evened out', () => {
  for (const [start, year, tax] of [['2027-03-01', 2027, 7.72], ['2026-03-01', 2026, 7.71]]) { // years already past stay as they were
    const w = world({ quote_vat_pct: 7 }, String(start)), inv = w.invoice(333.73);
    w.pay(inv.id, 117.16);
    w.pay(inv.id, 0.82);
    w.credit(inv.id, 215.75);
    const rows = w.book.yearRows(year);
    assert.equal(round2(rows.reduce((sum, r) => sum + r[5], 0)), tax, String(start));
  }
});

// A booking of the old year keeps its cent also when a later one of the new year evens out nothing
test('an old year is never touched by the evening out in a new one', () => {
  const w = world({ quote_vat_pct: 7 }, '2026-12-30'), inv = w.invoice(333.73);
  w.pay(inv.id, 117.16);
  w.pay(inv.id, 0.82);
  const before = JSON.stringify(w.book.yearRows(2026));
  w.goTo('2027-01-02');
  w.credit(inv.id, 215.75);
  assert.equal(JSON.stringify(w.book.yearRows(2026)), before);
  assert.deepEqual(w.book.yearRows(2027).map((r) => r[5]), [0.01]);
});

/** VAT included in a gross amount, to the cent. @param {number} gross @param {number} rate @returns {number} */
const vatIn = (gross, rate) => round2(gross - gross / (1 + rate / 100));

/** @typedef {{ d: { total: number, tax: number }, rate: number, payments: any[], corrections: any[], n: number }} Plain an invoice as plain data */

/** What is still asked for after the credit notes. @param {Plain} w @returns {{ total: number, tax: number }} */
function plainOwed({ d, corrections }) {
  const total = round2(d.total - corrections.reduce((sum, c) => sum + c.total, 0));
  return { total, tax: total <= 0 ? 0 : round2(d.tax - corrections.reduce((sum, c) => sum + c.tax, 0)) };
}

/** Money received less money paid back. @param {Plain} w @returns {number} */
const plainMoney = (w) => round2(w.payments.reduce((sum, p) => sum + (p.invoice_id === 0 ? p.amount : -p.amount), 0));

/** Day and creation time of the next entry, one second each. @param {Plain} w @returns {{ date: string, created_at: string }} */
const plainTime = ({ n }) => ({ date: '2027-03-01', created_at: `2027-03-01 10:${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}` });

/** Book money on a document. @param {Plain} w @param {number} doc @param {number} amount @param {number} [of] reversed entry */
function plainPay(w, doc, amount, of) {
  if (amount) w.payments.push({ id: w.n, invoice_id: doc, amount, reversed_of: of, ...plainTime(w) });
  w.n++;
}

/** Credit note, never more than is owed. @param {Plain} w @param {number} amount */
function plainCredit(w, amount) {
  if (amount > 0 && amount <= plainOwed(w).total) w.corrections.push({ id: w.n, total: amount, tax: vatIn(amount, w.rate), ...plainTime(w) });
  w.n++;
}

/** Reverse one of the open payments, only while the money is there. @param {Plain} w @param {() => number} rnd */
function plainReverse(w, rnd) {
  const open = w.payments.filter((p) => p.invoice_id === 0 && p.amount > 0 && !w.payments.some((q) => q.reversed_of === p.id));
  const paid = open[Math.floor(rnd() * open.length)];
  if (paid && plainMoney(w) >= paid.amount) plainPay(w, 0, -paid.amount, paid.id);
}

/** One random entry: payment, credit note (also one that leaves exactly the money received), refund or reversal. @param {Plain} w @param {() => number} rnd */
function plainStep(w, rnd) {
  /** All of it or a part. @param {number} amount @returns {number} */
  const part = (amount) => (rnd() < 0.5 ? amount : round2(amount * rnd()));
  const actions = [
    () => plainPay(w, 0, part(Math.max(0, round2(plainOwed(w).total - plainMoney(w))))),
    () => plainCredit(w, round2(plainOwed(w).total * rnd())),
    () => plainCredit(w, round2(plainOwed(w).total - plainMoney(w))),
    () => { if (w.corrections.length) plainPay(w, w.corrections[0].id, part(Math.max(0, round2(plainMoney(w) - plainOwed(w).total)))); },
    () => plainReverse(w, rnd),
  ];
  actions[Math.floor(rnd() * actions.length)]();
}

/** VAT the annual list shows for this invoice: a refund is subtracted. @param {Plain} w @returns {number} */
function plainListed(w) {
  const { taxes, shifts } = invoiceTaxes(w.d, 0, w.payments, w.corrections);
  const paid = w.payments.map((p) => (p.invoice_id === 0 ? 1 : -1) * Number(taxes.get(p.id)));
  return round2([...paid, ...shifts.map((s) => s.tax)].reduce((sum, t) => sum + t, 0));
}

/** A new random invoice. @param {() => number} rnd @returns {Plain} */
function plainInvoice(rnd) {
  const rate = rnd() < 0.5 ? 7 : 19, total = round2(20 + rnd() * 900);
  return { d: { total, tax: vatIn(total, rate) }, rate, payments: [], corrections: [], n: 1 };
}

/** The exact rule on the state after a step; true when the money covers exactly what is left. @param {Plain} w @param {string} where */
function plainRule(w, where) {
  const tax = plainListed(w), owed = plainOwed(w), money = plainMoney(w), story = `${where}: money ${money} owed ${owed.total}/${owed.tax} tax ${tax}`;
  if (money === 0) assert.equal(tax, 0, story);
  if (money === 0 || money !== owed.total) return false;
  assert.equal(tax, owed.tax, story);
  return true;
}

test('random sequences from 2027 on: money that covers exactly what is left carries exactly its tax, no money none', () => {
  let exact = 0;
  for (let seed = 1; seed <= 20000; seed++) {
    const rnd = random(seed), w = plainInvoice(rnd);
    for (let i = 0; i < 8; i++) {
      plainStep(w, rnd);
      exact += Number(plainRule(w, `seed ${seed}, step ${i}`));
    }
  }
  assert.ok(exact > 10000, `enough cases with exact cover: ${exact}`);
});
