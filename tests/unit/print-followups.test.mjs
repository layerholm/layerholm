// What follows an unseen end and what the evaluation pages show: the note goes with the rating, the form asks for the result, percentages
// stand next to the amount they belong to, wrong material is not reported as scarce too, axes never read the same twice.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import vm from 'node:vm';
import { createStartCheck } from '../../layerholm/lib/printing/print-start-check.js';
import { UNSEEN_NOTE } from '../../layerholm/lib/printing/job-resume.js';
import { client, startServer } from '../helpers.mjs';
import { loadScripts, pluralSource, source } from './browser-source.mjs';

/** Page globals the scripts under test expect. @returns {Record<string, any>} */
const page = () => ({ fmtPct: (n) => `${n} %`, esc: String,
   fmtNum: (n, d = 1) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: d }), fmtEur: (n) => `${n} €`, fmtKg: (n) => `${n} kg` });
/** A page script with plural() of basics.js. @param {string} file @param {Record<string, any>} [more] @returns {any} */
function script(file, more = {}) {
  const ctx = vm.createContext({ URLSearchParams, ...page(), ...more });
  vm.runInContext(pluralSource(), ctx);
  vm.runInContext(source(file), ctx, { filename: file });
  return ctx;
}
/** Value of a top-level name. @param {any} ctx @param {string} name @returns {any} */
const g = (ctx, name) => vm.runInContext(name, ctx);

test('the rating removes the request to check an unseen print, an own note stays', async (t) => {
  const s = await startServer(), call = client(s.H);
  t.after(() => s.stop());
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  /** An unrated print with this note. @param {string} note @returns {number} */
  const open = (note) => {
    const id = Number(db.prepare("INSERT INTO prints (name, date, duration_s, success, review, grams, notes) VALUES ('Part', '2026-12-20', 60, 1, 1, 10, ?)").run(note)
      .lastInsertRowid);
    db.prepare("INSERT INTO printer_jobs (printer_id, task_key, name, started_at, state, print_id) VALUES (1, ?, 'Part', '2026-12-20', 'UNKNOWN', ?)").run(`k${id}`, id);
    return id;
  };
  const plain = open(UNSEEN_NOTE), own = open('Mit Brim drucken');
  db.close();
  for (const id of [plain, own]) assert.equal((await call('PUT', `prints/${id}`, { result: 'failed' })).status, 200);
  const notes = (await call('GET', 'prints?limit=10')).body.map((p) => [p.id, p.notes, p.review]);
  assert.deepEqual(notes.sort((a, b) => a[0] - b[0]), [[plain, null, 0], [own, 'Mit Brim drucken', 0]]);
});

test('unseen end: the form preselects no result and does not save without one', () => {
  const toasts = [];
  const form = script('print-form.js', { printerPlatesForPrinter: () => [], localIsoDate: () => '2026-12-20', today: () => '2026-12-26', toast: (m) => toasts.push(m),
    confirm: () => true, PRINTS_RESULTS: [['good', 'Gut', 'Gut'], ['failed', 'Fehldruck', 'Fehldruck']], pfWishFieldHtml: () => '', prodaBoxHtml: () => '', pfOpenWishes: [],
    printGramsMarkHtml: () => '' });
  form.pfPlateOptionsHtml = () => ''; form.pfHotendFieldHtml = () => '';
  const options = { plates: [], hotends: [], chosen: null };
  /** Start values for a job in this state. @param {string} state */
  const initial = (state) => form.pfInitialValues(null, { state, name: 'Part', started_at: '2026-12-20T08:00:00Z', percent: null }, null, options);
  assert.deepEqual(['UNKNOWN', 'FINISH', 'FAILED'].map((state) => initial(state).result), ['', 'good', 'failed']);
  assert.equal(form.pfReadyToSave({ ...initial('UNKNOWN'), items: [] }), false);
  assert.match(toasts.join(), /Wähle zuerst das Ergebnis/);
  const html = form.pfSaveFieldsHtml({ p: null, pf: initial('UNKNOWN'), plates: [], projects: [], hotends: [] });
  assert.doesNotMatch(html, /class="on"/);
  assert.match(html, /Ende nicht gesehen/);
  assert.match(html, /id="pf-reason-wrap" hidden/);
});

