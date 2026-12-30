// An amount in another currency must never land in a euro field, and the note about it must stay visible: receipt reader
// (e-invoice and AI), the hint and the form of the purchase receipt, and the order mail proposal for goods receipt.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { readReceipt } from '../../layerholm/lib/billing/receipt-reader.js';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';
import { createAiMatching } from '../../layerholm/lib/ai/ai-assignment.js';
import { currencyCode } from '../../layerholm/lib/util/util.js';
import { readText } from '../../layerholm/lib/billing/receipt-reader/rules.js';
import { cut, source, iconHtml } from './browser-source.mjs';

/** A small e-invoice. @param {string} currency @param {string} total */
const xml = (currency, total) => Buffer.from(`<?xml version="1.0"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2">
<cbc:ID>R-1</cbc:ID><cbc:IssueDate>2026-01-05</cbc:IssueDate><cbc:DocumentCurrencyCode>${currency}</cbc:DocumentCurrencyCode>
<cac:LegalMonetaryTotal><cbc:PayableAmount currencyID="${currency}">${total}</cbc:PayableAmount></cac:LegalMonetaryTotal></Invoice>`);

/** A part the test does not need. */
const nothing = () => {};

test('currency spellings', () => {
  assert.deepEqual(['€', 'euro', '$', '£', 'Fr.', 'usd', ''].map(currencyCode), ['EUR', 'EUR', 'USD', 'GBP', 'CHF', 'USD', null]);
});

test('e-invoice in dollar: the note names the amount and asks to convert it', async () => {
  const r = await readReceipt(xml('USD', '49.99'), 'application/xml', {});
  assert.equal(r.currency, 'USD');
  assert.match(r.message, /in USD: 49,99\. Rechne ihn in Euro um/);
});

test('AI reads a dollar receipt: the currency reaches the result', async () => {
  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => res.end(JSON.stringify({ message: { content: JSON.stringify({ date: '2026-01-05', total: 49.99, currency: '$' }) } })));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  try {
    const ki = { provider: 'ollama', url: `http://127.0.0.1:${server.address().port}`, model: 'test-model', key: '' };
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0]);
    const r = await readReceipt(jpeg, 'image/jpeg', { ki, ocr: false });
    assert.equal(r.total, 49.99);
    assert.equal(r.currency, 'USD');
    assert.match(r.message, /USD/);
  } finally { server.close(); }
});

/** The browser functions of the purchase receipt form with stand-ins for the page. */
function form() {
  const text = source('purchase-receipt.js'), devices = source('purchase-receipt-devices.js');
  const ctx = vm.createContext({ iconHtml,
    esc: (v) => String(v), legacyValue: (k, v) => v, purchaseReceiptMoneyText: (v) => String(v), PURCHASE_RECEIPT_SOURCE_NAMES: {},
    PURCHASE_RECEIPT_GUESS_CLASS: 'guess', PURCHASE_RECEIPT_GUESS_TITLE: '', HTMLInputElement: class {}, Event: class {},
    PURCHASE_RECEIPT_SUGGEST_FIELDS: [['date', 'purchase_date', 'Kaufdatum'], ['total', 'total', 'Betrag']],
  });
  for (const name of ['const purchaseReceiptForeign', 'const purchaseReceiptMarkGuess']) {
    vm.runInContext(text.split('\n').find((l) => l.startsWith(name)), ctx);
  }
  for (const name of ['function purchaseReceiptSuggestValue', 'function purchaseReceiptApplySuggestion', 'function purchaseReceiptReadHint']) {
    vm.runInContext(cut(text, name), ctx);
  }
  vm.runInContext(cut(devices, 'function receiptDeviceToSuggestion'), ctx);
  return ctx;
}
/** A form field of the stand-in. @param {any} ctx @param {string} value @returns {any} */
function field(ctx, value = '') {
  const input = new ctx.HTMLInputElement(), classes = new Set();
  return Object.assign(input, { value, classList: { add: (c) => classes.add(c), contains: (c) => classes.has(c) }, dispatchEvent: nothing });
}

