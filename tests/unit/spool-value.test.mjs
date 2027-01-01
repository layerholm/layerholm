// The key figures above the stock list (lib/inventory/spool-value.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stockKeyFigures } from '../../layerholm/lib/inventory/spool-value.js';

/** Grams left as the core counts them: new without a measurement is full, opened without one is unknown. @param {any} s */
const restOf = (s) => s.remaining_g ?? (s.status === 'new' ? s.weight_g : null);
/** @param {Record<string, any>} more */
const spool = (more) => ({ id: 1, status: 'new', weight_g: 1000, price: 20, remaining_g: null, is_sample: 0, ...more });

test('used-up spools and samples count nowhere; unpriced and unknown ones are counted apart', () => {
  const list = [spool({ id: 1 }), spool({ id: 2, status: 'opened', remaining_g: 100 }), spool({ id: 3, price: null }), spool({ id: 4, status: 'opened' }),
    spool({ id: 5, status: 'empty', remaining_g: 0 }), spool({ id: 6, is_sample: 1, weight_g: 50 })];
  assert.deepEqual(stockKeyFigures(list, restOf, 150), { grams: 2100, unknown: 1, low_ids: [2], value: 22, unpriced: 1 });
});

test('a small spool is low at a quarter of its weight, not at the set limit', () => {
  assert.deepEqual(stockKeyFigures([spool({ weight_g: 250, status: 'opened', remaining_g: 62 }), spool({ id: 2, weight_g: 250, status: 'opened', remaining_g: 63 })],
    restOf, 150).low_ids, [1]);
});
