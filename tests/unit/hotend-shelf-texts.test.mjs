// Small findings around hotend sizes from order emails, compartment labels and the price history of samples.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { source, cut, iconHtml } from './browser-source.mjs';
import { createStockTools } from '../../layerholm/lib/inventory/stock-tools.js';

const BASICS = source('basics.js');

/** Context with the number functions of the page. @param {Record<string, any>} globals @returns {any} */
function page(globals) {
  const text = BASICS.replaceAll('\r\n', '\n');
  const ctx = vm.createContext({ iconHtml, ...globals });
  const reader = /^(?:const|function) readNumberText[\s\S]*?^};?\n/m.exec(text)[0];
  vm.runInContext(`${reader}\n${cut(text, 'const parseNum')}\n${/^const fmtNum = .*$/m.exec(text)[0]}`, ctx);
  return ctx;
}

test('Hotend aus der Bestellmail heißt „0,4 mm“, in der Auftragsansicht und auf der Zulauf-Karte', () => {
  const item = { kind: 'hotend', name: 'Gehärtet', size: '0,4', qty: '1' };
  const mail = page({});
  vm.runInContext(cut(source('mail.js'), 'function mailItemSummary'), mail);
  assert.match(mail.mailItemSummary(item).text, /0,4 mm/);
  const inflow = page({ INFLOW_ICON: {}, goodsReceiptLineQty: () => 1, esc: String });
  vm.runInContext(cut(source('inflow.js'), 'function inflowItemText'), inflow);
  assert.match(inflow.inflowItemText(item), /0,4 mm/);
});

test('Beispiel im Lagerort-Fenster: ein Unterort nur für Proben belegt keinen Platz', () => {
  const text = source('locations.js');
  // source guard: the sentence sits in a page template, the old wording must be gone
  assert.doesNotMatch(text, /„Probenfach“ liegt in „Filamentregal“, belegt dort 1 Platz/);
  // source guard: the sentence sits in a page template
  assert.match(text, /nur für Proben belegt keinen Platz/);
});

/** The number fields of the compartment generator with a button. @param {Record<string, string>} values */
function generator(values) {
  const said = [], area = { value: 'alt', dispatchEvent() { } };
  const made = {};
  /** Element stand-in per selector. @param {string} sel */
  const element = (sel) => (made[sel] ||= { addEventListener(_t, f) { this.click = f; }, innerHTML: '' });
  const ctx = page({ $: element, toast: (m) => said.push(m), qrUi: { mount: 'strut' }, QR_MOUNT_INFO: { strut: { prefix: '' } }, inputValue: (id) => values[id],
    /** Stand-ins for what the page offers. */
    qrCompartmentGeneratorHtml: () => '', qrDrawCompartmentPreview() { }, qrDrawCompartmentPrinted() { }, Event: class { } });
  const code = source('qr-print.js');
  for (const name of ['function qrSetCompartmentText', 'function qrCompartmentGeneratedCodes', 'function qrDrawCompartmentGenerator']) vm.runInContext(cut(code, name), ctx);
  ctx.qrDrawCompartmentGenerator({ m: {}, ta: area });
  made['#g-go'].click();
  return { said, area };
}

test('Fachbereich „5 bis 3“ sagt, warum nichts passiert', () => {
  const { said, area } = generator({ '#g-r1': '1', '#g-r2': '1', '#g-f1': '5', '#g-f2': '3' });
  assert.equal(area.value, 'alt');
  assert.match(said.join(), /„von“ darf nicht größer sein als „bis“/);
  assert.equal(generator({ '#g-r1': '1', '#g-r2': '1', '#g-f1': '1', '#g-f2': '2' }).area.value, '1-01, 1-02');
});

test('Zu viele Fächer für das Regal: Warnung, nicht gesperrt', () => {
  const usage = { Regal: { used: 12, cap: 3 }, Empty: { used: 2, cap: 3 }, Open: { used: 40, cap: null } };
  const ctx = vm.createContext({ iconHtml, locUsage: (n) => usage[n], plural: (n, a, b) => (n === 1 ? a : b) });
  vm.runInContext(cut(source('qr-print.js'), 'function qrOverfullText'), ctx);
  assert.match(ctx.qrOverfullText('Regal'), /überfüllt, 12 von 3 Plätzen belegt/);
  assert.equal(ctx.qrOverfullText('Empty') + ctx.qrOverfullText('Open'), '');
  // source guard: the download needs a canvas, only the call of the warning is checked
  assert.match(cut(source('qr-print.js'), 'async function qrDownloadCompartmentLabels'), /\+ qrOverfullText\(d\.stock\)/);
});

test('Preise an einer Probe: die Seite sagt, warum nichts zu sehen ist', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE spools (id INTEGER PRIMARY KEY, manufacturer TEXT, material TEXT, color TEXT, price REAL, weight_g REAL, purchase_date TEXT, shop TEXT,
    is_sample INTEGER, status TEXT); INSERT INTO spools VALUES (1, 'M', 'PLA', 'Rot', 1.5, 50, '2026-12-01', '', 1, 'new');
    CREATE TABLE shopping (id INTEGER, manufacturer TEXT, material TEXT, color TEXT, pack_qty INTEGER, pack_qty2 INTEGER);
    CREATE TABLE price_history (date TEXT, price REAL, shopping_id INTEGER, link INTEGER); CREATE TABLE shop_links (id INTEGER, shopping_id INTEGER, pack_qty INTEGER)`);
  db.function('namekey', (v) => String(v ?? '').toLowerCase());
  const tools = createStockTools(/** @type {any} */ ({ db }));
  assert.equal(tools.prices('M|PLA|Rot').only_samples, true);
  const ctx = vm.createContext({ iconHtml });
  vm.runInContext(cut(source('stock-tools.js'), 'function stockToolPriceChart'), ctx);
  assert.match(ctx.stockToolPriceChart({ paid: [], checked: [], only_samples: true }), /nur eine Probe/);
  assert.match(ctx.stockToolPriceChart({ paid: [], checked: [] }), /noch keine Preise/);
});
