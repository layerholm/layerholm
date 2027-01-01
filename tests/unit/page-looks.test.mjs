// Looks of several pages: what the start page leaves out, the day sheet „Wartet auf dich“, money in lists, the printer a switcher starts with.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts, source, cut } from './browser-source.mjs';
import vm from 'node:vm';

/** One line of a script (a single-line const). @param {string} file @param {string} start @returns {string} */
const line = (file, start) => source(file).split('\n').find((l) => l.startsWith(start)) ?? '';
/** A const up to the line that closes it. @param {string} file @param {string} start @returns {string} */
const block = (file, start) => {
  const text = source(file), from = text.indexOf(start);
  assert.ok(from >= 0, `${start} missing`); // source guard: the const that the test runs has to exist
  return text.slice(from, text.indexOf(';\n', text.indexOf(text.slice(from, text.indexOf('\n', from)).endsWith('[') ? '\n]' : '\n};', from)) + 1);
};
/** Run a source text and give back one of its names. @param {string} code @param {string} name @param {Record<string, any>} [globals] */
const run = (code, name, globals = {}) => vm.runInNewContext(`${code}\n${name}`, globals);
/** Stand-in for esc() of the page: the test data needs no escaping. @param {unknown} s */
const esc = (s) => String(s);

test('start page: a tile goes while „Wartet auf dich“ shows all it speaks of, and stays without that tile', () => {
  const consts = `${block('glance.js', 'const GLANCE_REPEATS')}\n${line('glance.js', 'const GLANCE_WAITING_SHOWN')}`;
  const left = run(`${consts}\n${cut(source('glance.js'), 'function glanceWithoutRepeats')}`, 'glanceWithoutRepeats');
  const tiles = { waiting: { items: [{ source: 'wishes' }, { source: 'wishes' }, { source: 'maintenance' }] }, wishes: { waiting: 2 }, maintenance: { count: 1 },
    reorders: { count: 0 } };
  assert.deepEqual([...left(['waiting', 'wishes', 'maintenance', 'reorders'], tiles)], ['waiting', 'reorders']);
  assert.deepEqual([...left(['wishes', 'maintenance'], tiles)], ['wishes', 'maintenance'], '„Wartet auf dich“ switched off');
  assert.deepEqual([...left(['waiting', 'wishes'], { ...tiles, wishes: { waiting: 3 } })], ['waiting', 'wishes'], 'a wish is not in the list: the tile stays');
  assert.deepEqual([...left(['waiting', 'wishes'], { waiting: { items: [] }, wishes: { waiting: 0 } })], ['waiting', 'wishes']);
});

test('day sheet: urgent entries on top, the rest in one section per kind with sign and word', () => {
  const code = source('waiting.js');
  const sheet = run([block('waiting.js', 'const WAITING_KINDS'), line('waiting.js', 'const waitingKind'), code.slice(code.indexOf('const waitingSectionHtml'),
    code.indexOf('/** The day sheet')), cut(code, 'function waitingSheetHtml'), cut(code, 'function waitingRowHtml')].join('\n'), 'waitingSheetHtml',
  { esc, waitingSince: () => '', iconHtml: (/** @type {string} */ name) => `<svg data-icon="${name}"></svg>` });
  /** One entry of the list. */
  const entry = (/** @type {string} */ src, /** @type {string} */ text, pressing = false) => ({ key: text, text, link: '#x', source: src, pressing, snooze: false });
  const html = sheet([entry('printers', 'Pause', true), entry('maintenance', 'Schmieren'), entry('wishes', 'Vase'), entry('overdue', 'Schild')]);
  assert.deepEqual([...html.matchAll(/<section class="waiting-group kind-(\w+)"/g)].map((m) => m[1]), ['urgent', 'wish', 'date', 'care']);
  assert.match(html, /<span class="waiting-sign" aria-hidden="true"><svg data-icon="wishes"><\/svg><\/span> Wünsche/);
  assert.match(html, /waiting-row kind-printer[\s\S]*?data-icon="printer"/, 'an urgent entry keeps the sign of its kind');
});

