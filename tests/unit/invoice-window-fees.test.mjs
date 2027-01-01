// The window of a document (public/invoice.js): when it offers to enter a payment, with which amount, and that a dunning fee still open is
// named. Found: with the invoice paid and only the fee left, the window offered no payment, although the server takes it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts, iconHtml } from './browser-source.mjs';
import { roundCent } from '../../layerholm/lib/billing/money-rules.js';

/** Open the window for a document and return what it shows. @param {Record<string, any>} doc @param {boolean} [invoicing] function "invoicing" on */
async function windowOf(doc, invoicing = true) {
  let body = '';
  const ctx = loadScripts(['invoice.js'], page(doc, invoicing, (html) => { body = html; }));
  await ctx.invoiceReceiptDialog(1, () => {});
  return { body, amount: /name="pay_amount"[^>]*value="([^"]*)"/.exec(body)?.[1] };
}
/** What the page offers to invoice.js. @param {any} doc @param {boolean} invoicing @param {(html: string) => void} shown gets the window */
function page(doc, invoicing, shown) {
  /** An element that accepts every handler. */
  const node = { addEventListener() {} };
  /** Value as plain text. */
  const text = (/** @type {unknown} */ v) => String(v ?? '');
  return {
    /** The server answers with the document. */
    api: async () => doc, fail: (/** @type {Error} */ e) => { throw e; }, feat: (/** @type {string} */ f) => (f === 'invoicing' ? invoicing : false),
    /** An admin, so every button may show. */
    isAdmin: () => true, viewerOnly: () => false, legacyValue: (/** @type {string} */ _kind, /** @type {unknown} */ v) => v, esc: text, fmtDate: text,
    /** Fixed day, money and elements as plain text. */
    today: () => '2027-03-20', dateAttrs: () => '', fmtEur: (/** @type {number} */ v) => `${Number(v).toFixed(2)} €`, fmtNum: text, $: () => node, $$: () => [],
    /** Parts of the page the window does not need. */
    dunningInvoiceDraw() {}, formModal: { close() {} }, MS_PER_DAY: 86_400_000, roundCent,
    /** The buttons only get bound here. */
    lockedClick: (/** @type {Function} */ action) => action, formOpenModal: (/** @type {{ body: string }} */ o) => shown(o.body),
  };
}
/** An invoice over 119 € in this state. @param {Record<string, any>} state */
const invoiceDoc = (state) => ({ type: 'invoice', title: 'Rechnung', no: '2027-001', total: 119, date: '2027-03-01', state: { due_date: '2027-03-15', open: 0, paid: 0, fees: 0,
  fees_open: 0, refund_due: 0, ...state }, payments: [], related: [] });

test('open invoice: the payment form is prefilled with the open amount', async () => {
  const w = await windowOf(invoiceDoc({ status: 'partly_paid', paid: 19, open: 100 }));
  assert.equal(w.amount, '100');
  assert.match(w.body, /offen 100\.00 €/);
  assert.doesNotMatch(w.body, /Mahngebühr offen/);
});

test('invoice paid, dunning fee still open: the fee can be entered and is named', async () => {
  const w = await windowOf(invoiceDoc({ status: 'paid', paid: 119, fees: 2.5, fees_open: 2.5 }));
  assert.equal(w.amount, '2,50');
  assert.match(w.body, /Mahngebühr offen 2\.50 €/);
  assert.match(w.body, /\+ Zahlung eintragen/);
});

test('cancelled invoice with the fee kept: the fee can still be entered', async () => {
  const w = await windowOf({ ...invoiceDoc({ status: 'cancelled', fees: 40, fees_open: 40 }), cancelled_by: 9 });
  assert.equal(w.amount, '40');
});

test('nothing open: no payment form', async () => {
  const w = await windowOf(invoiceDoc({ status: 'paid', paid: 119 }));
  assert.equal(w.amount, undefined);
});

test('invoices switched off: only an open invoice can be booked, as the server allows', async () => {
  assert.equal((await windowOf(invoiceDoc({ status: 'paid', paid: 119, fees: 2.5, fees_open: 2.5 }), false)).amount, undefined);
  assert.equal((await windowOf(invoiceDoc({ status: 'overdue', open: 119 }), false)).amount, '119');
});

