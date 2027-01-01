// Print costs, estimates and money rules

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import { sellingPrice, grossFromNet, netFromGrossRaw, roundCent, moneyRulesScript } from '../../layerholm/lib/billing/money-rules.js';
import { netOutGross } from '../../layerholm/lib/billing/invoice-basics.js';
import { sellingPrice as utilSelling, round2 } from '../../layerholm/lib/util/util.js';
import {
  nominalWeight, pricePerGram, hoursOf, roundCostRate, costsSum, hoursCosts, withSurcharge, GRAMS_PER_KG, WATT_PER_KW, createCalculation,
} from '../../layerholm/lib/printing/print-costs.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createReceiptBlocks } from '../../layerholm/lib/billing/invoice-blocks.js';

// ---------- money rules ----------
// Money rules (review run 8, J8-05; review run 7, J7-6): selling price and gross/net exist only once (lib/billing/money-rules.js);
// the browser gets the same source text (/gen/rules.js). Invoices compute net via netOutGross.

test('Selling price: cost plus margin; util.js exports the same function', () => {
  assert.equal(sellingPrice(10, 30), 13);
  assert.equal(sellingPrice(10, 0), 10);
  assert.equal(utilSelling, sellingPrice);
});

test('Gross and net: 19 % and 7 %, unchanged without a rate, rounded to the cent', () => {
  assert.equal(grossFromNet(100, 19), 119);
  assert.equal(netOutGross(119, 19), 100);
  assert.equal(netOutGross(107, 7), 100);
  assert.equal(netOutGross(25, 19), 21.01);
  assert.equal(netOutGross(25, 0), 25);
  assert.equal(netFromGrossRaw(50, null), 50);
});

test('Browser script contains exactly these functions and computes the same results', () => {
  const context = {};
  vm.runInNewContext(`${moneyRulesScript()}\nthis.e = [sellingPrice(12.5, 40), grossFromNet(80, 19), netFromGrossRaw(95.2, 19)];`, context);
  assert.deepEqual([...context.e], [sellingPrice(12.5, 40), grossFromNet(80, 19), netFromGrossRaw(95.2, 19)]);
});

/**
 * All .js files of an app folder with their content.
 * @param {string} d lib or public
 * @returns {[string, string][]} [name, source text]
 */
const read = (d) => fs.readdirSync(new URL(`../../layerholm/${d}/`, import.meta.url)).filter((n) => n.endsWith('.js'))
  .map((n) => [`${d}/${n}`, fs.readFileSync(new URL(`../../layerholm/${d}/${n}`, import.meta.url), 'utf8')]);

// source guard: forbidden pattern: the gross/net factor (1 + rate / 100) is written nowhere but in money-rules.js
test('no separate copy of the formulas left in server or browser', () => {
  const formula = /\(1 \+ [\w.]+ ?\/ ?100\)/;
  const hit = [...read('lib'), ...read('public')].filter(([n, src]) => n !== 'lib/billing/money-rules.js' && formula.test(src)).map(([n]) => n);
  assert.deepEqual(hit, []);
});

test('Color rules: one formula (perceived), util/filament-db export the same functions, browser script computes the same results', async () => {
  const color = await import('../../layerholm/lib/inventory/color-rules.js');
  const util = await import('../../layerholm/lib/util/util.js');
  const fdb = await import('../../layerholm/lib/inventory/filament-db.js');
  assert.equal(util.hexRgb, color.colorRgb);
  assert.ok(Object.values(fdb).includes(color.colorDistancePerceived), 'filament-db re-exports the one formula');
  assert.equal('colorDist' in util, false, 'no second (RGB) formula left');
  assert.equal(color.colorDistanceHex('#000000', '#000100'), 2);
  assert.equal(color.colorDistanceHex('#000000', 'broken'), null);
  assert.deepEqual(color.colorRgb('#ff8000cc'), [255, 128, 0]);
  const context = {};
  const invoke = "[colorDistanceHex('#102030', '#405060'), COLOR_PRINT_FITS_DISTANCE, COLOR_SAME_SPOOL_GAP]";
  vm.runInNewContext(`${color.colorRulesScript()}\nthis.e = ${invoke};`, context);
  assert.deepEqual([...context.e], [color.colorDistanceHex('#102030', '#405060'), color.COLOR_PRINT_FITS_DISTANCE, color.COLOR_SAME_SPOOL_GAP]);
});

