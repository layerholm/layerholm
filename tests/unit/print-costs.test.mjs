// j13-2, j13-14: every constant, rate and rounding of the print costs, with expected values worked out by hand (the working is in the comments).
// Real schema, real PV cost calculation. The sums over prints.cost_total outside print-costs.js: tests/cost-sums-test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import {
  GRAMS_PER_KG, WATT_PER_KW, createCalculation, createPrintCosts, durationCosts, hoursOf, nominalWeight, pricePerGram, roundCostRate,
} from '../../layerholm/lib/printing/print-costs.js';
import { createPv } from '../../layerholm/lib/power/pv.js';
import { spoolLabel } from '../../layerholm/lib/util/util.js';
import { zoneSqlRegister } from '../../layerholm/lib/core/time-zone.js';

const DAY_MS = 86400000;
/** ISO time n days ago. @param {number} n @returns {string} */
const daysAgo = (n) => new Date(Date.now() - n * DAY_MS).toISOString();

/**
 * Database with the real schema plus the tables of the modules the costs read.
 * @returns {DatabaseSync}
 */
function database() {
  const db = new DatabaseSync(':memory:');
  zoneSqlRegister(db);
  setupSchema(db);
  db.exec(`CREATE TABLE parts (id INTEGER PRIMARY KEY, name TEXT, unit TEXT, price REAL);
    CREATE TABLE model_parts (model_id INTEGER, part_id INTEGER, qty REAL);
    CREATE TABLE planned_parts (planned_id INTEGER, part_id INTEGER, qty REAL);
    CREATE TABLE maint_log (id INTEGER PRIMARY KEY, printer_id INTEGER, title TEXT, done_at TEXT, note TEXT, cost REAL);
    ALTER TABLE planned_prints ADD COLUMN model_id INTEGER;`);
  db.exec('DELETE FROM printers; DELETE FROM plates');
  return db;
}

/**
 * Core for createPrintCosts and createCalculation; `settings` can be changed between calls.
 * @param {Record<string, any>} settings
 * @returns {Record<string, any>}
 */
function setup(settings) {
  const db = database();
  /** Settings of this core. @returns {Record<string, any>} */
  const getSettings = () => settings;
  const core = {
    db, getSettings, spoolLabel, HttpError: class extends Error {},
    getRow: (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id),
    parseNumber: (v) => Number(v), suggestFor: ({ filaments }) => ({ filaments }),
    pv: createPv({ getSettings }),
  };
  createPrintCosts(core);
  createCalculation(core);
  return core;
}

// dep 1999 / 7000 h = 0.2855714… → 0.28557 €/h · power 350 W = 0.35 kW × 0.4137 = 0.144795 → 0.1448 €/h
const PRINTER = "INSERT INTO printers (id, name, price, lifetime_hours, power_w, ip, serial, code) VALUES (2, 'P1', 1999, 7000, 350, '10.0.0.9', 'SER', 'CODE')";
/** Settings of the hand calculations. @returns {Record<string, any>} */
const SETTINGS = () => ({ power_price: 0.4137, consumables_default_per_h: 0.07, consumables_min_hours: 50, failure_markup_pct: 7.5, default_margin_pct: 30 });
/** Print with a duration today (counts for the consumables rate). @param {any} db @param {number} seconds @returns {void} */
const printed = (db, seconds) => db.prepare("INSERT INTO prints (name, date, duration_s) VALUES ('x', date('now'), ?)").run(seconds);
/** Expense that counts for prints. @param {any} db @param {number} price @returns {void} */
const flagged = (db, price) => db.prepare("INSERT INTO expenses (date, category, description, price, counts_for_print) VALUES (date('now'), 'c', 'd', ?, 1)").run(price);

test('units and nominal weight: 1000 g per kg, 1000 W per kW, a spool without weight counts as 1000 g', () => {
  assert.deepEqual([GRAMS_PER_KG, WATT_PER_KW], [1000, 1000]);
  assert.equal(nominalWeight({ weight_g: null }), 1000);
  assert.equal(nominalWeight({ weight_g: 750 }), 750);
  assert.equal(pricePerGram({ price: 20 }), 0.02);
  assert.equal(pricePerGram({ price: null, weight_g: 500 }), 0);
  assert.equal(hoursOf(5400), 1.5);
  assert.equal(roundCostRate(0.123456), 0.12346);
  assert.equal(roundCostRate(0.000012345), 0.00001, 'five decimals');
});