test('a correction document offers exactly what can be refunded on it', async () => {
  const doc = { type: 'credit_note', title: 'Gutschrift', no: '2027-002', total: 20, date: '2027-03-02', ref: { no: '2027-001' }, payments: [], related: [] };
  assert.equal((await windowOf({ ...doc, state: { status: 'correction', refund_due: 12.5 } })).amount, '12,50');
  assert.equal((await windowOf({ ...doc, state: { status: 'correction', refund_due: 0 } })).amount, undefined);
});


test('fee paid as well: the window says which part of the payment was the fee', async () => {
  assert.match((await windowOf(invoiceDoc({ status: 'paid', paid: 121.5, fees: 2.5 }))).body, /bezahlt 121\.50 € \(davon 2\.50 € Mahngebühr\)/);
  assert.doesNotMatch((await windowOf(invoiceDoc({ status: 'paid', paid: 119 }))).body, /davon/);
});

test('the list names a dunning fee still open next to a paid invoice', () => {
  const ctx = loadScripts(['invoice.js', 'invoice-ledger.js'], { ...page({}, true, String), ROUTES: {}, store: { get: Boolean, set: Boolean } });
  const row = { id: 1, type: 'invoice', title: 'Rechnung', no: '2027-001', date: '2027-03-01', total: 119, open: 0, status: 'paid' };
  assert.match(ctx.ledgerRowHtml({ ...row, fees_open: 2.5 }), /Mahngebühr offen 2\.50 €/);
  assert.doesNotMatch(ctx.ledgerRowHtml({ ...row, fees_open: 0 }), /Mahngebühr/);
});

test('issuing sends the amount the window showed', async () => {
  /** @type {any} */
  let dialog, sent;
  /** The server: the project as stored, and what is posted. */
  async function api(method, path, data) {
    if (method === 'POST') sent = { path, data };
    return path.startsWith('projectsummary') ? [{ id: 5, price_agreed: 1234.5 }] : { no: '2027-002', invoice: [], xml: [], small: true };
  }
  const ctx = loadScripts(['invoice.js'], { ...page({}, true, String), api, toast: String, $: String.prototype.at.bind(''), featSwitchHtml: () => '', invoicePreviewWire: String,
    /** Keep the window instead of showing it. */
    formOpenModal(o) { dialog = o; } });
  await ctx.invoiceIssueDialog({ id: 5, name: 'Halter', price_agreed: 20 }, String);
  assert.match(dialog.body, /1234\.50 €/);
  await assert.rejects(dialog.onSubmit({ service_date: '2027-03-20' })); // after posting it prints, which needs a real page
  assert.equal(sent.path, 'invoices/project/5');
  assert.equal(sent.data.price_seen, 1234.5);
});

test('refund dated before its document: still accepted, the window says where the annual list counts it', async () => {
  const doc = { type: 'cancellation', title: 'Stornorechnung', no: '2027-002', total: 20, date: '2027-03-10', ref: { no: '2027-001' }, payments: [], related: [],
    state: { status: 'correction', refund_due: 20 } };
  assert.match((await windowOf(doc)).body, /id="receiptdialog-early"[^>]* hidden>Das Datum liegt vor diesem Beleg/);
  /** @type {Record<string, any>} */
  const nodes = {};
  /** One stand-in per selector that keeps its listeners. */
  const $ = (selector) => (nodes[selector] ??= { hidden: true, on: {}, addEventListener(name, fn) { this.on[name] = fn; } });
  await loadScripts(['invoice.js'], { ...page(doc, true, String), $ }).invoiceReceiptDialog(1, () => {});
  /** Type a date into the form. */
  const type = (value) => nodes['#modal [name="pay_date"]'].on.input({ target: { value } });
  type('2027-03-09');
  assert.equal(nodes['#receiptdialog-early'].hidden, false);
  type('2027-03-10');
  assert.equal(nodes['#receiptdialog-early'].hidden, true);
});

test('open invoice with an open dunning fee: the sum is suggested and its parts are named', async () => {
  const w = await windowOf(invoiceDoc({ status: 'overdue', paid: 19, open: 100, fees: 2.5, fees_open: 2.5 }));
  assert.equal(w.amount, '102,50');
  assert.match(w.body, /enthält 100\.00 € zur Rechnung und 2\.50 € Mahngebühr/);
});

test('no dunning fee: no line about the parts of the amount', async () => {
  const w = await windowOf(invoiceDoc({ status: 'open', open: 119 }));
  assert.equal(w.amount, '119');
  assert.doesNotMatch(w.body, /receiptdialog-split/);
});
