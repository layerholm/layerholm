// The mark „shipping is inside the price“ of a line (lib/inventory/receipt-carry.js) stays with a changed line, a copy is a new piece.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './browser-source.mjs';

test('another kind keeps the mark, a duplicated line drops it', () => {
  /** @type {any} */
  const draft = { items: [{ kind: 'spool', price: '22', qty: 1, shipping_in: true }] };
  const ctx = loadScripts(['goods-receipt.js'], { ROUTES: {}, store: { get: () => draft, set: Boolean }, feat: () => false, today: String,
    locRemember: () => [],
    goodsReceiptSaveDraft: Boolean, goodsReceiptDrawLines: Boolean, $: () => null });
  assert.equal(ctx.goodsReceiptConvertLine(draft.items[0], 'expense').shipping_in, true);
  ctx.goodsReceiptSaveDraft = ctx.goodsReceiptDrawLines = Boolean;
  ctx.goodsReceiptDuplicateLine(0);
  assert.equal(draft.items.length, 2);
  assert.equal(draft.items[1].shipping_in, undefined);
});