test('form: a foreign total is not filled in, the note stays next to the filled fields', () => {
  const ctx = form(), date = field(ctx), total = field(ctx);
  const fields = { purchase_date: date, total };
  const s = { date: '2026-01-05', total: 49.99, currency: 'USD', message: 'Betrag laut Beleg in USD: 49,99.' };
  const filled = ctx.purchaseReceiptApplySuggestion({ elements: { namedItem: (n) => fields[n] }, purchase_date: date }, s);
  assert.equal(total.value, '');
  assert.equal(date.value, '2026-01-05');
  const html = ctx.purchaseReceiptReadHint(s, filled);
  assert.match(html, /Kaufdatum/);
  assert.match(html, /in USD: 49,99/);
});

test('form: the line items of a foreign receipt do not become device amounts', () => {
  const ctx = form();
  const state = { positions: [] };
  Object.assign(ctx, { $: () => ({}), receiptDeviceState: state, receiptDeviceRows: () => [], receiptDeviceSum: nothing });
  ctx.receiptDeviceToSuggestion({ currency: 'USD', positions: [{ text: 'Printer', amount: 499 }] });
  assert.equal(state.positions.length, 0);
  ctx.receiptDeviceToSuggestion({ currency: 'EUR', positions: [{ text: 'Drucker', amount: 499 }] });
  assert.equal(state.positions.length, 1);
});

/** Matching on an empty database with the tables the proposal reads. */
function matching() {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db);
  db.exec(`CREATE TABLE ai_alias (kind TEXT, src TEXT, dst TEXT); CREATE TABLE purchases (id INTEGER PRIMARY KEY, date TEXT, shop TEXT, order_no TEXT, notes TEXT,
    shipping REAL, shipping_distributed INT); CREATE TABLE expenses (id INTEGER PRIMARY KEY, purchase_id INT, date TEXT, shop TEXT, order_no TEXT, price REAL,
    category TEXT, description TEXT); CREATE TABLE spools (id INTEGER PRIMARY KEY, purchase_id INT, price REAL, manufacturer TEXT, material TEXT, color TEXT,
    shop TEXT, sort_id INT, color_hex TEXT); CREATE TABLE hotends (id INTEGER PRIMARY KEY, purchase_id INT, price REAL, manufacturer TEXT, name TEXT,
    nozzle_type TEXT, flow TEXT, shop TEXT); CREATE TABLE sorts (id INTEGER PRIMARY KEY, manufacturer TEXT, material TEXT, name TEXT);
    CREATE TABLE colors (id INTEGER PRIMARY KEY, manufacturer TEXT, name TEXT, hex TEXT);`);
  return { db, ...createAiMatching({ db, round2: (n) => Math.round(n * 100) / 100 }) };
}

test('order mail in dollar: no price and no shipping reach the euro fields, the amounts are named', () => {
  const { mapOrder } = matching();
  const order = { mail_type: 'order_confirmation', shop: 'Shop', order_number: '4711-1', order_date: '2026-01-05', currency: 'usd', shipping_cost: 5, total: 25,
    items: [{ name: 'Nozzle', quantity: 2, line_total: 20, category: 'other' }] };
  const p = /** @type {any} */ (mapOrder(order));
  assert.equal(p.items[0].price, '');
  assert.equal(p.header.shipping, '');
  assert.equal(p.diff, null);
  assert.ok(p.items[0].ki.hints.some((h) => h.includes('20,00 USD')));
  assert.ok(p.warnings.some((w) => w.includes('USD') && w.includes('5,00 USD')));
});

test('order mail in euro written as a symbol keeps its prices', () => {
  const p = /** @type {any} */ (matching().mapOrder({ mail_type: 'order_confirmation', currency: '€', shipping_cost: 4.9,
    items: [{ name: 'Nozzle', quantity: 1, line_total: 9.5, category: 'other' }] }));
  assert.equal(p.items[0].price, '9,5');
  assert.equal(p.header.shipping, '4,9');
});

test('same order number at another shop is not "already booked"; a mail date in the future is left out', () => {
  const { db, mapOrder } = matching();
  db.prepare('INSERT INTO purchases (date, shop, order_no, notes, shipping, shipping_distributed) VALUES (?, ?, ?, ?, 0, 0)').run('2026-01-01', 'Alpha', '100-1', '');
  /** An order of this shop. @param {string} shop */
  const order = (shop) => ({ mail_type: 'order_confirmation', shop, order_number: '100-1', order_date: '3024-01-01', items: [] });
  assert.equal(/** @type {any} */ (mapOrder(order('Beta'))).booked, null);
  assert.equal(/** @type {any} */ (mapOrder(order('Alpha'))).booked.shop, 'Alpha');
  assert.equal(/** @type {any} */ (mapOrder(order('Alpha'))).header.date, '');
});

