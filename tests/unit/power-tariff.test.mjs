// Electricity price by time of day or from a Home Assistant sensor: windows, change of the clocks, sensor prices over time and every
// place that turns consumption into euros, all against the same recording. Values calculated by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';

process.env.TZ = 'Europe/Berlin';
const { createTariff, sensorPrice, tariffChecks, PRICE_MAX_AGE_MS } = await import('../../layerholm/lib/power/tariff.js');
const { createPv } = await import('../../layerholm/lib/power/pv.js');
const { createPowerEvaluation } = await import('../../layerholm/lib/power/power-evaluation.js');
const { createPowerHistory } = await import('../../layerholm/lib/power/power-history.js');
const { createPrintCosts, createCalculation } = await import('../../layerholm/lib/printing/print-costs.js');
const { createPrintBooking } = await import('../../layerholm/lib/printing/print-auto-booking.js');
const { setupSchema } = await import('../../layerholm/lib/db/schema.js');
const { zoneSqlRegister } = await import('../../layerholm/lib/core/time-zone.js');
const { spoolLabel } = await import('../../layerholm/lib/util/util.js');

const HOUR = 3600000;
/** Cheap at night, 0.40 EUR for the rest. @param {object} [more] @returns {Record<string, any>} */
const NIGHT = (more = {}) => ({ power_price: 0.4, power_price_mode: 'time', power_windows: [{ from: '22:00', to: '06:00', price: 0.2, days: [] }], ...more });
/** Cents. @param {number} v @returns {number} */
const cents = (v) => Math.round(v * 10000) / 10000;
/** Tariff over these settings. @param {Record<string, any>} settings @param {DatabaseSync} [db] */
const tariff = (settings, db) => createTariff({ getSettings: () => settings, db, explain: (e) => e.message });
/** Average between two ISO times. */
const average = (t, from, to) => cents(t.average(Date.parse(from), Date.parse(to)));

/** Database with the real schema and the module tables the costs read. @returns {DatabaseSync} */
function database() {
  const db = new DatabaseSync(':memory:');
  zoneSqlRegister(db);
  setupSchema(db);
  db.exec(`CREATE TABLE IF NOT EXISTS parts (id INTEGER PRIMARY KEY, name TEXT, unit TEXT, price REAL);
    CREATE TABLE IF NOT EXISTS model_parts (model_id INTEGER, part_id INTEGER, qty REAL);
    CREATE TABLE IF NOT EXISTS planned_parts (planned_id INTEGER, part_id INTEGER, qty REAL);
    CREATE TABLE IF NOT EXISTS maint_log (id INTEGER PRIMARY KEY, printer_id INTEGER, title TEXT, done_at TEXT, note TEXT, cost REAL);
    ALTER TABLE planned_prints ADD COLUMN model_id INTEGER;`);
  db.exec("DELETE FROM printers; INSERT INTO printers (id, name, price, lifetime_hours, power_w, ip) VALUES (2, 'P1', 0, 0, 500, '192.0.2.5')");
  return db;
}

test('windows over midnight, several windows and a print across them', () => {
  const t = tariff(NIGHT());
  assert.equal(average(t, '2026-12-18T22:00:00Z', '2026-12-18T23:00:00Z'), 0.2, '23:00 local');
  assert.equal(average(t, '2026-12-18T04:00:00Z', '2026-12-18T06:00:00Z'), 0.3, '05:00 to 07:00 local: one hour each');
  assert.equal(average(t, '2026-12-18T04:45:00Z', '2026-12-18T05:15:00Z'), 0.3, 'the window ends inside the hour');
  assert.equal(average(t, '2026-12-18T11:00:00Z', '2026-12-18T12:00:00Z'), 0.4, 'the rest has the base price');
  const two = tariff(NIGHT({ power_windows: [{ from: '12:00', to: '13:00', price: 0.1, days: [] }, { from: '00:00', to: '24:00', price: 0.3, days: [] }] }));
  assert.equal(average(two, '2026-12-18T11:00:00Z', '2026-12-18T13:00:00Z'), 0.2, '12:00 to 13:00 the first window, then the second');
});

test('weekdays: a window over midnight belongs to the day it starts on', () => {
  const friday = tariff(NIGHT({ power_windows: [{ from: '22:00', to: '06:00', price: 0.2, days: [5] }] }));
  // 18 December 2026 is a Friday
  assert.equal(average(friday, '2026-12-19T02:00:00Z', '2026-12-19T03:00:00Z'), 0.2, 'Saturday 03:00 belongs to Friday night');
  assert.equal(average(friday, '2026-12-18T02:00:00Z', '2026-12-18T03:00:00Z'), 0.4, 'Friday 03:00 belongs to Thursday night');
  assert.equal(average(friday, '2026-12-18T21:00:00Z', '2026-12-18T22:00:00Z'), 0.2, 'Friday 22:00');
});

