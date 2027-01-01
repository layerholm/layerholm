// Input fields and buttons in the browser

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';
import { toSpools, readTable, guessMapping, spoolmanRows } from '../../layerholm/lib/util/importer.js';
import { parseAmount } from '../../layerholm/lib/util/util.js';
import { APP } from './source-code.mjs';
import { once, lockState } from '../../layerholm/lib/db/duplicate-lock.js';
import { fileURLToPath } from 'node:url';

// ---------- number fields ----------
// Two kinds of number text must never be mixed up. A field with type="number" always hands on a decimal point ("12.345", and it says
// "1.000" both for a typed „1,000“ and „1.000“), while the app reads „1.000“ in typed text as a thousand. So fields for grams, pieces
// and metres are text fields that show a comma, and every type="number" field left is one that holds no such quantity.
// Control: before, the weight fields were type="number" and a stored 12.345 g came back as 12345 g.

const PUBLIC = path.resolve(import.meta.dirname, '../../layerholm/public');
const scripts = fs.readdirSync(PUBLIC).filter((f) => f.endsWith('.js'));

/** type="number" fields that may stay: times, days, ports, temperatures, percent, megabytes and small counts (name or id per file) */
const NUMBER_FIELDS = {
  'ams-graphic.js': ['temp_min', 'temp_max'], 'backup.js': ['${kind}.${key}', 'mday'], 'calendar.js': ['cal_max_orders'], 'color-mixer.js': [],
  'empty-spools.js': ['q_${e.id}', 'count'], 'gateway-catalog.js': ['data-catalog-point'], 'homeassistant.js': ['port', 'interval'], 'interface.js': ['port'],
  'invoice-settings.js': ['biz_pay_days'], 'label-printers.js': ['copies'], 'maintenance.js': ['every_prints', 'every_days'],
  'print-form.js': ['pf-h', 'pf-m', 'pf-plate-qty', 'pf-pok', 'pf-ptot'], 'print-hints.js': ['pct${i}'], 'prints.js': ['hours', 'minutes', 'parts_ok', 'parts_total'],
  'projects.js': ['data-pq', 'pjp-qty'], 'purchase-entry.js': ['data-xpack'], 'purchase-receipt.js': ['warranty_months'],
  'qr-print.js': ['count', 'g-r1', 'g-r2', 'g-f1', 'g-f2'], 'receipt-archive.js': ['${prefix}_keep'], 'remaining-weight.js': ['qty'],
  'reminder.js': ['pay_days', 'dun_pay_days'], 'repair.js': ['qty'], 'settings.js': ['min', 'off_min', 'cool_c', 'quiet_from', 'quiet_to'],
  'spool-actions.js': ['no', 'cr-no'], 'uncollected.js': ['data-uncollected-days'],
  'storage.js': ['storage_warn_free_mb', 'storage_min_free_mb', 'storage_archive_max_mb', 'stor-age'],
};

/** The number fields of a script: name, id, data attribute or class of each. @param {string} text @returns {string[]} */
function numberFields(text) {
  return [...text.matchAll(/<input\b[^<>]*?type="number"[^<>]*?>/g)].map(([tag]) => (/\s(?:name|id)="([^"]+)"/.exec(tag)
    || /\s(data-(?!css)[a-z-]+)=/.exec(tag) || /\sclass="([^" ]+)/.exec(tag) || [, tag])[1]);
}

// source guard: forbidden pattern over all page scripts: a new type="number" field must be listed, quantities belong in a text field
test('every type="number" field is one without grams, pieces or metres', () => {
  for (const file of scripts) {
    const found = numberFields(source(file).replace(/\n\s*/g, ' '));
    assert.deepEqual([...new Set(found)].sort(), [...NUMBER_FIELDS[file] || []].sort(), `${file}: a new number field? Quantities belong in a text field (QUANTITY_ATTRS)`);
  }
});

