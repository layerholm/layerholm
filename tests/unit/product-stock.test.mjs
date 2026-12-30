// The computation of the finished-product stock (lib/inventory/product-stock.js): every state a print can have, parts and bookings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { goodPieces, variantStock } from '../../layerholm/lib/inventory/product-stock.js';

/** An assignment of a print: good print of 4 pieces, changed by `over`. @param {Record<string, any>} [over] */
const row = (over = {}) => ({ qty: 4, good: null, review: 0, success: 1, parts_ok: null, parts_total: null, print_rows: 1, product_part_id: 0, ...over });

test('a print counts by its state: running or unrated nothing, good all, partly good the share, failed nothing', () => {
  assert.deepEqual(goodPieces(row()), { count: 4, waiting: false });
  assert.deepEqual(goodPieces(row({ review: 1 })), { count: 0, waiting: true }, 'waits for rating');
  assert.deepEqual(goodPieces(row({ review: 2 })), { count: 0, waiting: true }, 'any review flag waits');
  assert.deepEqual(goodPieces(row({ success: 0 })), { count: 0, waiting: false }, 'failed');
  assert.deepEqual(goodPieces(row({ success: 0, parts_ok: 3, parts_total: 8 })), { count: 1, waiting: false }, '4 × 3/8 rounded down');
  assert.deepEqual(goodPieces(row({ success: 0, parts_ok: 0, parts_total: 8 })), { count: 0, waiting: false });
  assert.deepEqual(goodPieces(row({ success: 0, parts_ok: 3, parts_total: 8, good: 3 })), { count: 3, waiting: false }, 'entered by hand wins');
  assert.deepEqual(goodPieces(row({ success: 0, parts_ok: 3, parts_total: 8, good: 9 })), { count: 4, waiting: false }, 'never more than assigned');
  assert.deepEqual(goodPieces(row({ success: 0, parts_ok: 3, parts_total: 8, print_rows: 2 })), { count: 0, waiting: true }, 'several rows: the good pieces are asked');
  assert.deepEqual(goodPieces(row({ success: 1, good: 1 })), { count: 4, waiting: false }, 'a print corrected to good counts all again');
});

/** A booking. @param {string} kind @param {number} qty @param {number} [part] */
const move = (kind, qty, part = 0) => ({ kind, qty, product_part_id: part });

test('bookings: stored, free, minimum', () => {
  const v = variantStock({ id: 1, min_stock: 5 }, [], [row({ qty: 10 })],
    [move('opening', 3), move('reserved', 2), move('sold', 4), move('own_use', 1), move('gift', 1), move('scrap', 1), move('correction', -2)]);
  assert.equal(v.printed, 10);
  assert.equal(v.opening, 3);
  assert.equal(v.stored, 10 + 3 - 2 - 4 - 1 - 1 - 1);
  assert.equal(v.free, v.stored - 2);
  assert.equal(v.low, true);
  assert.equal(variantStock({ id: 1, min_stock: null }, [], [], []).low, false, 'without a minimum nothing is low');
});

test('parts: the scarcest part decides, taken-over part pieces complete sets', () => {
  const parts = [{ id: 7, name: 'Box', per_product: 1 }, { id: 8, name: 'Lid', per_product: 2 }];
  const prints = [row({ qty: 5, product_part_id: 7, print_rows: 1 }), row({ qty: 5, product_part_id: 8 })];
  const v = variantStock({ id: 1 }, parts, prints, []);
  assert.equal(v.printed, 2, '5 boxes and 5 lids make 2 sets');
  assert.deepEqual(v.parts.map((p) => p.pieces), [5, 5]);
  const carried = variantStock({ id: 1 }, parts, prints, [move('opening', 3, 8), move('opening', 1, 0)]);
  assert.equal(carried.printed, 2);
  assert.equal(carried.stored, 4 + 1, '8 lids make 4 sets, plus one whole piece');
  assert.equal(carried.opening, 3, 'the sets completed by taken-over pieces count as opening stock');
  assert.equal(variantStock({ id: 1 }, parts, [row({ product_part_id: 7 })], []).stored, 0, 'a missing part means none');
});