test('more grams than the spool holds: the form asks before saving, not for the estimate and not after a reported print', () => {
  const asked = /** @type {string[]} */ ([]);
  const form = script('print-form.js', { ROUTES: {}, parseNum: Number, fmtNum: String, stockSpoolTitle: () => 'PLA Rot',
    /** What is left. @param {any} s */
    stockRemainingInfo: (s) => (s.remaining_g == null ? null : { g: s.remaining_g }),
    /** The answer is no. @param {string} text */
    confirm: (text) => { asked.push(text); return false; } });
  const spools = [{ id: 1, remaining_g: 314 }, { id: 2, remaining_g: null }];
  /** May it be saved? @param {any[]} items @param {any} [job] */
  const goes = (items, job = null) => form.pfEnoughOnSpools({ pf: { items }, job, spools });
  assert.equal(goes([{ spool_id: '1', grams: '900' }]), false);
  assert.match(asked[0], /PLA Rot: 900 g eingetragen, noch 314 g drauf/);
  assert.equal(goes([{ spool_id: 1, grams: 200 }, { spool_id: 1, grams: 200 }]), false, 'the same spool twice counts together');
  assert.ok(goes([{ spool_id: 1, grams: 340 }]) && goes([{ spool_id: 2, grams: 900 }]) && goes([{ spool_id: 1, grams: 900 }], { id: 5 }));
  assert.equal(asked.length, 2);
});

test('used up: the count of spools left leaves out this one, also when the list on the page is older', async () => {
  const said = /** @type {number[]} */ ([]);
  /** @type {any} */ const rot = { manufacturer: 'Polymaker', material: 'ABS', color: 'Rot', status: 'opened' };
  const state = { spools: [{ ...rot, id: 1 }, { ...rot, id: 2 }, { ...rot, id: 3 }] };
  const ctx = script('remaining-weight.js', { state, stockIsStock: (/** @type {any} */ s) => s.status !== 'empty', formOpenModal: String, feat: () => false,
    api: async () => [] });
  Object.assign(ctx, { remainingWireReorder: String, 
    /** Note the count. @param {any} _s @param {number} left */
    remainingReorderHtml: (_s, left) => { said.push(left); return ''; } });
  await ctx.remainingAskReorder({ ...rot, id: 1 });
  await ctx.remainingAskReorder({ ...rot, id: 2 });
  assert.deepEqual(said, [2, 1]);
});

test('evaluation: each percentage stands next to the grams it belongs to, open grams apart', () => {
  const ctx = script('analysis.js', { pagesFmtHours: (h) => `${h} h`, stockFailAnalysis: () => '' });
  /** The card for these figures. @param {number} open grams without an outcome */
  const html = (open) => ctx.analysisPrintStatsHtml({ prints: { count: 4, hours: 1, cost: 1, failed: 2, unrated: open ? 2 : 0, unrated_g: open, partial: 0,
    failed_grams: 20, failed_cost: 1, grams: 20 + open }, fail_reasons: [], fail_by_material: [{ material: 'PLA', grams: 20 + open, rated_g: 20, failed: 20 }] });
  assert.match(html(80), /Ausschuss 20 g von 20 g bewertetem Filament \(100 %\) · 80 g noch nicht bewertet/);
  assert.match(html(80), /<th>Bewertet<\/th><th>Fehldruck<\/th><th>Noch offen<\/th>/);
  assert.match(html(80), /<td>PLA<\/td><td>20 g<\/td><td>20 g \(100 %\)<\/td><td>80 g<\/td>/);
  assert.match(html(0), /Ausschuss 20 g Filament \(100 %\)/);
  assert.match(html(0), /<th>Gedruckt<\/th><th>Fehldruck<\/th><\/tr>/);
});

test('counts of failed prints use the singular and the plural', () => {
  const ctx = script('print-statistics.js', { ROUTES: {}, pagesFmtDur: () => '1 h', fmtDate: String });
  /** The row of a model printed this often. */
  const line = (times) => ctx.printStatsModelItemHtml({ name: 'Part', times, unrated: 0, ok: 0, last: 'x', grams: 1, hours: 1, cost: 1 }, 0);
  assert.match(line(1), /\(1 Fehldruck\)/);
  assert.match(line(2), /\(2 Fehldrucke\)/);
  assert.match(ctx.printStatsPrinterRowHtml({ name: 'P', prints: 3, unrated: 1, hours: 1, fail_pct: 50, time_factor: null }), /3<br><span[^>]*>\+1 noch nicht bewertet/);
});