// source guard: forbidden pattern over all page scripts: a listed number field is never read with parseNum
test('a number field is never read with parseNum, which takes „1.000“ as a thousand', () => {
  for (const [file, fields] of Object.entries(NUMBER_FIELDS)) {
    const text = source(file);
    for (const f of fields) {
      const name = f.replace(/[${}.]/g, '\\$&');
      assert.doesNotMatch(text, new RegExp(`parseNum\\((inputValue\\('#${name}'|d\\.${name}\\b)`), `${file} ${f}`);
    }
  }
});

const basics = source('basics.js'), ctx = vm.createContext({});
/** Source of one arrow function of basics.js. @param {string} name @returns {string} */
const part = (name) => { const i = basics.indexOf(`const ${name} =`); return basics.slice(i, basics.indexOf('\n};', basics.indexOf('{', i)) + 3); };
vm.runInContext([cut(basics, 'function readNumberText'), part('parseNum'), basics.split('\n').find((l) => l.startsWith('const numberText =')),
  'globalThis.parseNum = parseNum; globalThis.numberText = numberText;'].join('\n'), ctx);

test('a stored 12.345 g stays 12,345 g in a text field, typed „1.000“ stays a thousand', () => {
  assert.equal(ctx.numberText(12.345), '12,345');
  assert.equal(ctx.parseNum(ctx.numberText(12.345)), 12.345, 'field filled by the app');
  assert.equal(parseAmount(ctx.numberText(12.345)), 12.345, 'and on the server');
  assert.equal(ctx.numberText('1.000'), '1.000', 'typed text is shown again as typed');
  assert.equal(ctx.parseNum(ctx.numberText('1.000')), 1000);
});

test('number attribute pattern: accepts numbers, rejects other text', () => {
  vm.runInContext(`${basics.split('\n').find((l) => l.startsWith('const QUANTITY_ATTRS'))}\nglobalThis.attrs = QUANTITY_ATTRS;`, ctx);
  const pattern = /pattern="([^"]+)"/.exec(/** @type {any} */ (ctx).attrs)?.[1] ?? ''; // the text the page puts into the field
  const re = new RegExp(`^(?:${pattern})$`, 'v');
  for (const good of ['1.000', '12,5', '1.234,5', ' 250 ', '0.400']) assert.match(good, re, good);
  for (const bad of ['abc', '-5', '1,', '5 g']) assert.doesNotMatch(bad, re, bad);
});

/** Grams and price of the first spool of an imported table. @param {string[][]} table @returns {any} */
const firstSpool = (table) => toSpools(table.slice(1), guessMapping(table[0]), { today: () => '2026-12-23' }).spools[0];

test('Spoolman (server and JSON): decimal values are never thousands', () => {
  const s = firstSpool(spoolmanRows([{ filament: { vendor: { name: 'A' }, material: 'PLA', weight: 1000 }, remaining_weight: 812.345, price: 19.999, used_weight: 1 }]));
  assert.deepEqual([s.remaining_g, s.price], [812, 20]); // money is stored in cents
});

test('Spoolman and Bambuddy CSV: a program writes a decimal point', () => {
  const spoolman = firstSpool(readTable(Buffer.from('filament.vendor.name,filament.material,initial_weight,remaining_weight\nA,PLA,1000,812.345\n'), 's.csv'));
  assert.equal(spoolman.remaining_g, 812);
  const bambuddy = firstSpool(readTable(Buffer.from('brand,material,label_weight,weight_used,cost_per_kg\nA,PLA,1000,187.655,19.999\n'), 'b.csv'));
  assert.deepEqual([bambuddy.remaining_g, bambuddy.price], [812, 20]);
});

test('a sheet typed by hand keeps the German reading', () => {
  assert.equal(firstSpool(readTable(Buffer.from('Hersteller;Material;Rollengewicht;Restgewicht\nA;PLA;3.000;1.000\n'), 'h.csv')).remaining_g, 1000);
});