test('Decision 01.12.: matching at the printer by perceived color – gray as before, black and dark green no longer the "same color"', async () => {
  const { colorDistanceHex: colorGapHex, COLOR_PRINT_FITS_DISTANCE: fits, COLOR_SAME_SPOOL_GAP: same } = await import('../../layerholm/lib/inventory/color-rules.js');
  /** Does the spool color count as the "same color" for printing? @type {(a: string, b: string) => boolean} */
  const fitsToPrint = (a, b) => colorGapHex(a, b) < fits;
  // Gray shades as with the old RGB limit 70: #000000 ↔ #282828 (RGB 69) fit, #000000 ↔ #2a2a2a (RGB 73) did not
  assert.equal(fitsToPrint('#000000', '#282828'), true);
  assert.equal(fitsToPrint('#000000', '#2a2a2a'), false);
  // formerly the "same color" (RGB 60), now no longer: black ↔ dark green
  assert.equal(fitsToPrint('#000000', '#003c00'), false);
  // similar reds from different manufacturers still fit
  assert.equal(fitsToPrint('#ff0000', '#e4002b'), true);
  // same spool (replacement spool): gray as with the old RGB limit 40 (#000000 ↔ #161616 RGB 38 yes, #000000 ↔ #181818 RGB 42 no)
  assert.equal(colorGapHex('#000000', '#161616') < same, true);
  assert.equal(colorGapHex('#000000', '#181818') < same, false);
});

test('Profile base name: one function for server and browser, also fast with long runs of spaces', async () => {
  const { profileBaseName: profileBaseName, profileNameScript: profileNameScript } = await import('../../layerholm/lib/profiles/profile-name.js');
  assert.equal(profileBaseName('Mein PLA @BBL H2C'), 'Mein PLA');
  assert.equal(profileBaseName('ohne Zusatz'), 'ohne Zusatz');
  assert.equal(profileBaseName(null), '');
  const start = Date.now();
  profileBaseName(`${' '.repeat(200000)}x`);
  assert.ok(Date.now() - start < 200);
  const context = {};
  vm.runInNewContext(`${profileNameScript()}\nthis.e = profileBaseName('A @B');`, context);
  assert.equal(context.e, 'A');
  const profile = fs.readFileSync(new URL('../../layerholm/public/profile.js', import.meta.url), 'utf8');
  // source guard: forbidden pattern: public/profile.js must not cut the profile name itself (the shared profileBaseName above is run)
  assert.ok(!/indexOf\('@'\)/.test(profile), 'no separate copy left in public/profile.js');
});

test('Drying times: one table for server and browser, browser script returns the same for every material', async () => {
  const { MATERIAL_WEEKS, matWeeks, dryingRulesScript: dryingRulesScript } = await import('../../layerholm/lib/inventory/drying-rules.js');
  const { profileNameScript: profileNameScript } = await import('../../layerholm/lib/profiles/profile-name.js');
  const { colorRulesScript: colorRulesScript } = await import('../../layerholm/lib/inventory/color-rules.js');
  // all entries, spellings as in stock (uppercase, with suffix), word boundaries ("PLA" is not "pa", "PETG" not "pet") and unknown values
  const samples = [...MATERIAL_WEEKS.map(([m]) => m), 'PLA', 'PLA-CF', 'PETG HF', 'PET-CF', 'PA6-CF', 'PA-CF', 'Nylon', 'TPU 95A', 'ABS-GF', 'ASA', 'PC/ABS', 'PCTG',
    'PPA-CF', 'PVA', 'BVOH', 'HIPS', '', null, undefined, 'Holz'];
  const expected = samples.map((m) => matWeeks(m, 4));
  assert.equal(matWeeks('PETG HF', 9), 4);
  assert.equal(matWeeks('PLA', 9), 9, 'without an entry: default value');
  assert.equal(matWeeks('PA6-CF', 9), 1, 'Digits separate words: "PA6" → "pa" (as before)');
  assert.equal(matWeeks('PAHT-CF', 9), 1, 'PAHT is nylon (review run 9, F9-05)');
  assert.equal(matWeeks('PEBA 90A', 9), 1, 'PEBA is flexible like TPU (F9-05)');
  assert.equal(matWeeks('PCTG', 9), 9, 'whole words: "pctg" is not "pc"');
  // like /gen/rules.js (lib/http/static.js): all parts one after another in one script – also no name collision
  const context = { samples };
  vm.runInNewContext(`'use strict';\n${moneyRulesScript()}${colorRulesScript()}${profileNameScript()}${dryingRulesScript()}\n`
    + 'this.e = samples.map((m) => matWeeks(m, 4)); this.t = MATERIAL_WEEKS;', context);
  assert.deepEqual([...context.e], expected);
  assert.deepEqual(JSON.parse(JSON.stringify(context.t)), MATERIAL_WEEKS);
});

