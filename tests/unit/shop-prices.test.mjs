// Multi packs of the shop search, order mails in a foreign currency and the labels of the two totals of the wish list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';
import { resultRow } from '../../layerholm/lib/inventory/shop-search.js';
import { createShopLinks } from '../../layerholm/lib/inventory/purchasing.js';

test('a hit "4 x 1 kg" holds 4 spools: one pack covers 3 wanted ones', () => {
  const ref = { name: 'Testmarke PLA Rot', manufacturer: 'Testmarke', material: 'PLA', spool: true };
  const hit = resultRow(ref, { url: 'https://shop.test/a', host: 'shop.test', title: 'Testmarke PLA Rot 4 x 1 kg', price: 69.9 });
  assert.equal(hit.pack_qty, 4);
  assert.equal(resultRow({ ...ref, spool: false }, { title: 'Düsen 5er Pack', price: 9 }).pack_qty, 1);
  const db = { prepare: () => ({ get: () => undefined }) };
  const { shipSearchResults } = createShopLinks(/** @type {any} */ ({ db, PRICE_EPSILON: 0.001, round2: (x) => Math.round(x * 100) / 100 }));
  shipSearchResults([hit], 3, 4.95);
  assert.equal(/** @type {any} */ (hit).total, 74.85);
});

test('foreign currency mail: the card names the open price, booking asks first', () => {
  const said = [], receipt = source('goods-receipt.js');
  const ctx = vm.createContext({ esc: String, plural: (n, a, b) => (n === 1 ? a : b), confirm: (t) => (said.push(t), false), goodsReceiptDraft: null });
  for (const name of ['goodsReceiptForeign', 'goodsReceiptOpenPrices']) vm.runInContext(new RegExp(`^const ${name} = .*$`, 'm').exec(receipt)[0], ctx);
  vm.runInContext(cut(receipt, 'function goodsReceiptOpenPricesOk'), ctx);
  vm.runInContext(cut(source('inflow.js'), 'function inflowOpenPriceHtml'), ctx);
  const foreign = { ki: { currency: 'CHF' }, items: [{ price: '' }, { price: '5' }] };
  assert.match(ctx.inflowOpenPriceHtml(foreign), /keine Euro-Preise/);
  assert.equal(ctx.inflowOpenPriceHtml({ ki: { currency: 'EUR' }, items: [{ price: '' }] }), '');
  ctx.goodsReceiptDraft = foreign;
  assert.equal(ctx.goodsReceiptOpenPricesOk(), false);
  assert.match(said[0], /1 Position hat noch keinen Preis/);
  ctx.goodsReceiptDraft = { items: [{ price: '' }] };
  assert.equal(ctx.goodsReceiptOpenPricesOk(), true);
  // source guard: the booking function needs the whole receipt window, only the question before booking is checked
  assert.match(receipt, /if \(!goodsReceiptOpenPricesOk\(\)\) return;/);
  // source guard: the card total is written inside the large page template
  assert.match(source('inflow.js'), /fmtItemPrice\(x\.total\)/);
});

test('wish list: the total of a folder says with shipping, the total at the bottom without', () => {
  const text = source('shopping-list.js');
  // source guard: the sentence sits in a page template
  assert.match(text, /Wunschzettel gesamt ohne Versand/);
  // source guard: the sentence sits in a page template
  assert.match(text, /mit Versand<\/small>/);
});
