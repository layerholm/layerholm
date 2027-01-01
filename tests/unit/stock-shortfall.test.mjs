// A spool the stocktaking could not find is a shortfall: it counts nowhere as printed empty and not as printed consumption, also after
// "gone for good", and "found after all" takes everything back, the badge included.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localDay, setTimeZone } from '../../layerholm/lib/util/util.js';
import { reviewApp as fresh } from './lh-app.helpers.mjs';
import { setFeatures } from '../helpers.mjs';

const today = new Date().toLocaleDateString('sv'), month = today.slice(0, 7);
const NOTE = `bei Inventur ${new Date().toLocaleDateString('de-DE')} nicht gefunden`;

/** @param {any} must @param {any} more @returns {Promise<number>} id of a new spool */
const spool = async (must, more) => (await must('POST', 'spools', { manufacturer: 'Lost Ltd', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20,
  purchase_date: today, ...more })).id;
/** Booked out as the stocktaking page does it. @param {any} must @param {number} id */
const lose = (must, id) => must('PUT', `spools/${id}`, { status: 'empty', missing_at: today, missing_prev: 'x', notes: NOTE });
/** The same numbers from every page. @param {any} must */
async function figures(must) {
  const insights = await must('GET', 'insights'), stats = await must('GET', 'stats');
  return {
    report: (await must('GET', `comfort/report?month=${month}`)).data.emptied,
    year: (await must('GET', `review?year=${month.slice(0, 4)}`)).emptied,
    used: stats.used.count,
    perMonth: stats.usedPerMonth.reduce((n, m) => n + m.count, 0),
    badge: (await must('GET', 'badges')).badges.find((b) => b.id === 'first_spool_empty').earned,
    kg: insights.months.reduce((n, m) => n + m.kg, 0),
    cost: insights.use_by_material.reduce((n, m) => n + m.cost, 0),
    shortfall: insights.shortfall,
  };
}

test('a lost spool is a shortfall everywhere, stays one when dismissed, and "found" takes it back', async () => {
  const { app, must } = await fresh();
  try {
    const printed = await spool(must, { price: 30 });
    await must('POST', 'prints', { name: 'Haken', date: today, items: [{ spool_id: printed, grams: 100 }], duration_s: 600, result: 'good' });
    const opened = await spool(must, { status: 'opened', remaining_g: 400 });
    const unused = await spool(must, { weight_g: 500, price: 15 });
    await lose(must, opened);
    await lose(must, unused);
    // 400 g of 1000 g for 20 € = 8 €, plus a new 500 g roll for 15 €; printed: 100 g of 1000 g for 30 € = 3 €
    const lost = { report: 0, year: 0, used: 0, perMonth: 0, badge: false, kg: 0.1, cost: 3, shortfall: { spools: 2, g: 900, cost: 23 } };
    assert.deepEqual(await figures(must), lost);
    await must('POST', 'stocktaking/dismiss', { id: opened });
    assert.deepEqual(await figures(must), lost, 'gone for good changes no number');
    await must('POST', 'stocktaking/restore', { id: unused });
    assert.deepEqual((await figures(must)).shortfall, { spools: 1, g: 400, cost: 8 });
    await must('DELETE', `spools/${opened}`);
    assert.deepEqual((await figures(must)).shortfall, { spools: 1, g: 400, cost: 8 }, 'in the trash');
    await must('DELETE', 'trash/all');
    const gone = await figures(must);
    assert.deepEqual([gone.shortfall.spools, gone.shortfall.g, gone.kg], [1, 400, 0.1], 'trash emptied');
  } finally { await app.stop(); }
});

/** What an older version stored: its badge mark, and a dismissed spool without missing_at. */
function asOlderVersion(dir, id) {
  const db = new DatabaseSync(path.join(dir, 'layerholm.db'));
  db.prepare("UPDATE spools SET missing_at = NULL, missing_prev = 'done' WHERE id = ?").run(id);
  db.prepare("INSERT OR REPLACE INTO alert_state (key, value) VALUES ('badge:first_spool_empty', ?)").run(`${new Date().toISOString()} own`);
  db.close();
}

test('a badge an older version gave for a lost spool goes; one for an emptied spool stays', async () => {
  const { app, must } = await fresh();
  try {
    const id = await spool(must, {});
    await lose(must, id);
    asOlderVersion(app.data, id);
    assert.equal((await figures(must)).report, 0, 'the note of the stocktaking is enough');
    assert.equal((await figures(must)).badge, false);
    await must('POST', 'stocktaking/restore', { id });
    const real = await spool(must, {});
    await must('PUT', `spools/${real}`, { status: 'empty' });
    await lose(must, id);
    assert.equal((await figures(must)).badge, true);
    await must('POST', 'stocktaking/restore', { id });
    assert.equal((await figures(must)).badge, true);
  } finally { await app.stop(); }
});

test('a stored moment belongs to the local day, also shortly after midnight', () => {
  setTimeZone('Europe/Berlin');
  assert.deepEqual(['2026-12-29T23:20:00.000Z', '2026-12-30T22:40:00.000Z'].map(localDay), ['2026-12-30', '2026-12-30']);
});

test('prices without VAT in the calculations: shortfall and consumed material are valued net, also after the spool is gone', async () => {
  const { app, must, call } = await fresh();
  try {
    await setFeatures(call, { purchase_vat: true });
    await must('PUT', 'settings', { price_vat_basis: 'net' });
    const bought = await spool(must, { price: 23.8, vat_mode: 'gross', vat_pct: 19 });
    await must('PUT', `spools/${bought}`, { remaining_g: 900 });
    await lose(must, bought);
    // 20 € net for 1000 g: 900 g are missing
    assert.equal((await figures(must)).shortfall.cost, 18);
    assert.equal((await figures(must)).cost, 2);
    await must('DELETE', `spools/${bought}`);
    assert.equal((await figures(must)).shortfall.cost, 18, 'in the trash');
  } finally { await app.stop(); }
});