test('change of the clocks: the windows follow the local time', () => {
  const t = tariff(NIGHT());
  assert.equal(average(t, '2026-10-24T20:00:00Z', '2026-10-25T05:00:00Z'), 0.2, 'autumn: the night has nine hours');
  assert.equal(average(t, '2026-10-25T04:00:00Z', '2026-10-25T06:00:00Z'), 0.3, 'autumn: 06:00 is 05:00 UTC');
  assert.equal(average(t, '2026-03-28T21:00:00Z', '2026-03-29T04:00:00Z'), 0.2, 'spring: the night has seven hours');
  assert.equal(average(t, '2026-03-29T03:00:00Z', '2026-03-29T05:00:00Z'), 0.3, 'spring: 06:00 is 04:00 UTC');
});

test('sensor values: euros or cents per kWh, negative prices, everything else refused', () => {
  /** State of a sensor. */
  const state = (value, unit) => ({ state: value, attributes: { unit_of_measurement: unit } });
  assert.equal(sensorPrice(state('0.2534', '€/kWh')), 0.2534);
  assert.equal(sensorPrice(state('25.34', 'ct/kWh')), 0.2534);
  assert.equal(sensorPrice(state('-5', 'ct/kWh')), -0.05);
  assert.equal(sensorPrice(state('-0.02', 'EUR/kWh')), -0.02);
  assert.throws(() => sensorPrice(state('unavailable', '€/kWh')), /statt einer Zahl/);
  assert.throws(() => sensorPrice(state('12', 'W')), /€\/kWh oder ct\/kWh/);
  assert.throws(() => sensorPrice(state('250', '€/kWh')), /nicht plausibel/);
});

/** A sensor behind a stand-in Home Assistant and a clock that the test moves. @param {any} t */
function sensorWorld(t) {
  const start = Date.parse('2026-12-18T10:00:00Z');
  const sensor = { answer: '30' };
  t.mock.timers.enable({ apis: ['Date'], now: start });
  t.mock.method(globalThis, 'fetch', async () => (sensor.answer === 'down' ? new Response('', { status: 500 })
    : Response.json({ state: sensor.answer, attributes: { unit_of_measurement: 'ct/kWh', friendly_name: 'Strom' } })));
  const db = database();
  const tar = tariff({ power_price: 0.4, power_price_mode: 'ha', ha_url: 'http://ha.test', ha_token: 'token', ha_price_entity: 'sensor.price' }, db);
  let now = start;
  /** Move on and read the sensor. @param {number} minutes */
  const after = async (minutes) => { now += minutes * 60000; t.mock.timers.setTime(now); await tar.poll(); };
  /** Stored rows as [from minute, until minute, price]. */
  const rows = () => db.prepare('SELECT * FROM power_price_log ORDER BY from_ms').all()
    .map((r) => [(r.from_ms - start) / 60000, (r.until_ms - start) / 60000, r.price]);
  return { sensor, tar, after, rows };
}

test('sensor prices are kept with their time, only changes add rows, an old price gives way to the base price', async (t) => {
  const { sensor, tar, after, rows } = sensorWorld(t);
  await after(0);
  await after(1);
  assert.deepEqual(rows(), [[0, 0, 0.3]], 'an unchanged price is not written every time');
  await after(29);
  sensor.answer = '-10';
  await after(30);
  assert.deepEqual(rows(), [[0, 60, 0.3], [60, 60, -0.1]]);
  assert.deepEqual([tar.status().source, tar.status().price_now], ['sensor', -0.1]);
  sensor.answer = 'down';
  await after(30);
  assert.deepEqual([tar.status().source, tar.status().price_now], ['stale', -0.1], 'the last known price still counts');
  assert.match(tar.status().error, /500/);
  await after(PRICE_MAX_AGE_MS / 60000);
  assert.deepEqual([tar.status().source, tar.status().price_now], ['base', 0.4]);
  // the past stays: 0.30 for one hour, then -0.10; three hours later there is nothing recent, so the base price
  assert.equal(average(tar, '2026-12-18T10:00:00Z', '2026-12-18T11:00:00Z'), 0.3);
  assert.equal(average(tar, '2026-12-18T15:00:00Z', '2026-12-18T16:00:00Z'), 0.4);
  assert.equal(average(tar, '2026-12-18T09:00:00Z', '2026-12-18T10:00:00Z'), 0.4, 'before the first reading');
});

test('one price: no time, no database, nothing changes', () => {
  const t = tariff({ power_price: 0.4, power_windows: [{ from: '00:00', to: '24:00', price: 0.1, days: [] }] });
  assert.equal(t.pricer(), null);
  assert.equal(t.jobPrice({ started_at: '2026-12-18T04:00:00Z', price_wh: 10, priced_wh: 100 }, 3600), null);
  assert.equal(t.aheadNote(), null);
  assert.equal(t.signature(Date.now()), null);
});