test('cost rates: depreciation, power and measured consumables from 50 print hours on, rounded to 5 places', () => {
  const settings = SETTINGS();
  const k = setup(settings);
  k.db.exec(PRINTER);
  printed(k.db, 137 * 3600);
  flagged(k.db, 123.45);
  // 123.45 € / 137 h = 0.9010948905 → 0.90109 €/h
  const r = k.costRates(2);
  assert.deepEqual([r.depreciation_per_h, r.power_per_h, r.consumables_per_h, r.consumables_source], [0.28557, 0.1448, 901.09 / 1000, 'real']);
  assert.deepEqual([r.consumables_hours, r.consumables_sum, r.markup_pct, r.default_margin_pct], [137, 123.45, 7.5, 30]);
  assert.deepEqual(r.printer, { id: 2, name: 'P1', model: null, price: 1999, lifetime_hours: 7000, power_w: 350 }, 'no address, serial or access code');
});

test('consumables: below the minimum the flat rate, at the minimum the measured one; the default minimum is 50 h', () => {
  const settings = SETTINGS();
  delete settings.consumables_min_hours;
  const k = setup(settings);
  k.db.exec(PRINTER);
  flagged(k.db, 123.45);
  printed(k.db, 50 * 3600 - 36); // 49.99 h
  assert.deepEqual([k.costRates(2).consumables_per_h, k.costRates(2).consumables_source, k.costRates(2).consumables_hours], [0.07, 'flat', 49.99]);
  printed(k.db, 36);
  assert.deepEqual([k.costRates(2).consumables_per_h, k.costRates(2).consumables_source], [2.469, 'real']); // 123.45 / 50
});

test('cost rates: consumables hours and sum are rounded to cents, no setting means no cost, lifetime 0 means no depreciation', () => {
  const k = setup({});
  k.db.exec(PRINTER);
  printed(k.db, 495020); // 137.505555… h
  flagged(k.db, 1.005);
  const r = k.costRates(2);
  assert.deepEqual([r.consumables_hours, r.consumables_sum, r.power_per_h, r.markup_pct, r.default_margin_pct], [137.51, 1.01, 0, 0, 0]);
  k.db.exec('UPDATE printers SET lifetime_hours = 0');
  assert.equal(k.costRates(2).depreciation_per_h, 0);
});

test('which printer: the chosen one, otherwise the first active one, without a printer the default power of 150 W', () => {
  const k = setup(SETTINGS());
  assert.deepEqual([k.costRates().printer, k.costRates().power_per_h.toFixed(4), k.costRates().depreciation_per_h], [null, '0.0621', 0]);
  k.db.exec(`INSERT INTO printers (id, name, price, lifetime_hours, power_w, active) VALUES (1, 'old', 100, 100, 100, 0), (3, 'b', 300, 100, 100, 1),
    (4, 'c', 400, 100, 100, 1)`);
  assert.equal(k.costRates().printer.id, 3);
  assert.equal(k.costRates(999).printer.id, 3, 'unknown id falls back');
  assert.equal(k.costRates(4).printer.id, 4);
  assert.equal(k.costRates(1).printer.id, 1, 'an inactive printer counts when it is named');
});

/** Core for whole prints: printer P1, spools, one small part. @returns {Record<string, any>} */
function withStock(settings = SETTINGS()) {
  const k = setup(settings);
  k.db.exec(PRINTER);
  k.db.exec(`INSERT INTO spools (id, manufacturer, material, color, price, weight_g, status) VALUES (1, 'M', 'PLA', 'Rot', 29.99, 750, 'new');
    INSERT INTO parts (id, name, unit, price) VALUES (1, 'Magnet', 'Stk', 0.335), (2, 'Mutter', 'Stk', NULL)`);
  return k;
}

