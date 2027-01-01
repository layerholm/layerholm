// Maker, material and colour of a deleted spool stay in every look back: from the trash, and after the trash was emptied from the label
// stored with the print.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewApp } from './lh-app.helpers.mjs';

const today = new Date().toLocaleDateString('sv'), month = today.slice(0, 7);

/** The names every page gives the filament of the month. @param {any} must */
async function names(must) {
  const insights = await must('GET', 'insights'), year = await must('GET', `review?year=${month.slice(0, 4)}`);
  const review = await must('GET', `monthreview?month=${month}`), report = await must('GET', `comfort/report?month=${month}`);
  return {
    usage: insights.use_by_material.map((m) => [m.material, m.kg]),
    usageColors: insights.use_by_color.map((c) => [c.manufacturer, c.material, c.color, c.color_hex]),
    failed: insights.fail_by_material.map((m) => [m.material, m.grams]),
    year: [year.materials.map((m) => [m.material, m.g]), year.colors.map((c) => [c.color, c.color_hex])],
    month: [review.materials.map((m) => [m.material, m.g]), review.colors.map((c) => [c.color, c.color_hex])],
    report: report.data.materials.map((m) => [m.mat, m.g]),
    reach: insights.reach.map((r) => r.label),
  };
}

test('a deleted spool keeps its names in the reviews, also after the trash is emptied', async () => {
  const { app, must } = await reviewApp();
  try {
    const spool = { manufacturer: 'Gone Ltd', material: 'PLA Matte', color: 'Sky Blue', color_hex: '#3366ff', weight_g: 1000, price: 20, purchase_date: today };
    const id = (await must('POST', 'spools', spool)).id;
    await must('POST', 'prints', { name: 'Haken', date: today, items: [{ spool_id: id, grams: 100 }], duration_s: 600, result: 'good' });
    const before = await names(must);
    assert.deepEqual(before.usage, [['PLA Matte', 0.1]]);
    await must('DELETE', `spools/${id}`);
    assert.deepEqual(await names(must), before, 'in the trash');
    assert.equal((await must('GET', 'insights')).use_by_material[0].cost, 2, '100 g of 1000 g for 20 €');
    await must('DELETE', 'trash/all');
    const after = await names(must);
    // the colour code and the price went with the trash; the label "Gone Ltd PLA Matte Sky Blue" is what is left
    const noHex = JSON.parse(JSON.stringify(before).replaceAll('"#3366ff"', 'null'));
    assert.deepEqual(after, noHex, 'trash emptied');
  } finally { await app.stop(); }
});

test('the year review opens the newest year with prints: a roll bought in January does not hide the year before', async () => {
  const { app, must } = await reviewApp();
  try {
    await must('POST', 'spools', { manufacturer: 'Demo', material: 'PLA', color: 'Blau', weight_g: 1000, price: 20, purchase_date: '2025-01-01' });
    assert.equal((await must('GET', 'review')).year, '2025', 'no print yet: the year of the purchase');
    await must('POST', 'prints', { name: 'Haken', date: '2024-12-30', grams: 100, duration_s: 600, result: 'good' });
    const review = await must('GET', 'review');
    assert.deepEqual([review.year, review.years, review.prints], ['2024', ['2025', '2024'], 1]);
    assert.equal((await must('GET', 'review?year=2025')).year, '2025', 'a chosen year stays');
  } finally { await app.stop(); }
});
