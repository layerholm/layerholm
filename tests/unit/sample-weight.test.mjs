// A sample is no bought spool: it counts neither in their number nor in their weight, its price stays in the spending.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewApp } from './lh-app.helpers.mjs';

const today = new Date().toLocaleDateString('sv');

test('a sample adds its price, not its weight', async () => {
  const { app, must } = await reviewApp();
  try {
    const spool = { manufacturer: 'Small Ltd', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20, purchase_date: today };
    await must('POST', 'spools', spool);
    await must('POST', 'spools', { ...spool, weight_g: 50, price: 5, is_sample: true });
    assert.deepEqual((await must('GET', `review?year=${today.slice(0, 4)}`)).bought, { n: 1, eur: 25, kg: 1 });
    const key = encodeURIComponent('Small Ltd|PLA|Rot');
    const [compared] = await must('GET', `stockplus/compare?a=${key}&b=${key}`);
    assert.deepEqual([compared.spools, compared.in_stock, compared.bought_kg], [1, 1, 1]);
  } finally { await app.stop(); }
});