test('estimates made in advance name the price they use', () => {
  assert.equal(tariff(NIGHT()).aheadNote(), 'Strom rechnet diese Vorschau mit dem Grundpreis von 0,40 €/kWh.');
});

test('the settings are checked', () => {
  const checks = tariffChecks(class extends Error {
    /** Error with a status. @param {number} status @param {string} message */
    constructor(status, message) { super(message); this.status = status; }
  });
  assert.throws(() => checks.power_price_mode('other'), /unbekannte Art/);
  assert.throws(() => checks.power_windows([{ from: '10:00', to: '10:00', price: 0.2 }]), /Von und bis/);
  assert.throws(() => checks.power_windows([{ from: '25:00', to: '10:00', price: 0.2 }]), /Von und bis/);
  assert.throws(() => checks.power_windows([{ from: '10:00', to: '11:00', price: -1 }]), /Preis/);
  assert.deepEqual(checks.power_windows([{ from: '22:00', to: '06:00', price: '0,21', days: [5, 5, 9, 1] }]),
    [{ from: '22:00', to: '06:00', price: 0.21, days: [1, 5] }]);
  assert.throws(() => checks.ha_price_entity('switch.power'), /Entitäts-ID/);
  assert.equal(checks.ha_price_entity(' sensor.electricity_price '), 'sensor.electricity_price');
});

// ---------- One recording, every place that turns it into euros ----------
// Print of 2 h from 05:00 local (04:00Z) on 18 December: 500 Wh in the night window (0.20), 500 Wh after it (0.40) = 0.30 EUR.
const PRINT_FROM = Date.parse('2026-12-18T04:00:00Z');

/** Database with the job of that print. @returns {DatabaseSync} */
function recording() {
  const db = database();
  db.exec(`INSERT INTO printer_jobs (id, task_key, name, state, started_at, ended_at, start_exact, energy_wh, printer_id, energy_start_wh)
    VALUES (7, 'k', 'j', 'RUNNING', '2026-12-18T04:00:00Z', NULL, 1, NULL, 2, 0)`);
  return db;
}

/** The measurement of the outlet, 500 W for two hours, a reading every 30 minutes. @param {any} t @param {DatabaseSync} db @param {any} pv */
function measure(t, db, pv) {
  let now = PRINT_FROM;
  t.mock.timers.enable({ apis: ['Date'], now });
  const outlet = { wh: 0, w: 500, ts: now };
  const history = createPowerHistory({ db, transaction: (fn) => fn(), pv, pidOfRole: () => 2,
    runtimes: new Map([[2, { lastSeen: { state: 'RUNNING', key: 'k' } }]]), ACTIVE: new Set(['RUNNING']),
    jobByKey: () => db.prepare('SELECT * FROM printer_jobs WHERE id = 7').get(), outlets: new Map([['a', outlet]]),
    powerConfig: () => ({ map: { a: 'printer' } }) });
  history.logEnergy();
  for (let i = 1; i <= 4; i += 1) {
    now += HOUR / 2;
    t.mock.timers.setTime(now);
    Object.assign(outlet, { wh: i * 250, ts: now });
    history.logEnergy();
  }
}

/** Core with print costs over this database. */
function costCore(db, settings) {
  /** Settings of this core. */
  const getSettings = () => settings;
  const core = { db, getSettings, spoolLabel, HttpError: class extends Error {}, parseNumber: Number, suggestFor: ({ filaments }) => ({ filaments }),
    getRow: (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id), pv: createPv({ getSettings, db }) };
  createPrintCosts(core);
  createCalculation(core);
  return core;
}

test('the same recording gives the same amount everywhere', (t) => {
  const db = recording();
  const core = costCore(db, NIGHT());
  measure(t, db, core.pv);
  const job = db.prepare('SELECT * FROM printer_jobs WHERE id = 7').get();
  assert.deepEqual([cents(job.price_wh), cents(job.priced_wh)], [300, 1000], 'the job keeps the price of its energy');
  // preview and booking of a print
  const preview = core.computeCost({ job_id: 7, printer_id: 2, duration_s: 7200, energy_wh: 1000, items: [] });
  assert.deepEqual([preview.power, preview.power_price, preview.power_price_basis], [0.3, 0.3, 'time']);
  // automatic booking: energyCost of lib/core/extra-modules.js
  assert.equal(cents(core.pv.cost(1000, job.grid_wh, core.pv.tariff.jobPrice(job))), 0.3);
  // electricity page
  const evaluation = createPowerEvaluation({ db, getSettings: core.getSettings, getRow: () => null, pv: core.pv, getAms: () => [],
    pidOfRole: () => 2, runtimes: new Map(), outlets: new Map(), powerConfig: () => ({ map: {} }) });
  const stats = /** @type {any} */ (evaluation.cachedPowerStats(new URL('http://app/?days=7')));
  assert.equal(cents(stats.daily.at(-1).eur), 0.3);
  assert.equal(cents(stats.monthly[0].eur), 0.3);
  assert.equal(stats.tariff.mode, 'time');
});