test('a whole print: items, machine hours, flat power, small parts and surcharge, each rounded to cents', () => {
  const k = withStock();
  const r = k.computeCost({
    printer_id: 2, duration_s: 360000, parts: [{ part_id: 1, qty: 3 }, { part_id: 99, qty: 1 }, { part_id: 1, qty: 0 }],
    items: [{ spool_id: 1, grams: 333.7, price_per_kg: 999 }, { price_per_kg: '1.234', grams: 2 }, { price_per_kg: 1004, grams: 1 },
      { price_per_kg: 1004, grams: 1 }, { price_per_kg: 1004, grams: 1 }, { price_per_kg: 5, grams: 1 }],
  });
  // spool: 29.99 × 333.7 / 750 = 13.34 (the kg price is ignored) · 1.234 is 1234 €/kg: 2.468 → 2.47 · three times 1.004 → 1.00 · 0.005 → 0.01
  assert.deepEqual(r.items.map((i) => i.cost), [13.34, 2.47, 1, 1, 1, 0.01]);
  assert.equal(r.material, 18.82);
  // 100 h × 0.28557 = 28.56 · × 0.07 = 7.00 · × 0.1448 = 14.48 · parts 3 × 0.335 = 1.005 → 1.01
  assert.deepEqual([r.depreciation, r.consumables, r.power, r.parts, r.hours], [28.56, 7, 14.48, 1.01, 100]);
  // 69.87 × 7.5 % = 5.24025 → 5.24 · total 75.11
  assert.deepEqual([r.markup, r.total], [5.24, 75.11]);
  assert.deepEqual(r.part_items.map((p) => [p.name, p.qty, p.price, p.cost]), [['Magnet', 3, 0.335, 1.01]]);
});

test('items: decimal comma, no price, negative grams refused; hours and flat power are rounded', () => {
  const k = withStock();
  const r = k.computeCost({ printer_id: 2, duration_s: 4567, items: [{ price_per_kg: 100, grams: '12,5' }, { grams: 5 },
    { price_per_kg: '', grams: 5 }] });
  assert.deepEqual(r.items.map((i) => [i.grams, i.cost]), [[12.5, 1.25], [5, 0], [5, 0]]);
  for (const item of [{ price_per_kg: 100, grams: -5 }, { price_per_kg: -1, grams: 5 }, { price_per_kg: 100, grams: 'abc' }]) {
    assert.throws(() => k.computeCost({ items: [item] }), { status: 400 }, JSON.stringify(item));
  }
  assert.equal(r.hours, 1.27); // 1.268611… h
  assert.equal(r.power, 0.18); // 1.268611… × 0.1448 = 0.1837
  assert.equal(r.depreciation, 0.36); // × 0.28557 = 0.3623
  assert.equal(k.computeCost({ duration_s: -10 }).hours, 0);
});

test('measured power: from the input or the job, grid share at the power price and the rest at the feed-in tariff', () => {
  const settings = { ...SETTINGS(), pv_enabled: 1, feed_in_price: 0.08 };
  const k = withStock(settings);
  k.db.exec("INSERT INTO printer_jobs (id, task_key, name, state, started_at, energy_wh, grid_wh) VALUES (7, 'k', 'j', 'FINISH', '2026-01-01', 1500, 500)");
  /** Power costs of an input. @param {Record<string, any>} body @returns {any[]} */
  const power = (body) => { const r = k.computeCost({ printer_id: 2, duration_s: 3600, ...body }); return [r.power, r.energy_wh, r.grid_wh]; };
  // 0.5 kWh × 0.4137 + 1.0 kWh × 0.08 = 0.28685 → 0.29 · all grid: 1.5 × 0.4137 = 0.62055 → 0.62
  assert.deepEqual(power({ job_id: 7 }), [0.29, 1500, 500]);
  assert.deepEqual(power({ energy_wh: 1500, grid_wh: 500 }), [0.29, 1500, 500]);
  assert.deepEqual(power({ energy_wh: 1500, grid_wh: '' }), [0.62, 1500, null]);
  assert.deepEqual(power({ energy_wh: 1500, grid_wh: 9999 }), [0.62, 1500, 9999], 'never more grid than used');
  assert.deepEqual(power({ energy_wh: 0 }), [0.14, null, null], '0 Wh is not a measurement: flat rate 0.1448');
  settings.pv_enabled = 0;
  assert.deepEqual(power({ job_id: 7 }), [0.62, 1500, 500], 'without PV everything at the power price');
});

