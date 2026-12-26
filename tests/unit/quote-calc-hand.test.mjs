// The calculation of a project (public/projects.js with public/sales-channels.js), one example worked out by hand: discount, work,
// packaging and a sales channel together. Also: the invoice list shows a credit note with a minus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { moneyRulesScript } from '../../layerholm/lib/billing/money-rules.js';
import { cut, loadScripts, source } from './browser-source.mjs';

/** The calculation as the browser runs it, with one channel: 10 % and 0.50 € fixed. */
function calculator() {
  const state = { settings: { sales_channels: [{ name: 'Markt', pct: 10, fixed: 0.5 }] } };
  const ctx = vm.createContext({ Math, Number, String, Object, Array, JSON, featSlim: () => false, featSmallBusiness: () => false, state });
  vm.runInContext(`${moneyRulesScript()}\n${cut(source('basics.js'), 'function readNumberText')}`, ctx);
  for (const file of ['sales-channels.js', 'projects.js']) vm.runInContext(source(file), ctx);
  return vm.runInContext('projectQuoteCalculate', ctx);
}
/** Result of the form fields over a planned print cost of 10 €, 100 % margin, 19 %, 20 € per hour. @param {Record<string, string>} fields */
function offer(fields) {
  const q = { printed: { count: 0, cost: 0 }, planned: { cost: 10 }, defaults: { margin_pct: 100, vat_pct: 19, hourly_rate: 20 } };
  const elements = Object.fromEntries(Object.entries(fields).map(([k, value]) => [k, { value }]));
  return JSON.parse(JSON.stringify(calculator()(q, { elements })));
}
const FIELDS = { quote_qty: '4', quote_labor_h: '1', quote_extra: '-5', quote_packaging: '2', quote_channel: 'Markt' };

test('by hand: 10 print + 20 work - 5 discount, doubled, 19 %, 4 pieces, packaging and channel', () => {
  const c = offer(FIELDS);
  // own costs 25.00, net 50.00, gross 59.50, per piece 14.875 -> 14.88, four pieces 59.52
  assert.equal(c.self, 25);
  assert.equal(c.net, 50);
  assert.equal(c.piece, 14.88);
  assert.equal(c.total, 59.52);
  // 59.52 + 2.00 = 61.52 has to stay after the fee: price 68.91, fee 6.89 + 0.50 = 7.39
  assert.equal(c.ext.grand, 68.91);
  assert.equal(c.ext.fee, 7.39);
  // profit without VAT: 61.52 / 1.19 = 51.697, less own costs 25.00 = 26.697
  assert.equal(c.ext.keep.toFixed(2), '26.70');
});

test('by hand: rounding step of 0.50 goes up, per piece 15.00, total 60.00', () => {
  const c = offer({ ...FIELDS, quote_round: '0.5' });
  assert.equal(c.piece, 15);
  assert.equal(c.total, 60);
});

test('the invoice list writes a credit note and a cancellation with a minus, an invoice without', () => {
  const ctx = loadScripts(['invoice.js'], { fmtEur: (/** @type {number} */ v) => v.toFixed(2), legacyValue: (/** @type {string} */ _kind, /** @type {unknown} */ v) => v });
  /** Text of the amount of one row. @param {string} type */
  const money = (type) => vm.runInContext(`invoiceMoney({ type: '${type}', total: 20 })`, ctx);
  assert.equal(money('invoice'), '20.00');
  assert.equal(money('credit_note'), '−20.00');
  assert.equal(money('cancellation'), '−20.00');
});