test('receipts in zloty, krona or yen are recognised as foreign', () => {
  /** A receipt with this line. @param {string} line */
  const text = (line) => `Shop\nDatum: 05.01.2026\n${line}`;
  /** Its currency. @param {string} line */
  const found = (line) => readText(text(line)).currency;
  assert.deepEqual(['Razem 49,99 zł', 'Summa 499,00 SEK', 'Total ¥ 3000', 'Celkem 120,00 Kč'].map(found), ['PLN', 'SEK', 'JPY', 'CZK']);
});

test('receipts with "Fr.", bare "kr" or other codes are foreign; "Fr." before a date is Friday', () => {
  /** Currency of a receipt with this line. @param {string} line */
  const found = (line) => readText(`Shop\nDatum: 05.01.2026\n${line}`).currency;
  assert.deepEqual(['Total Fr. 24.50', 'Betrag 24.50 SFr.', 'Summa 249,00 kr', 'Total AUD 40.00', 'Lieferung Fr. 09.01.2026, Summe 25,00'].map(found),
    ['CHF', 'CHF', 'KR', 'AUD', null]);
  assert.deepEqual(['zł', 'Kč', 'Ft', '¥'].map(currencyCode), ['PLN', 'CZK', 'HUF', 'JPY']);
});

test('French and British receipts keep day before month, American ones do not', () => {
  /** Date the reader finds. @param {string} text */
  const day = (text) => readText(text).date;
  assert.equal(day('Boutique SARL\nFacture F-12\nDate: 05/01/2026\nMontant total TTC 34,50 €'), '2026-01-05');
  assert.equal(day('Acme Ltd\nInvoice date: 05/01/2026\nTotal £34.50 incl. VAT'), '2026-01-05');
  assert.equal(day('Acme Inc\nInvoice date: 05/01/2026\nTotal $34.50'), '2026-05-01');
});

test('currencies written as words; an unknown word gives no invented code', () => {
  const words = ['Franken', 'SFr.', 'Schweizer Franken', 'Pfund', 'Pfund Sterling', 'US-Dollar', 'Dollar', 'Yen', 'Złoty', 'Zloty', 'Schwedische Kronen',
    'Norwegische Krone', 'Dänische Kronen', 'Tschechische Kronen', 'EUR.', 'Euros', 'CHF'];
  assert.deepEqual(words.map(currencyCode), ['CHF', 'CHF', 'CHF', 'GBP', 'GBP', 'USD', 'USD', 'JPY', 'PLN', 'PLN', 'SEK', 'NOK', 'DKK', 'CZK', 'EUR', 'EUR', 'CHF']);
  assert.deepEqual(['Kronen', 'Rupien', 'Kanadischer Dollar', 'CA$'].map(currencyCode), ['XXX', 'XXX', 'XXX', 'XXX']);
});

test('order mail in an unknown currency: named as foreign currency, nothing reaches a euro field', () => {
  const p = /** @type {any} */ (matching().mapOrder({ mail_type: 'order_confirmation', currency: 'Rupien', shipping_cost: 5,
    items: [{ name: 'Nozzle', quantity: 1, line_total: 20, category: 'other' }, { name: 'Tube', quantity: 1, category: 'other' }] }));
  assert.equal(p.items[0].price, '');
  assert.equal(p.header.shipping, '');
  assert.ok(p.warnings.some((w) => w.includes('in fremder Währung') && w.includes('5,00 in fremder Währung') && !w.includes('XXX')));
  assert.ok(p.items[0].ki.hints.some((h) => h.includes('20,00 in fremder Währung')));
  assert.ok(p.items[1].ki.hints.some((h) => h.startsWith('Preis in fremder Währung')));
});

test('"Fr." before a date is Friday, with and without a year; before an amount it is francs', () => {
  /** Currency of a receipt with this line. @param {string} line */
  const found = (line) => readText(`Shop\nDatum: 05.01.2026\n${line}`).currency;
  assert.deepEqual(['Datum Fr. 24.12.', 'Fr. 24.12.2026', 'Fr. 4.12.', 'Fr. 24.50', 'Total SFr. 12.05.', 'Total Fr. 31.20.'].map(found),
    [null, null, null, 'CHF', 'CHF', 'CHF']);
});