test('project list: the price is large and the costs small; without a price the costs stand with their word', () => {
  const code = source('projects.js');
  const money = run(`${line('projects.js', 'const projectAgreedPrice')}\n${cut(code, 'function projectRowPriceHtml')}\n${
    line('projects.js', 'const projectCostText')}`,
    'projectRowPriceHtml',
    { featSlim: () => false, fmtEur: (/** @type {number} */ n) => `${n} €` });
  assert.equal(money({ cost: 0, price_agreed: 12 }), '<span class="price">12 €</span><small class="muted">Kosten 0 €</small>');
  assert.equal(money({ cost: 3 }), '<small class="muted">Kosten 3 €</small>');
  assert.equal(money({ cost: 0, stock_unknown: 4 }), '<small class="muted">Kosten noch unbekannt</small>');
});

test('customers: the large sum says that it was paid', () => {
  const row = run(cut(source('sales.js'), 'function salesCustomerRowHtml'), 'salesCustomerRowHtml', { esc, fmtEur: (/** @type {number} */ n) => `${n} €`, plural: () => '' });
  assert.match(row({ id: 1, name: 'Kim', revenue: 0, project_count: 0, invoice_count: 0 }), /<span class="price">0 €<\/span><small class="muted">bezahlt<\/small>/);
});

/** The two list helpers of the pages (stock-basics.js). */
const shownHelpers = () => `${line('stock-basics.js', 'const printersReal')}\n${block('stock-basics.js', 'const printersShown')}`;

test('printer lists: the empty record of older installations is left out; a choice keeps a stored one and never gets empty', () => {
  const [real, shown] = run(shownHelpers(), '[printersReal, printersShown]');
  const empty = { id: 1, empty: true }, own = { id: 2 };
  assert.deepEqual([...real([empty, own])], [own]);
  assert.deepEqual([...real([empty])], []);
  assert.deepEqual([...shown([empty, own])], [own]);
  assert.deepEqual([...shown([empty, own], 1)], [empty, own], 'what is stored stays selectable');
  assert.deepEqual([...shown([empty])], [empty]);
});

test('timeline without a printer to plan: folded to its heading', () => {
  const code = source('timeline.js');
  const card = run(`${code.slice(code.indexOf('const timelineFoldedHtml'), code.indexOf('/**\n * The whole card.'))}\n${cut(code, 'function timelineHtml')}`,
    'timelineHtml', { timelineUnplannedHtml: () => '' });
  assert.match(card({ enabled: true, printers: [], unplanned: [] }), /^<details class="card card-pad tl-card tl-folded"><summary>/);
});

test('empty list: the layer stack of the app instead of an emoji', () => {
  const ctx = loadScripts(['illustrations.js']);
  const html = vm.runInContext("illustrationsEmptyHtml('Nichts kaputt.')", ctx);
  assert.match(html, /^<div class="empty"><svg class="il-stack"[\s\S]*aria-hidden="true"[\s\S]*<div>Nichts kaputt\.<\/div><\/div>$/);
});

test('recording by hand: without an earlier print the empty record of older installations is not the printer', async () => {
  const empty = { id: 1, name: 'Drucker', empty: true, main: true }, real = { id: 2, name: 'X1C' }, third = { id: 3, name: 'P1S' };
  /** @param {any[]} printers */
  const load = (printers) => run(`${shownHelpers()}\nasync ${cut(source('print-form.js'), 'function pfLoadPrinters')}`, 'pfLoadPrinters',
    { state: { printers }, pfRefreshPrinters: () => null, api: () => [] })(null);
  assert.equal(await load([empty, real, third]), 2);
  assert.equal(await load([empty, real]), 2, 'no choice is shown, the real one is meant');
  assert.equal(await load([real]), null);
});

test('day sheet: every kind has a drawing of its own', () => {
  const kinds = run(block('waiting.js', 'const WAITING_KINDS'), 'WAITING_KINDS');
  const draw = run(`${block('tabbar.js', 'const TOOLBAR_CHOICE')}\n${source('icons.js')}`, 'iconHtml');
  const drawings = [...kinds].map((k) => draw(k.icon));
  for (const [i, html] of drawings.entries()) assert.match(html, /^<svg /, kinds[i].icon);
  assert.equal(new Set(drawings).size, kinds.length);
});