test('The stock page keeps no drying table of its own', () => {
  const stock = fs.readFileSync(new URL('../../layerholm/public/stock.js', import.meta.url), 'utf8');
  // source guard: forbidden pattern: the stock page must not keep a drying table of its own
  assert.ok(!/\['tpu', ?1\]/.test(stock) && !/lagerMatWeeks|LAGER_MAT_WEEKS/.test(stock), 'no separate copy left in public/stock.js');
  // source guard: wiring contract: the stock page takes the weeks from the shared rules script, whose values are computed above
  assert.ok(/\bmatWeeks\(/.test(stock), 'stock.js uses matWeeks from /gen/rules.js');
});

test('Rounding to the cent (j12-4): the server round2 is roundCent, the browser gets the same function in /gen/rules.js', () => {
  assert.equal(round2, roundCent);
  const context = /** @type {any} */ ({ Math, Number });
  vm.runInNewContext(`'use strict';\n${moneyRulesScript()}\nthis.rc = roundCent;`, context);
  for (const n of [2.985, -2.985, 1.005, 0.1 + 0.2, 1234567.895, '2.985', 0, -0.001, 'abc']) {
    assert.ok(Object.is(context.rc(n), roundCent(n)), `Browser and server round ${n} the same`);
  }
  assert.equal(roundCent(2.985), 2.99);
  assert.equal(roundCent(-2.985), -2.99);
  assert.ok(Object.is(roundCent(-0.001), 0), 'no −0');
  assert.ok(Number.isNaN(roundCent('abc')));
  const basics = fs.readFileSync(new URL('../../layerholm/public/basics.js', import.meta.url), 'utf8');
  // source guard: forbidden pattern: public/basics.js must not define a rounding of its own (roundCent is run above)
  assert.ok(!/function roundCent\(/.test(basics), 'no separate copy left in public/basics.js');
});

// ---------- print costs ----------
// Unit tests: pure calculation functions for print costs (lib/printing/print-costs.js).
// Expected values were recalculated by hand (calculation in the comment each time).

test('Konstanten', () => {
  assert.equal(GRAMS_PER_KG, 1000);
  assert.equal(WATT_PER_KW, 1000);
});

test('Nenngewicht: Angabe oder 1000 g', () => {
  assert.equal(nominalWeight({ weight_g: 750 }), 750);
  assert.equal(nominalWeight({}), 1000);              // DEFAULT_SPOOL_G from lib/util/util.js
  assert.equal(nominalWeight({ weight_g: 0 }), 1000); // 0 = not specified
});

test('Preis je Gramm', () => {
  assert.equal(pricePerGram({ price: 20, weight_g: 1000 }), 0.02);  // 20 € / 1000 g
  assert.equal(pricePerGram({ price: 25 }), 0.025);                 // 25 € / 1000 g (default)
  assert.equal(pricePerGram({ price: 18, weight_g: 750 }), 0.024);  // 18 / 750 = 0.024
  assert.equal(pricePerGram({ weight_g: 500 }), 0);                 // without price
});

test('Stunden aus Sekunden', () => {
  assert.equal(hoursOf(5400), 1.5);   // 5400 s / 3600
  assert.equal(hoursOf(0), 0);
});

test('Kostensatz auf 1/1000 Cent runden', () => {
  assert.equal(roundCostRate(0.4), 0.4);            // 600 € / 1500 h
  assert.equal(roundCostRate(0.001234), 0.00123);   // 0.001234 × 1000 = 1.234 -> 1.23 -> / 1000
  assert.equal(roundCostRate(0.0365), 0.0365);      // 0.365 kW × 0.10 €/kWh: stays visible
  assert.equal(roundCostRate(0.0012345), 0.00123);  // 1.2345 -> 1.23
});

test('Summe bleibt ungerundet (Reihenfolge wie übergeben)', () => {
  assert.equal(costsSum([0.1, 0.2]), 0.1 + 0.2);   // 0.30000000000000004, rounding only happens in withSurcharge
  assert.equal(costsSum([]), 0);
});

test('Kosten je Druckdauer', () => {
  // 2.5 h × 0.40 = 1.00 · 2.5 h × 0.12345 = 0.308625 -> 0.31 · 2.5 h × 0.0365 = 0.09125 -> 0.09
  assert.deepEqual(hoursCosts(2.5, { depreciation_per_h: 0.4, consumables_per_h: 0.12345, power_per_h: 0.0365 }),
    { depreciation: 1, consumables: 0.31, powerFlat: 0.09 });
});

test('Fehldruck-Aufschlag und Gesamtsumme', () => {
  assert.deepEqual(withSurcharge(10, 10), { markup: 1, total: 11 });          // 10 € + 10 %
  assert.deepEqual(withSurcharge(10, 0), { markup: 0, total: 10 });
  // 3.333 x 15 % = 0.49995 -> 0.50 (commercial rounding; without toPrecision in round2 it would give 0.49) · 3.333 + 0.50 = 3.833 -> 3.83
  assert.deepEqual(withSurcharge(3.333, 15), { markup: 0.5, total: 3.83 });
});

test('Beispiel eines ganzen Drucks', () => {
  // 120 g of a spool 20 €/1000 g = 2.40 € · 2.5 h: depreciation 1.00 + usage 0.31 + power 0.09 (see above)
  // subtotal 3.80 · 10 % markup = 0.38 · total 4.18 €
  const material = 120 * pricePerGram({ price: 20, weight_g: 1000 });
  const h = hoursCosts(hoursOf(9000), { depreciation_per_h: 0.4, consumables_per_h: 0.12345, power_per_h: 0.0365 });
  const r = withSurcharge(costsSum([material, h.depreciation, h.consumables, h.powerFlat]), 10);
  assert.deepEqual(r, { markup: 0.38, total: 4.18 });
});

// ---------- calculation ----------
// Unit tests: calculation (review run 8, J8-07) – server: estimate from planned prints including markup (lib/printing/print-costs.js
// createCalculation/projectQuote), gross/net of an invoice (lib/billing/invoice-blocks.js split, lib/billing/invoice-basics.js
// netOutGross); browser: quote with labor, extras, margin, VAT, rounding step and unit price (public/projects.js
// projectQuoteCalculate, via vm with /gen/rules.js from lib/billing/money-rules.js as in the browser). Expected values recalculated by hand.
// Usage: node --test tests/unit/

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');

/**
 * Core for createCalculation with an in-memory database: cost rates 0.50 + 0.10 + 0.20 €/h, failed-print markup 10 %.
 * @param {{ bestValue?: number|null, settings?: Record<string, any> }} [o] best = suggested spool per filament
 * @returns {Record<string, any>}
 */
function calculationCore(o = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, margin_pct REAL, customer_id INTEGER);
    CREATE TABLE customers (id INTEGER PRIMARY KEY, vat_pct REAL);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, project_id INTEGER, cost_total REAL, grams REAL, duration_s INTEGER, parts_ok INTEGER);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, material TEXT, price REAL, weight_g REAL, is_sample INTEGER DEFAULT 0);
    CREATE TABLE planned_prints (id INTEGER PRIMARY KEY, project_id INTEGER, name TEXT, qty INTEGER, duration_s INTEGER, filaments TEXT, done INTEGER DEFAULT 0);
    INSERT INTO spools (id, material, price, weight_g) VALUES (1, 'PLA', 20, 1000), (2, 'PLA Basic', 30, 1000), (3, 'PETG', 18, 750);`);
  const core = { db, HttpError: class extends Error {}, spoolLabel: () => '', getSettings: () => o.settings || {},
    getRow: (t, id) => db.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(id),
    ratesOverview: () => ({ depreciation_per_h: 0.5, consumables_per_h: 0.1, power_per_h: 0.2, markup_pct: 10, per_printer: [] }),
    suggestFor: ({ filaments }) => ({ filaments: filaments.map((f) => ({ ...f, best: o.bestValue ?? null })) }) };
  createCalculation(core);
  return core;
}

test('Estimate from planned prints: grams × quantity × price per gram, machine hours, 10 % markup', () => {
  const k = calculationCore();
  k.db.exec(`INSERT INTO projects (id, name) VALUES (1, 'Halter');
    INSERT INTO planned_prints (project_id, name, qty, duration_s, filaments) VALUES (1, 'Teil', 2, 3600, '[{"type":"PLA","used_g":50}]')`);
  const q = k.projectQuote(1);
  // 2 × 50 g = 100 g at (0.02 + 0.03) / 2 = 0.025 €/g (both PLA spools) = 2.50 €; 2 h × 0.80 €/h = 1.60 €; (2.50 + 1.60) × 1.1 = 4.51 €
  assert.deepEqual({ ...q.planned, lines: undefined }, { count: 2, grams: 100, hours: 2, material: 2.5, cost: 4.51, lines: undefined });
  assert.deepEqual(q.rates, { per_h: 0.8, markup_pct: 10, avg_per_kg: 24.67 }, 'Stock average (20 + 30 + 24) / 3 = 24.67 €/kg');
  assert.deepEqual(q.defaults, { margin_pct: 0, hourly_rate: 20, vat_pct: 0 }, 'without settings: margin 0, hourly rate and VAT from DEFAULT_SETTINGS');
});

test('Estimate with a suggested spool: its price per gram; recorded prints are summed', () => {
  const k = calculationCore({ bestValue: 3, settings: { quote_vat_pct: 19, default_margin_pct: 25 } });
  k.db.exec(`INSERT INTO customers (id, vat_pct) VALUES (5, 7); INSERT INTO projects (id, name, margin_pct, customer_id) VALUES (1, 'A', NULL, 5), (2, 'B', 40, NULL);
    INSERT INTO planned_prints (project_id, name, qty, duration_s, filaments) VALUES (1, 'Teil', 1, 1800, '[{"type":"PLA","used_g":75}]');
    INSERT INTO prints (project_id, cost_total, grams, duration_s, parts_ok) VALUES (1, 1.234, 10.4, 1800, 1), (1, 2.001, 20.4, 5400, 2)`);
  const q = k.projectQuote(1);
  // 75 g × 18 € / 750 g = 1.80 €; 0.5 h × 0.80 = 0.40 €; 2.20 × 1.1 = 2.42 €
  assert.equal(q.planned.cost, 2.42);
  assert.deepEqual(q.printed, { count: 2, cost: 3.24, grams: 31, hours: 2, parts_ok: 3 }, '1.234 + 2.001 = 3.235 → 3.24 (commercial rounding)');
  assert.deepEqual(q.defaults, { margin_pct: 25, hourly_rate: 20, vat_pct: 7 }, 'margin from the settings, VAT of the customer');
  assert.equal(k.projectQuote(2).defaults.margin_pct, 40, 'own margin of the project');
});

test('Invoice: tax extracted from the gross amount, net + tax = gross to the cent', () => {
  const { split } = createReceiptBlocks({ db: null, HttpError: Error, getSettings: () => ({}), today: () => '2026-12-01' });
  assert.deepEqual(split(119, 19), { net: 100, tax: 19, total: 119 });
  assert.deepEqual(split(10, 19), { net: 8.4, tax: 1.6, total: 10 }, '10 / 1.19 = 8.403 → 8.40');
  assert.deepEqual(split(25, 7), { net: 23.36, tax: 1.64, total: 25 }, '25 / 1.07 = 23.364');
  assert.deepEqual(split(12.345, 0), { net: 12.35, tax: 0, total: 12.35 }, 'tax-free: only rounded to the cent');
  for (const gross of [0.01, 0.99, 4.66, 99.99, 1234.56]) {
    const s = split(gross, 19);
    assert.equal(round2(s.net + s.tax), gross, `${gross} €`);
    assert.ok(Math.abs(round2(s.net * 1.19) - gross) < 0.0101, `${gross} €: net × 1.19 off by at most 1 cent (BR-CO-17)`);
  }
  assert.equal(netOutGross(1, 19), 0.84, '1 / 1.19 = 0.8403');
  assert.equal(netOutGross(2.985 * 1.19, 19), 2.99, 'rounded up commercially');
});

// ---- Browser: quote (public/projects.js) with the rules from /gen/rules.js and readNumberText from basics.js (roundCent comes with the rules) ----
const basics = fs.readFileSync(path.join(PUBLIC, 'basics.js'), 'utf8');
/** Extract one function from basics.js (the file as a whole needs the browser). @param {string} name */
const functionOut = (name) => basics.slice(basics.indexOf(`function ${name}(`), basics.indexOf('\n}\n', basics.indexOf(`function ${name}(`)) + 2);
let slim = false;
const ctx = vm.createContext({ Math, Number, String, Object, Array, JSON, featSlim: () => slim, featSmallBusiness: () => false, state: { settings: {} } });
vm.runInContext(`${moneyRulesScript()}\n${functionOut('readNumberText')}`, ctx, { filename: 'gen/rules.js' });
vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'sales-channels.js'), 'utf8'), ctx, { filename: 'sales-channels.js' }); // chnlCalc: no channel chosen = unchanged price
vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'projects.js'), 'utf8'), ctx, { filename: 'projects.js' });
const projectQuoteCalculate = vm.runInContext('projectQuoteCalculate', ctx);
const BASE = { printed: { count: 0, cost: 0 }, planned: { cost: 10 }, defaults: { margin_pct: 30, vat_pct: 19, hourly_rate: 20 } };
/** Quote from form fields. @type {(fields: Record<string, string>, q?: any) => any} */
const offer = (fields, q = BASE) => JSON.parse(JSON.stringify(projectQuoteCalculate(q,
  { elements: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { value: v }])) })));

test('Quote: own costs + margin, then VAT; empty fields take the defaults', () => {
  const c = offer({ quote_labor_h: '0,5', quote_extra: '2' });
  // 10 + 0.5 h × 20 € + 2 = 22; + 30 % = 28.60; + 19 % = 34.034, shown and counted as 34.03 → unit price 34.03
  assert.equal(c.self, 22);
  assert.ok(Math.abs(c.net - 28.6) < 1e-9 && c.gross === 34.03, `${c.net} / ${c.gross}`);
  assert.equal(c.piece, 34.03);
  assert.equal(c.margin, 30);
  assert.equal(offer({ margin_pct: 'abc' }).margin, 30, 'not a number → default instead of 0');
  assert.equal(offer({ margin_pct: '0', quote_vat: '0' }).piece, 10, 'without margin and VAT = own costs');
});

test('Quote: unit price per piece to the cent, total = piece × quantity; rounded up with a rounding step', () => {
  const three = offer({ quote_qty: '3', margin_pct: '0', quote_vat: '0' }, { ...BASE, planned: { cost: 13.99 } });
  assert.equal(three.piece, 4.66, '13.99 / 3 = 4.6633');
  assert.ok(Math.abs(three.total - 13.98) < 1e-9, 'Total matches "3 pieces at 4.66 €"');
  const level = offer({ quote_qty: '2', quote_round: '0.5' });
  // 10 × 1.3 × 1.19 = 15.47; per piece 7.735 → rounded up to 0.50 gives 8.00
  assert.equal(level.piece, 8);
  assert.equal(level.total, 16);
  const smooth = offer({ quote_qty: '3', quote_round: '0.05', quote_vat: '0' }, { ...BASE, planned: { cost: 28.5 } });
  // 28.50 × 1.3 / 3 = 12.35 exactly on the step; as floating point 247.00000000000003 steps – must not jump to 12.40
  assert.ok(Math.abs(smooth.piece - 12.35) < 1e-9, `round amount stays on the step (${smooth.piece})`);
  // 10 × 1.19 / 3 = 3.9667 → commercially 3.97 (not truncated)
  assert.equal(offer({ quote_qty: '3', margin_pct: '0' }).piece, 3.97);
});

test('Quote: basis printed instead of planned as soon as prints exist; "only for me" mode without margin and VAT', () => {
  const q = { ...BASE, printed: { count: 2, cost: 6 } };
  assert.equal(offer({ margin_pct: '0', quote_vat: '0' }, q).base, 6);
  assert.equal(offer({ quote_basis: 'planned', margin_pct: '0', quote_vat: '0' }, q).base, 10);
  slim = true;
  try {
    const c = offer({ margin_pct: '50', quote_vat: '19' });
    assert.equal(c.margin, 0);
    assert.equal(c.piece, 10);
  } finally { slim = false; }
  assert.equal(round2(grossFromNet(28.6, 19)), 34.03, 'server and browser: same formula');
});
