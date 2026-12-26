// Electricity page: hourly values become local days and months (with the change to winter time), costs at the current price and, with
// PV, grid share at the price and the rest at the feed-in tariff. Values calculated by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

process.env.TZ = 'Europe/Berlin';
const { createPowerEvaluation } = await import('../../layerholm/lib/power/power-evaluation.js');
const { createPv } = await import('../../layerholm/lib/power/pv.js');
const { kwhText } = await import('../../layerholm/lib/power/power-drying.js');

/** Evaluation over these hourly rows [hour, outlet role, wh, printing_wh, grid_wh] with these settings. @param {any[][]} rows @param {object} settings */
function stats(rows, settings) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE power_log (hour TEXT, key TEXT, role TEXT, wh REAL, printing_wh REAL DEFAULT 0, grid_wh REAL);
    CREATE TABLE power_meter (key TEXT, wh REAL, ts INTEGER); CREATE TABLE printers (id INTEGER, name TEXT, ip TEXT, active INTEGER);
    CREATE TABLE prints (energy_wh REAL, cost_power REAL)`);
  const insert = db.prepare('INSERT INTO power_log (hour, key, role, wh, printing_wh, grid_wh) VALUES (?, ?, ?, ?, ?, ?)');
  rows.forEach(([hour, outletRole, wh, printing = 0, grid = null], i) => insert.run(hour, `k${i}`, outletRole, wh, printing, grid));
  /** The settings of this run. @returns {object} */
  const getSettings = () => settings;
  const evaluation = createPowerEvaluation({ db, getSettings, getRow: () => null, pv: createPv({ getSettings }), getAms: () => [],
    pidOfRole: () => null, runtimes: new Map(), outlets: new Map(), powerConfig: () => ({ map: {} }) });
  return /** @type {any} */ (evaluation.cachedPowerStats(new URL('http://app/?days=92')));
}
/** Values of one day, rounded to cents. */
const day = (s, date) => { const d = s.daily.find((x) => x.date === date); return [d.print, d.idle, d.ams, Math.round(d.eur * 100) / 100]; };

test('hours count for the local day, also on the night of the change to winter time', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-20T12:00:00Z') });
  // Berlin is UTC+2 until 25 October 01:00 UTC, then UTC+1
  const s = stats([['2026-10-24T21', 'printer', 100], ['2026-10-24T22', 'printer', 200, 150], ['2026-10-25T12', 'ams:1', 50],
    ['2026-10-25T22', 'printer:2', 300], ['2026-10-25T23', 'printer', 400], ['2026-10-25T12', 'other', 999]], { power_price: 0.4 });
  assert.deepEqual(day(s, '2026-10-24'), [0, 100, 0, 0.04]);
  assert.deepEqual(day(s, '2026-10-25'), [150, 350, 50, 0.22], '550 Wh at 0.40 EUR/kWh, the other device does not count');
  assert.deepEqual(day(s, '2026-10-26'), [0, 400, 0, 0.16]);
  assert.equal(s.since, '2026-10-24');
  assert.deepEqual(s.monthly.map((m) => [m.month, Math.round(m.eur * 100) / 100]), [['2026-10', 0.42]]);
  assert.equal(s.daily.length, 92);
  assert.equal(s.daily.at(-1).date, '2026-12-20');
});

test('with PV only the grid share costs the full price, the rest the feed-in tariff', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-20T12:00:00Z') });
  // 1000 Wh, 250 Wh from the grid: 0.25 x 0.40 + 0.75 x 0.08 = 0.16; a grid value above the use counts as the use: 100 Wh x 0.40 = 0.04
  const rows = [['2026-12-18T10', 'printer', 1000, 0, 250], ['2026-12-19T10', 'printer', 100, 0, 900]];
  const s = stats(rows, { power_price: 0.4, pv_enabled: 1, feed_in_price: 0.08 });
  assert.equal(day(s, '2026-12-18')[3], 0.16);
  assert.equal(day(s, '2026-12-19')[3], 0.04);
  assert.equal(day(stats(rows, { power_price: 0.4 }), '2026-12-18')[3], 0.4, 'without PV everything at the price');
});

test('consumption as text', () => {
  assert.equal(kwhText(1234), '1,23 kWh');
  assert.equal(kwhText(0), '0,00 kWh');
  assert.equal(kwhText(20000), '20,00 kWh');
});

test('meter readings: printer outlets first, stored reading without a live value, other devices left out', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE power_log (hour TEXT, key TEXT, role TEXT, wh REAL, printing_wh REAL, grid_wh REAL);
    CREATE TABLE power_meter (key TEXT, wh REAL, ts INTEGER); CREATE TABLE printers (id INTEGER, name TEXT, ip TEXT, active INTEGER);
    CREATE TABLE prints (energy_wh REAL, cost_power REAL); INSERT INTO power_meter VALUES ('10.0.0.5#0', 1234, 0);
    INSERT INTO printers VALUES (1, 'Links', 'a', 1), (2, 'Rechts', 'b', 1)`);
  const outlets = new Map([['10.0.0.6#0', { w: 42, wh: 500, ts: Date.now() }]]);
  const map = { '10.0.0.6#0': 'ams:1', '10.0.0.5#0': 'printer:2', '10.0.0.5#1': 'other' };
  const evaluation = createPowerEvaluation({ db, getSettings: () => ({}), getRow: () => ({ name: 'Rechts' }), pv: createPv({ getSettings: () => ({}) }),
    getAms: () => /** @type {any} */ ([{ id: 1, name: 'Box' }]), pidOfRole: () => 2, runtimes: new Map(), outlets, powerConfig: () => /** @type {any} */ ({ map }) });
  const { meters } = /** @type {any} */ (evaluation.cachedPowerStats(new URL('http://app/')));
  assert.deepEqual(meters.map((m) => [m.label, m.wh, m.w, m.measured]), [['Drucker Rechts', 1234, null, true], ['Box', 500, 42, true]]);
});

test('the outlet of the dryer is called Filamenttrockner, not the multi-colour unit', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE power_log (hour TEXT, key TEXT, role TEXT, wh REAL, printing_wh REAL DEFAULT 0, grid_wh REAL);
    CREATE TABLE power_meter (key TEXT, wh REAL, ts INTEGER); CREATE TABLE printers (id INTEGER, name TEXT, ip TEXT, active INTEGER);
    CREATE TABLE prints (energy_wh REAL, cost_power REAL)`);
  /** No settings. */
  const getSettings = () => ({});
  const evaluation = createPowerEvaluation({ db, getSettings, getRow: () => null, pv: createPv({ getSettings }), getAms: () => [],
    pidOfRole: () => null, runtimes: new Map(), outlets: new Map(), powerConfig: () => ({ map: { '192.0.2.9#0': 'dryer' } }) });
  const meters = /** @type {any} */ (evaluation.cachedPowerStats(new URL('http://app/?days=7'))).meters;
  assert.deepEqual(meters.map((m) => m.label), ['Filamenttrockner']);
});