test('without a measurement the start and the duration of the job count; advance estimates take the base price', () => {
  const db = recording();
  db.exec("UPDATE printer_jobs SET ended_at = '2026-12-18T06:00:00Z'");
  const core = costCore(db, NIGHT());
  // 500 W for 2 h = 1 kWh, at 0.30 on average
  assert.equal(core.computeCost({ job_id: 7, printer_id: 2, duration_s: 7200 }).power, 0.3);
  const ahead = core.computeCost({ printer_id: 2, duration_s: 7200 });
  assert.deepEqual([ahead.power, ahead.power_price, ahead.power_price_basis], [0.4, 0.4, 'base']);
  assert.equal(core.ratesOverview().power_note, 'Strom rechnet diese Vorschau mit dem Grundpreis von 0,40 €/kWh.');
});

test('one price: the same recording as before this setting existed', (t) => {
  const db = recording();
  const core = costCore(db, { power_price: 0.4 });
  measure(t, db, core.pv);
  const job = db.prepare('SELECT * FROM printer_jobs WHERE id = 7').get();
  assert.deepEqual([job.price_wh, job.priced_wh], [null, null]);
  const preview = core.computeCost({ job_id: 7, printer_id: 2, duration_s: 7200, energy_wh: 1000 });
  assert.deepEqual([preview.power, 'power_price' in preview], [0.4, false]);
  assert.equal(core.ratesOverview().power_note, undefined);
});

test('PV: the grid share at the price of the time, the rest at the feed-in tariff', () => {
  const pv = createPv({ getSettings: () => NIGHT({ pv_enabled: 1, feed_in_price: 0.08 }) });
  const job = { started_at: '2026-12-18T04:00:00Z', ended_at: '2026-12-18T06:00:00Z', start_exact: 1 };
  // 400 Wh from the grid at 0.30, 600 Wh from the roof at 0.08
  assert.equal(cents(pv.cost(1000, 400, pv.tariff.jobPrice(job))), 0.168);
});

test('the automatic booking prices a finished job by its own time', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, state TEXT, percent REAL, print_id INTEGER, printer_id INTEGER, energy_wh REAL,
      grid_wh REAL, start_exact INTEGER, ended_at TEXT);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, review INTEGER, energy_wh REAL, grid_wh REAL, cost_power REAL, fail_reason TEXT);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, status TEXT);
    CREATE TABLE print_items (id INTEGER PRIMARY KEY, print_id INTEGER, spool_id INTEGER, grams REAL, deducted_g REAL);
    INSERT INTO printer_jobs VALUES (1, 'FINISH', 100, 1, 1, 1000, 1000, 0, '2026-12-18T06:00:00Z');
    INSERT INTO prints (id, review) VALUES (1, 2)`);
  const asked = [];
  /** Nothing to do in this test. */
  const nothing = () => {};
  /** Note what the booking asks. */
  const energyCost = (wh, grid, job) => { asked.push([wh, grid, job?.id]); return 0.3; };
  const booking = createPrintBooking(/** @type {any} */ ({ db, getRow: (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id),
    updatePrint: nothing, costsNewCompute: nothing, backupSplit: nothing, transaction: (fn) => fn(), DATA_DIR: 'unused', PRINTFILES_DIR: 'unused', energyCost }),
  /** @type {any} */ ({ photo: async () => null }));
  await booking.finalizeJob(1);
  assert.deepEqual(asked, [[1000, 1000, 1]]);
  assert.equal(db.prepare('SELECT cost_power FROM prints').get().cost_power, 0.3);
});

test('the electricity page says when the sensor gives no current price', () => {
  const code = fs.readFileSync(new URL('../../layerholm/public/power.js', import.meta.url), 'utf8').replace(/\r/g, '');
  const note = vm.runInNewContext(`${/^const powerTariffNote[\s\S]*?;\n/m.exec(code)[0]} powerTariffNote`);
  assert.match(note({ mode: 'ha', source: 'stale' }), /keinen aktuellen Preis/);
  assert.match(note({ mode: 'ha', source: 'base' }), /keinen aktuellen Preis/);
  assert.doesNotMatch(note({ mode: 'ha', source: 'sensor' }), /keinen aktuellen Preis/);
  assert.doesNotMatch(note({ mode: 'time', source: 'window' }), /keinen aktuellen Preis/);
});