test('small parts from the queue: entries of the last 60 days, open ones first, parts of the model and of the entry', () => {
  const k = withStock();
  /** Queue entry with one magnet. @param {number} id @param {string} name @param {number} age days @param {number} done @param {number} qty */
  const planned = (id, name, age, done, qty) => {
    k.db.prepare('INSERT INTO planned_prints (id, name, created_at, done) VALUES (?, ?, ?, ?)').run(id, name, daysAgo(age), done);
    k.db.prepare('INSERT INTO planned_parts (planned_id, part_id, qty) VALUES (?, 1, ?)').run(id, qty);
  };
  planned(1, 'Alt59', 59, 0, 2);
  planned(2, 'Alt61', 61, 0, 2);
  planned(3, 'Zwei', 5, 0, 4);
  planned(4, 'Zwei', 4, 1, 9);
  /** Quantities taken for a name. @param {string} name @returns {number[]} */
  const quantities = (name) => k.computeCost({ name }).part_items.map((p) => p.qty);
  assert.deepEqual(quantities('Alt59'), [2]);
  assert.deepEqual(quantities('Alt61'), []);
  assert.deepEqual(quantities(' Zwei '), [4]);
  k.db.exec('UPDATE planned_prints SET model_id = 8 WHERE id = 3; INSERT INTO model_parts (model_id, part_id, qty) VALUES (8, 2, 5)');
  assert.deepEqual(k.computeCost({ name: 'Zwei' }).part_items.map((p) => [p.name, p.qty, p.cost]), [['Mutter', 5, 0], ['Magnet', 4, 1.34]]);
});

test('changed duration: depreciation, consumables and flat power anew, measured power and material stay', () => {
  const rates = { depreciation_per_h: 0.28557, consumables_per_h: 0.90109, power_per_h: 0.1448, markup_pct: 7.5 };
  const print = { cost_material: 10.01, cost_parts: 0.37, cost_power: 9.99, energy_wh: 0 };
  // 1.5 h: 0.43 · 1.35 · 0.22 · sum 12.38 · 7.5 % = 0.9285 → 0.93
  assert.deepEqual(durationCosts(print, 5400, rates),
    { cost_depreciation: 0.43, cost_consumables: 1.35, cost_power: 0.22, cost_markup: 0.93, cost_total: 13.31 });
  // measured: power 9.99 stays · sum 22.15 · 7.5 % = 1.66125 → 1.66
  assert.deepEqual(durationCosts({ ...print, energy_wh: 10 }, 5400, rates),
    { cost_depreciation: 0.43, cost_consumables: 1.35, cost_power: 9.99, cost_markup: 1.66, cost_total: 23.81 });
  assert.equal(durationCosts({ cost_material: 1, energy_wh: null }, 0, rates).cost_total, 1.08, 'without parts: 1 + 0.075 → 0.08');
});

/** Core for the quotation: project 1 and spools. @param {string} spools SQL values @returns {Record<string, any>} */
function quoteCore(spools) {
  const k = setup({ power_price: 0.4137, consumables_default_per_h: 0.07, failure_markup_pct: 7.5 });
  k.db.exec(PRINTER);
  if (spools) k.db.exec(`INSERT INTO spools (id, manufacturer, material, price, weight_g, status) VALUES ${spools}`);
  k.db.exec("INSERT INTO projects (id, name) VALUES (1, 'P')");
  return k;
}
/** Queue entry of project 1. @param {any} db @param {Record<string, any>} row @returns {void} */
const queued = (db, row) => db.prepare('INSERT INTO planned_prints (project_id, name, qty, duration_s, filaments, created_at, done) VALUES (1, ?, ?, ?, ?, ?, ?)')
  .run(row.name || 'Teil', row.qty ?? 1, row.duration_s ?? 0, JSON.stringify(row.filaments || []), daysAgo(0), row.done ?? 0);

test('quotation without stock: 25 € per kg, quantity at least 1, hourly rate and tax from the defaults', () => {
  const k = quoteCore('');
  queued(k.db, { qty: 0, filaments: [{ type: 'PLA', used_g: 100 }] });
  queued(k.db, { qty: 5, done: 1, filaments: [{ type: 'PLA', used_g: 100 }] });
  const q = k.projectQuote(1);
  // 100 g × 0.025 = 2.50 € · × 1.075 = 2.6875 → 2.69
  assert.deepEqual([q.planned.count, q.planned.grams, q.planned.material, q.planned.cost], [1, 100, 2.5, 2.69]);
  assert.equal(q.rates.avg_per_kg, 25);
  assert.deepEqual(q.defaults, { margin_pct: 0, hourly_rate: 20, vat_pct: 0 });
  assert.throws(() => k.projectQuote(99), /Projekt nicht gefunden/);
});