test('Excel: a numeric cell is a number, a text cell is typed text', async () => {
  const { zipFiles } = await import('../../layerholm/lib/util/zip.js');
  /** A numeric cell. @param {string} ref @param {string} v @returns {string} */
  const cell = (ref, v) => `<c r="${ref}"><v>${v}</v></c>`;
  /** A text cell. @param {string} ref @param {string} v @returns {string} */
  const textCell = (ref, v) => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
  /** A row. @param {number} n @param {string[]} cells @returns {string} */
  const row = (n, cells) => `<row r="${n}">${cells.join('')}</row>`;
  const sheet = `<worksheet><sheetData>${row(1, ['Hersteller', 'Material', 'Rollengewicht', 'Restgewicht', 'Preis', 'Kaufdatum']
    .map((h, i) => textCell(`${'ABCDEF'[i]}1`, h)))}${row(2, [textCell('A2', 'A'), textCell('B2', 'PLA'), textCell('C2', '1.000'), cell('D2', '812.34500000000003'),
    cell('E2', '19.125'), cell('F2', '46379.5')])}</sheetData></worksheet>`;
  const s = firstSpool(readTable(zipFiles([['xl/worksheets/sheet1.xml', Buffer.from(sheet)]]), 't.xlsx'));
  assert.deepEqual([s.weight_g, s.remaining_g, s.price, s.purchase_date.slice(0, 4)], [1000, 812, 19.13, '2026']); // money is stored in cents
});

// ---------- quantity browser ----------
// Fields for grams, pieces and metres read „1.000“ as a thousand (parseNum), and what the app fills into such a field reads back
// unchanged. Control: before, parseNum('1.000') was 1 and the form booked 1 g.

const basicsQuantityBrowser = source('basics.js'), purchase = source('purchase.js');
const ctxQuantityBrowser = vm.createContext({});
const start = basicsQuantityBrowser.indexOf('const parseNum');
vm.runInContext([cut(basicsQuantityBrowser, 'function readNumberText'), basicsQuantityBrowser.slice(start, basicsQuantityBrowser.indexOf('};', start) + 2),
  cut(purchase, 'function purchaseGramsFromText'),
  'globalThis.parseNum = parseNum;'].join('\n'), ctxQuantityBrowser);

test('thousands dot and decimal comma', () => {
  const cases = { '1.000': 1000, '1.000,5': 1000.5, '12.500': 12500, '1.5': 1.5, '1,5': 1.5, '0.400': 0.4, '1,125': 1.125, '250': 250, 'abc': 0 };
  for (const [text, n] of Object.entries(cases)) assert.equal(ctxQuantityBrowser.parseNum(text), n, text);
});

test('grams from a shop title: "1.000 g" is a thousand grams, "1.000 kg" one kilogram', () => {
  assert.equal(ctxQuantityBrowser.purchaseGramsFromText('PLA 1.000 g'), 1000);
  assert.equal(ctxQuantityBrowser.purchaseGramsFromText('PLA 1.000 kg'), 1000);
  assert.equal(ctxQuantityBrowser.purchaseGramsFromText('PLA 0,5kg'), 500);
});

test('a multi pack title gives no weight: its price belongs to several spools', () => {
  for (const title of ['PLA 4 x 1 kg', 'PLA 4x1kg', 'PLA 2×0,5 kg', 'PLA 1kg 5er-Set', 'PLA 1 kg 3er Pack']) assert.equal(
    ctxQuantityBrowser.purchaseGramsFromText(title), null, title);
  assert.equal(ctxQuantityBrowser.purchaseGramsFromText('PLA 1er Pack 1kg'), 1000);
  assert.equal(ctxQuantityBrowser.purchaseGramsFromText('PLA 1kg, 200 x 2 mm'), 1000);
});

test('a price kept from before a failed check says so', () => {
  const view = vm.createContext({ esc: String, fmtEur: (n) => `${n} €`, purchaseKgTxt: () => '', purchaseShipTxt: () => '' });
  vm.runInContext(cut(purchase, 'function purchaseShopLinkStatusHtml'), view);
  const link = { host: 'a.test', price: 18, error: 'Shop antwortet mit Fehler 500' };
  assert.match(view.purchaseShopLinkStatusHtml(link, { kind: 'other' }), /18 €.*title="Shop antwortet mit Fehler 500">⚠ letzte Prüfung fehlgeschlagen/);
  assert.doesNotMatch(view.purchaseShopLinkStatusHtml({ ...link, error: null }, { kind: 'other' }), /fehlgeschlagen/);
});

