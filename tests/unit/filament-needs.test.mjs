// "Für alles in der Warteschlange fehlt": all rolls of the same material and colour count together, no gram twice, and the box never
// contradicts the printer row below it. Also fast for a large workshop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client } from '../helpers.mjs';
import { testGcode } from '../fake-moonraker.mjs';
import { against, gaps, fittingSpools, slotSpools } from '../../layerholm/lib/printing/filament-needs.js';

// how the app reads a spool
const of = { effRemaining: (/** @type {any} */ s) => s.g, spoolLabel: (/** @type {any} */ s) => `R${s.id}` };
/** A demand and the spools it can use. @param {number} need_g @param {number[]} pool @returns {any} */
const demand = (need_g, pool) => ({ need: { label: 'PLA Rot', need_g }, pool });

test('a gram counts once, also where two demands share a roll', () => {
  const rest = new Map([[1, 100], [2, 100]]);
  assert.deepEqual(gaps([{ need: 100, pool: [1, 2] }, { need: 100, pool: [1] }], rest), [0, 0], 'the first gives roll 1 up for roll 2');
  assert.deepEqual(gaps([{ need: 80, pool: [1] }, { need: 80, pool: [1] }], rest), [0, 60]);
  assert.deepEqual(gaps([{ need: 150, pool: [1, 2] }, { need: 100, pool: [2] }, { need: 10, pool: [] }], rest), [0, 50, 10]);
  assert.deepEqual([...rest], [[1, 100], [2, 100]], 'the stock itself is not changed');
});

test('an unweighed roll is never called empty', () => {
  const [row] = against([demand(1500, [1, 2])], [{ id: 1, g: 200 }, { id: 2, g: null, weight_g: 1000 }], of);
  assert.deepEqual([row.have_g, row.missing_g, row.unknown_rest], [200, 300, ['R2']]);
});

test('which rolls fit: material, colour, the suggested sort and what sits in a slot the app may choose', () => {
  const spool = (/** @type {number} */ id, /** @type {string} */ material, /** @type {string} */ color_hex) => ({ id, material, color_hex, color: '' });
  const stock = [spool(1, 'PLA', '#ff0000'), spool(2, 'PLA', '#e4002b'), spool(3, 'PLA', '#0000ff'), spool(4, 'PETG', '#ff0000'), spool(5, 'PLA+', '#000000')];
  const red = { type: 'PLA', color: '#FF0000' };
  assert.deepEqual(fittingSpools(red, null, { stock, slotted: [] }), [1, 2]);
  assert.deepEqual(fittingSpools(red, null, { stock, slotted: [{ type: 'PLA+', color: '#ff0000', id: 5 }, { type: 'PLA', color: '#ff0000', id: 99 }] }), [1, 2, 5]);
});

test('60 entries on 600 rolls stay fast', () => {
  const stock = Array.from({ length: 600 }, (_, i) => ({ id: i, g: 40 }));
  const demands = Array.from({ length: 60 }, (_, i) => demand(900, stock.filter((s) => s.id % (1 + (i % 5)) === 0).map((s) => s.id)));
  const start = performance.now();
  const rows = against(demands, stock, of);
  assert.equal(rows.reduce((g, r) => g + r.missing_g, 0), 60 * 900 - 600 * 40);
  assert.ok(performance.now() - start < 1000, `${Math.round(performance.now() - start)} ms`);
});

test('the queue counts the rolls of every maker together and merges kinds that use the same rolls', async () => {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: 'filament-needs-test-1' });
    await call('PUT', 'settings', { ui: { features: { planned: true, queue: true } } });
    const red = { material: 'PLA', color: 'Rot', color_hex: '#FF0000', weight_g: 1000, price: 20, status: 'opened' };
    for (const [manufacturer, remaining_g] of [['Acme', 40], ['Zeta', 900]]) await call('POST', 'spools', { ...red, manufacturer, remaining_g });
    const gcode = testGcode(0.4).replace(/^; filament used \[g\].*$/m, '; filament used [g] = 60');
    const [first] = (await call('POST', 'planned/upload?name=a.gcode', Buffer.from(gcode), 'a', 'application/octet-stream')).ids;
    /** @returns {Promise<any[]>} */
    const needs = async () => (await call('GET', 'planned')).needs;
    const [row] = await needs();
    assert.deepEqual([row.label, row.need_g, row.have_g, row.missing_g], ['PLA Rot', 60, 940, 0]);
    await call('PUT', `planned/${first}`, { qty: 20 });
    const [more] = await needs();
    assert.deepEqual([more.need_g, more.have_g, more.missing_g], [1200, 940, 260]);
  } finally { await S.stop(); }
});

test('a roll the start command could take from a slot is read from the slots of the printer', () => {
  const live = { ams: [{ id: 0, name: 'AMS A', trays: [{ slot: 2, type: 'PLA', color: '#ff0000', empty: false }] }] };
  const deps = { db: { prepare: () => ({ get: (/** @type {number} */ unit, /** @type {number} */ slot) => ({ id: unit * 10 + slot }) }) }, printerIds: () => [1],
    printerConfig: () => ({ iface: 'bambu' }), bambuLive: () => live, amsToApp: () => new Map([[0, { id: 7 }]]),
    getSettings: () => ({ ui: { features: { bambu_send: true, live_control: true } } }) };
  assert.deepEqual(slotSpools(deps), [{ type: 'PLA', color: '#ff0000', id: 72 }]);
  assert.deepEqual(slotSpools({ ...deps, getSettings: () => ({}) }), [], 'the app does not choose the slots');
});