test('quotation: price of the suggested spool, otherwise of the same material, otherwise of the whole stock', () => {
  const k = quoteCore("(1,'M','PLA',20,1000,'new'), (2,'M','PETG',30,1000,'new'), (3,'M','PLA',0,1000,'new'), (4,'M','PLA',99,1000,'new')");
  k.db.exec('UPDATE spools SET is_sample = 1 WHERE id = 4');
  queued(k.db, { filaments: [{ type: 'petg', used_g: 100 }] });                 // same material: 0.03 → 3.00
  queued(k.db, { filaments: [{ type: 'ABS', used_g: 100 }] });                  // average of the stock (0.02 + 0.03) / 2 → 2.50
  queued(k.db, { filaments: [{ type: 'PLA', used_g: 100, best: 2 }] });         // the suggested spool: 3.00
  queued(k.db, { filaments: [{ type: 'PLA', used_g: 100, best: 3 }] });         // suggested without a price: average of PLA → 2.00
  assert.equal(k.projectQuote(1).planned.material, 10.5);
});

test('quotation: hours, machine rate, surcharge on the unrounded sum, printed sums rounded', () => {
  const k = quoteCore("(1,'M','PLA',20,1000,'new')");
  queued(k.db, { qty: 3, duration_s: 4567, filaments: [{ type: 'PLA', used_g: 10.4 }] });
  k.db.exec(`INSERT INTO prints (name, date, project_id, cost_total, grams, duration_s, parts_ok) VALUES
    ('a', '2026-01-01', 1, 1.001, 10.4, 1800, 1), ('b', '2026-01-02', 1, 2.004, 20.4, 5000, 2)`);
  const q = k.projectQuote(1);
  // 3 × 4567 s = 13701 s = 3.80583 h · 3 × 10.4 g = 31.2 g × 0.02 = 0.624
  // machine 0.28557 + 0.1448 + 0.07 = 0.50037 · (0.624 + 3.80583 × 0.50037) × 1.075 = 2.71805… → 2.72
  assert.deepEqual([q.planned.count, q.planned.grams, q.planned.hours, q.planned.material, q.planned.cost], [3, 31, 3.81, 0.62, 2.72]);
  assert.deepEqual(q.printed, { count: 2, cost: 3.01, grams: 31, hours: 1.89, parts_ok: 3 }); // 3.005 → 3.01 · 6800 s = 1.888… h
  assert.equal(q.rates.per_h, 0.50037);
});

test('quotation: the surcharge applies to the unrounded estimate', () => {
  const k = quoteCore("(1,'M','PLA',20,1000,'new')");
  queued(k.db, { filaments: [{ type: 'PLA', used_g: 126.745 }] });
  // 126.745 g × 0.02 = 2.5349 € · × 1.075 = 2.72502 → 2.73 (rounding the 2.53 first would give 2.72)
  assert.equal(k.projectQuote(1).planned.cost, 2.73);
});

/** Core with two printers, one of them with everything that counts, for the costs per printer. @returns {Record<string, any>} */
function costsCore() {
  const k = setup({});
  k.db.exec(`INSERT INTO printers (id, name, price, purchase_date) VALUES (1, 'A', 500, '2025-03-02'), (2, 'B', 700, '2024-01-01');
    INSERT INTO ams_units (id, name, printer_id) VALUES (1, 'AMS', 1);
    CREATE TABLE IF NOT EXISTS x (y); INSERT INTO purchase_receipt_docs (id, purchase_date) VALUES (1, '2025-03-05'), (2, '2025-07-01');
    INSERT INTO purchase_receipt_devices (receipt_id, kind, ref_id, amount) VALUES (1, 'ams', 1, 100.004), (2, 'printer', 1, 999);
    INSERT INTO expenses (date, category, description, price, printer_id) VALUES ('2025-03-03', 'c', 'e', 10.004, 1), ('2025-07-01', 'c', 'l', 50, 1),
      ('2025-03-04', 'c', 'free', 1.005, NULL), ('2025-07-04', 'c', 'free later', 2, NULL);
    INSERT INTO plates (name, type, price, purchase_date, printer_id) VALUES ('Pl', 't', 20.004, '2025-03-10', 1);
    INSERT INTO hotends (name, price, purchase_date, printer_id) VALUES ('H', 30.004, '2025-03-11', 1);
    INSERT INTO maint_log (printer_id, title, done_at, cost) VALUES (1, 'M', '2025-03-12', 40.004);
    INSERT INTO prints (printer_id, name, date, duration_s, grams, cost_total, cost_material, cost_power, energy_wh) VALUES
      (1, 'a', '2025-03-20', 5000, 10.6, 3.004, 1.004, 0.104, 1234), (1, 'b', '2025-03-21', 2000, 10.6, 3.004, 1.004, 0.104, 1234),
      (1, 'c', '2025-08-01', 3600, 100, 100, 50, 5, 1000)`);
  return k;
}