test('no axis reads the same value twice', () => {
  const ctx = script('charts.js', { document: { querySelector: () => null }, api: async () => ({}) });
  for (const top of [0.11, 0.169, 0.2, 1.3, 7, 130, 1100, 1300, 2600, 12000, 26000, 1000000]) {
    const scale = g(ctx, 'chartsScale')([top]);
    const texts = scale.ticks.map((v) => g(ctx, 'chartsAxisNumber')(v, scale.ticks[1] - scale.ticks[0]));
    assert.equal(new Set(texts).size, texts.length, `${top}: ${texts.join(' | ')}`);
    assert.deepEqual([...texts].map((x) => Number(x.replace(/\./g, '').replace(',', '.').replace(' k', 'e3'))), [...scale.ticks].map(Number), `${top}: ${texts.join(' | ')}`);
  }
});

test('more than a year of month bars names the year, so no axis text comes twice', () => {
  const ctx = loadScripts(['analysis.js'], { periodBarText: (m) => (m.endsWith('-01') ? 'Jan' : `M${m.slice(5)}`) });
  assert.deepEqual([...ctx.analysisAxisTexts(['2025-01', '2025-02'])], ['Jan', 'M02']);
  assert.deepEqual([...ctx.analysisAxisTexts(['2025-01', '2026-01'])], ['1/25', '1/26']);
});

test('price charts: one price or one day is written once', () => {
  const ctx = script('shopping-list.js', { fmtDate: String, shoppingListPriceHistoryClass: () => 'c0' });
  const svg = ctx.shoppingListPriceHistorySvg([{ link: 1, date: '2026-12-01', price: 20 }], [{ n: 1 }], ['2026-12-01']);
  assert.equal((svg.match(/>20</g) || []).length, 1);
  assert.equal((svg.match(/>2026-12-01</g) || []).length, 1);
  const tools = source('stock-tools.js');
  const chart = vm.createContext({ ...page(), fmtDate: String, MS_PER_DAY: 864e5 });
  const constants = tools.split(/\r?\n/).filter((l) => /^const STOCK_TOOL_(CHART|PRICE).*;/.test(l));
  const parts = [/^function stockToolPriceScale[\s\S]*?^}/m, /^function stockToolPriceChart[\s\S]*?^}/m].map((re) => re.exec(tools)?.[0]);
  vm.runInContext([...constants, ...parts].join('\n'), chart);
  const one = chart.stockToolPriceChart({ paid: [{ date: '2026-12-01', per_kg: 20 }], checked: [] });
  assert.equal((one.match(/>20 €<\/text>/g) || []).length, 1);
});

test('year review: the printer name keeps its width, the figures wrap below it', () => {
  const ctx = script('year-review.js', { ROUTES: {}, pagesFmtHours: (h) => `${h} h` });
  const html = ctx.yearReviewPrintersHtml({ printers: [{ name: 'Voron', n: 3, hours: 1, kg: 1, ok: 1, unrated: 1 }] });
  assert.match(html, /class="ledger-row" data-css="flex-wrap:wrap"/);
  assert.match(html, /data-css="flex:1 0 auto;max-width:100%"><b>Voron/);
});

test('wrong material is reported once, not as scarce filament as well', () => {
  const sent = [];
  const spool = { id: 1, manufacturer: 'Acme', material: 'PLA', color: 'Rot', status: 'opened' };
  const need = { type: 'PETG', used_g: 50 }, fits = { type: 'PLA', used_g: 50 };
  /** Check a job that needs these positions, PLA loaded. @param {object[]} positions @param {boolean} material feature on */
  const start = (positions, material) => {
    sent.length = 0;
    const deps = { db: { prepare: () => ({ all: () => [], get: () => null }) }, getRow: (table) => (table === 'spools' ? spool : { id: 1, name: 'Part', printer_id: 1 }),
      notify: (kind, key, m) => sent.push(m.title), suggestFor: ({ filaments }) => ({ filaments }), effRemaining: () => 10, spoolLabel: () => 'Acme Rot',
      bambuLive: () => ({ ams: [{ trays: [{ type: 'PLA' }] }] }), typeFits: (a, b) => a === b };
    createStartCheck(deps, { formatGrams: (x) => `${x} g`, featOn: (key) => material || key !== 'material_check',
      planFor: () => ({ plate: { filaments: positions }, sug: { filaments: positions.map((f) => ({ ...f, best: 1 })) } }) }).checkJobStart(1);
    return [...sent];
  };
  assert.deepEqual(start([need], true), ['⚠ Part: Material passt nicht']);
  assert.deepEqual(start([need, fits], true), ['⚠ Part: Material passt nicht', '⚠ Part: Filament wird knapp']);
  assert.deepEqual(start([need], false), ['⚠ Part: Filament wird knapp']);
});