// ---------- with busy ----------
// Unit tests: button lock withBusy (public/basics.js) – locking, label, release after success/failure, staysBlocked.
// Usage: node --test tests/unit/
// basics.js needs the whole browser environment on load; the test cuts out only the function and runs it in a
// vm environment with a counted fail(). Control check: a replica with the behavior before staysBlocked (always release).

const SOURCE = fs.readFileSync(path.join(APP, 'public', 'basics.js'), 'utf8');
const FUNCTION = SOURCE.match(/function focusReturn\([\s\S]*?async function withBusy\([\s\S]*?\n\}\n/)[0];

/** Load the function fresh; fail collects the errors. @param {string} [source] */
function load(source = FUNCTION) {
  const error = [];
  const ctx = vm.createContext({ fail: error.push.bind(error) }); // 'fail' substitute: collect errors
  vm.runInContext(source, ctx);
  return { withBusy: ctx.withBusy, failures: error };
}
/** Button stand-in: only the fields the function touches. @param {string} text */
const button = (text) => ({ disabled: false, textContent: text });

test('während der Aktion gesperrt mit „…“, danach frei mit alter Beschriftung', async () => {
  const { withBusy, failures: error } = load();
  const k = button('Testen');
  let during = null;
  await withBusy(k, async () => { during = { ...k }; });
  assert.deepEqual(during, { disabled: true, textContent: '…' });
  assert.deepEqual(k, { disabled: false, textContent: 'Testen' });
  assert.equal(error.length, 0);
});

test('Fehler: Hinweis über fail, Knopf wieder frei', async () => {
  const { withBusy, failures: error } = load();
  const k = button('Buchen');
  await withBusy(k, async () => { throw new Error('broken'); }, 'bucht …', { staysBlocked: true });
  assert.deepEqual(k, { disabled: false, textContent: 'Buchen' });
  assert.equal(error.length, 1);
  assert.equal(error[0].message, 'broken');
});

test('text null: Beschriftung bleibt (Bild-Knöpfe) und wird nicht zurückgesetzt', async () => {
  const { withBusy: withBusy } = load();
  const k = button('↻');
  let during = null;
  await withBusy(k, async () => { during = k.textContent; k.textContent = 'Weitere (20 von 40)'; }, null);
  assert.equal(during, '↻');
  assert.deepEqual(k, { disabled: false, textContent: 'Weitere (20 von 40)' });
});

test('staysBlocked: nach Erfolg gesperrt, „✓“ der Aktion bleibt stehen', async () => {
  const { withBusy: withBusy } = load();
  const k = button('Heute getrocknet');
  await withBusy(k, async () => { k.textContent = '✓'; }, '…', { staysBlocked: true });
  assert.deepEqual(k, { disabled: true, textContent: '✓' });
});

test('staysBlocked: zweiter Klick während des Neuzeichnens kommt nicht durch (Gegenprobe: altes Verhalten gibt frei)', async () => {
  // Flow like "book": action finished, the view still reloads afterwards (not awaited) – the old button must stay locked meanwhile
  /** Still locked after a successful action? @param {Function} withBusy @returns {Promise<boolean>} */
  const check = async (withBusy) => {
    const k = button('Buchen');
    await withBusy(k, async () => { /* booked; redraw still running */ }, '…', { staysBlocked: true });
    return k.disabled;
  };
  assert.equal(await check(load().withBusy), true);
  // Control check: the version before staysBlocked (always release) would allow the second click
  const old = `async function withBusy(knopf, aktion, text = '…') {
  const vorher = knopf.textContent; knopf.disabled = true; knopf.textContent = text;
  try { await aktion(); } catch (err) { fail(err); } finally { knopf.disabled = false; knopf.textContent = vorher; }
}`;
  assert.equal(await check(load(old).withBusy), false);
});

// source guard: forbidden pattern. A page that locks a button by hand bypasses withBusy, which is run in the tests above
test('Oberfläche: keine Knopf-Sperre mehr von Hand außer den bewusst eigenen Stellen', () => {
  // own cases with a reason: form skeleton (running/queued flags), paging with a query number, permanent locks
  // (loading failed, invoice issued, scale not loaded, fields "Nur ansehen" may not change) and the standalone pages without basics.js
  const allowed = new Set(['forms.js', 'pages.js', 'basics.js', 'projects.js', 'scale.js', 'view-gate.js', 'invitation.js', 'guest.js', 'order.js']);
  const folder = path.join(APP, 'public');
  const hit = fs.readdirSync(folder).filter((d) => d.endsWith('.js') && !allowed.has(d))
    .filter((d) => /\.disabled = true/.test(fs.readFileSync(path.join(folder, d), 'utf8')));
  assert.deepEqual(hit, []);
});

// ---------- form after close ----------
// formAfterClose (public/forms.js): the browser reports a closed window late. A report of the window before must not count as closing the one that is open.

const PUBLIC_FORM_AFTER_CLOSE = new URL('../../layerholm/public/', import.meta.url);

/** The function with a stand-in for the window. @returns {{ modal: any, after: (then: () => void) => void, report: () => void }} */
function setup() {
  const modal = Object.assign(new EventTarget(), { open: true, firstElementChild: { name: 'question' } });
  const text = source('forms.js'), from = text.indexOf('function formAfterClose');
  const after = vm.runInNewContext(`${text.slice(from, text.indexOf('\n}', from) + 2)}\nformAfterClose`, { formModal: modal });
  /** The browser reports a closed window. @returns {void} */
  const report = () => { modal.dispatchEvent(new Event('close')); };
  return { modal, after, report };
}

test('late report of the window before: the open one still counts, its own close calls back once', () => {
  const { modal, after, report } = setup();
  let calls = 0;
  after(() => { calls += 1; });
  report();
  assert.equal(calls, 0, 'the question is still open');
  modal.open = false;
  report();
  report();
  assert.equal(calls, 1);
});

test('closed and replaced by another window at once: calls back although one is open', () => {
  const { modal, after, report } = setup();
  let calls = 0;
  after(() => { calls += 1; });
  modal.firstElementChild = { name: 'next window' };
  report();
  assert.equal(calls, 1);
});

test('registered before the window opens: waits for its close', () => {
  const { modal, after, report } = setup();
  let calls = 0;
  modal.open = false;
  after(() => { calls += 1; });
  modal.open = true;
  report();
  assert.equal(calls, 0);
  modal.open = false;
  report();
  assert.equal(calls, 1);
});

// source guard: forbidden pattern over all page scripts: listening for the close of the shared window instead of formAfterClose
test('no page script listens for the close of the shared window on its own', () => {
  const own = fs.readdirSync(PUBLIC_FORM_AFTER_CLOSE).filter((f) => f.endsWith('.js') && f !== 'forms.js')
    .filter((f) => /formModal\??\.addEventListener\('close'/.test(fs.readFileSync(new URL(f, PUBLIC_FORM_AFTER_CLOSE), 'utf8')));
  assert.deepEqual(own, [], 'use formAfterClose');
});

// ---------- duplicate lock ----------
// Audit run 9, pass 5 (A9e-02): The double-click lock remembered the whole input as the key – many large requests
// filled the memory (240 × 0.9 MB → +300 MB). Now only a fingerprint and at most 1000 entries.
// Control check (35e7a71): lockState is missing or the key is as long as the input.

test('A9e-02: große Eingaben werden nur als kurzer Fingerabdruck gemerkt, höchstens 1000', () => {
  const large = 'x'.repeat(100000);
  for (let i = 0; i < 1200; i++) once('test', { id: 1 }, { i, gross: large }, () => i);
  const s = lockState();
  assert.ok(s.longest < 100, `Schlüssel kurz (${s.longest} Zeichen)`);
  assert.ok(s.count <= 1000, `höchstens 1000 Einträge (${s.count})`);
});

test('F9e-01: gleiche Eingabe mit anderer Reihenfolge der Felder gilt als doppelt', () => {
  once('queue-x', { id: 2 }, { a: 1, b: [1, { c: 2, d: 3 }] }, () => 1);
  assert.throws(() => once('queue-x', { id: 2 }, { b: [1, { d: 3, c: 2 }], a: 1 }, () => 2), /gerade schon gebucht/);
  assert.equal(once('queue-x', { id: 3 }, { a: 1, b: [1, { c: 2, d: 3 }] }, () => 3), 3, 'anderes Konto geht');
});

// ---------- tab progress ----------
// Tab title progress (public/tab-progress.js): text for running, paused and several prints; nothing when idle; the title follows the page title.

const PUBLIC_TAB_PROGRESS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
/** Load the browser script into a context. @param {Record<string, any>} globals @returns {vm.Context} */
function loadTabProgress(globals) {
  const ctx = vm.createContext({ fmtPct: (n) => `${n} %`, ...globals });
  const source = fs.readFileSync(path.join(PUBLIC_TAB_PROGRESS, 'tab-progress.js'), 'utf8');
  vm.runInContext(`${source}\nthis.exports_ = { prefixFor: tabpPrefixFor };`, ctx);
  return ctx;
}
/**
 * Browser globals the script needs: document, page title, feature switch and API (printers = null makes the request fail).
 * @param {{ title: string }} doc
 * @param {{ printers: any[]|null, on: boolean }} state
 * @returns {Record<string, any>}
 */
function browser(doc, state) {
  /** Feature switch. @returns {boolean} */
  function feat() { return state.on; }
  /** printer/list answer. @returns {Promise<any[]>} */
  async function api() {
    if (!state.printers) throw new Error('offline');
    return state.printers;
  }
  return { fmtPct: (n) => `${n} %`, document: doc, routerBaseTitle: 'Lager · Layerholm', feat, api };
}
const ctxTabProgress = loadTabProgress({});

test('tabpPrefixFor: running, paused, several, idle', () => {
  const f = ctxTabProgress.exports_.prefixFor;
  assert.equal(f([{ state: 'RUNNING', percent: 41.6 }]), '▶ 42 %');
  assert.equal(f([{ state: 'PAUSE', percent: 10 }]), '⏸ 10 %');
  assert.equal(f([{ state: 'RUNNING', percent: 20 }, { state: 'PREPARE', percent: 60 }, { state: 'IDLE', percent: 0 }]), '▶ 60 % (+1)');
  assert.equal(f([{ state: 'RUNNING', percent: null }]), '▶ läuft');
  assert.equal(f([{ state: 'IDLE', percent: 0 }, { state: 'FINISH', percent: 100 }]), '');
  assert.equal(f([]), '');
});

test('tabpRefresh: sets the title only when the feature is on, and removes it when the print ends', async () => {
  const doc = { title: 'Lager · Layerholm' };
  const state = { printers: [{ state: 'RUNNING', percent: 5 }], on: true };
  const c = loadTabProgress(browser(doc, state));
  await vm.runInContext('tabpRefresh()', c);
  assert.equal(doc.title, '▶ 5 % · Lager · Layerholm');
  state.printers = [];
  await vm.runInContext('tabpRefresh()', c);
  assert.equal(doc.title, 'Lager · Layerholm');
  state.printers = [{ state: 'RUNNING', percent: 7 }];
  state.on = false;
  await vm.runInContext('tabpRefresh()', c);
  assert.equal(doc.title, 'Lager · Layerholm', 'feature off: no prefix');
});

test('tabpRefresh: a failing request leaves the title without prefix', async () => {
  const doc = { title: 'Lager · Layerholm' };
  const c = loadTabProgress(browser(doc, { printers: null, on: true }));
  await vm.runInContext('tabpRefresh()', c);
  assert.equal(doc.title, 'Lager · Layerholm');
});