test('costs per printer: purchase, AMS, assigned items, material and power; sums rounded once', () => {
  const k = costsCore();
  const a = k.printerCosts().printers[0];
  // items 10.004 + 50 + 20.004 + 30.004 + 40.004 = 150.016 → 150.02 · material 52.008 → 52.01 · power 5.208 → 5.21
  // total 500 + 100.00 + 150.02 + 52.008 + 5.208 = 807.236 → 807.24 (from the unrounded print sums)
  assert.deepEqual([a.price, a.ams_price, a.extras, a.material, a.power, a.total], [500, 100, 150.02, 52.01, 5.21, 807.24]);
  assert.deepEqual([a.prints, a.hours, a.print_cost, a.grams, a.kwh], [3, 2.94, 106.01, 121, 3.47]);
  assert.equal(k.printerCosts().unassigned_expenses, 3.01); // 3.005
});

test('costs per printer in a period: only what accrued in it', () => {
  const k = costsCore();
  const period = { from: '2025-03-01', until: '2025-04-01' };
  const [a, b] = k.printerCosts(period).printers;
  // items 10.004 + 20.004 + 30.004 + 40.004 = 100.016 → 100.02 · 500 + 100.00 + 100.02 + 2.008 + 0.208 → 702.24
  assert.deepEqual([a.price, a.ams_price, a.extras, a.material, a.power, a.total], [500, 100, 100.02, 2.01, 0.21, 702.24]);
  assert.deepEqual([a.prints, a.print_cost, a.items.length], [2, 6.01, 4]);
  assert.deepEqual([b.price, b.total], [0, 0], 'bought before the period');
  assert.equal(k.printerCosts(period).unassigned_expenses, 1.01);
});

test('all costs: one row per purchase with the rounded sum, shipping only if it was not distributed', () => {
  const k = setup({});
  k.db.exec(`INSERT INTO purchases (id, date, shop, shipping, shipping_distributed) VALUES (1, '2025-03-01', 'S', 4.95, 0), (2, '2025-03-02', 'T', 4.95, 1),
      (3, '2025-03-03', 'U', 0, 0);
    INSERT INTO spools (purchase_id, manufacturer, material, price) VALUES (1, 'M', 'PLA', 10.1), (1, 'M', 'PLA', 20.2)`);
  const rows = k.allCosts();
  assert.equal(rows.find((r) => r.kind === 'spools').amount, 30.3);
  assert.deepEqual(rows.filter((r) => r.kind === 'shipping').map((r) => [r.purchase_id, r.amount]), [[1, 4.95]]);
});

test('p17b: ohne printer_id rechnet die Vorschau mit dem Drucker des Auftrags, wie das Speichern', () => {
  const core = setup(SETTINGS());
  core.db.exec("INSERT INTO printers (id, name, price, lifetime_hours, power_w) VALUES (1, 'Alt', 0, 3000, 100); " + PRINTER);
  core.db.exec("INSERT INTO printer_jobs (id, task_key, name, state, started_at, printer_id) VALUES (9, 'k', 'J', 'FINISH', '2026-01-01T00:00:00Z', 2)");
  const cost = core.computeCost({ job_id: 9, duration_s: 3600, items: [] });
  assert.equal(cost.rates.printer.id, 2);
  assert.equal(cost.depreciation, 0.29);
});

test('p17b: die Schätzung im Angebot nennt den Drucker, sobald die Drucker verschieden viel kosten', () => {
  const core = setup(SETTINGS());
  core.db.exec("INSERT INTO printers (id, name, price, lifetime_hours, power_w) VALUES (1, 'Alt', 0, 3000, 100); INSERT INTO projects (id, name) VALUES (1, 'P')");
  assert.equal(core.projectQuote(1).rates.printer, undefined, 'one printer');
  core.db.exec("INSERT INTO printers (id, name, price, lifetime_hours, power_w) VALUES (3, 'Twin', 0, 3000, 100)");
  assert.equal(core.projectQuote(1).rates.printer, undefined, 'two printers with the same costs');
  core.db.exec(PRINTER);
  assert.equal(core.projectQuote(1).rates.printer, 'Alt');
});
