// The goods receipt shows the share of the shipping before booking, the server books it: both must split to the same cent.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { pieceCents, shippingShares } from '../../layerholm/lib/inventory/goods-receipt.js';

const source = fs.readFileSync(new URL('../../layerholm/public/inflow.js', import.meta.url), 'utf8');
/** Source of one function of the page. @param {string} name @returns {string} */
const code = (name) => new RegExp(`^function ${name}\\([\\s\\S]*?^\\}`, 'm').exec(source)?.[0] || '';
/** Stand-ins for the helpers of the goods receipt: whole quantity, price per piece or for all. */
const helpers = { INFLOW_CENTS: 100, inflowQty: (it) => it.qty, goodsReceiptLineTotal: (it) => (it.price_mode === 'total' ? it.price : it.price * it.qty) };

test('shares of the shipping: the page splits like the server', () => {
  const shares = vm.runInNewContext(`${code('inflowShippingShares')}; inflowShippingShares`);
  const weights = [[1667, 1666, 1667, 666], [0, 0, 0], [500], [1, 2, 3, 4, 5], [0, 5, 0], [2000, 1000], [333, 333, 334, 0]];
  for (const w of weights) {
    for (const cents of [0, 1, 2, 3, 100, 346, 490, 9999]) assert.deepEqual([...shares(w, cents)], shippingShares(w, cents), `${w} / ${cents}`);
  }
});

test('pieces of a line: the page splits like the server', () => {
  const pieces = vm.runInNewContext(`${code('inflowPieceCents')}; inflowPieceCents`, helpers);
  for (const kind of ['spool', 'hotend', 'expense']) {
    for (const [qty, price, price_mode] of [[1, 20, 'unit'], [3, 50, 'total'], [3, 33.33, 'total'], [2, 3.33, 'unit'], [7, 0.01, 'total'], [4, 0, 'unit']]) {
      const total = price_mode === 'total' ? price : price * qty;
      assert.deepEqual([...pieces({ kind, qty, price, price_mode })], pieceCents(kind, qty, Math.round(total * 100)), `${kind} ${qty} x ${price} ${price_mode}`);
    }
  }
});
