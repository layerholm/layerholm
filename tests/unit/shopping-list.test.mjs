// Shopping list and parts: prices, hints and back in stock

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { source, cut, loadScripts, iconHtml } from './browser-source.mjs';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createPriceHistory, createShoppingList } from '../../layerholm/lib/inventory/purchasing.js';
import { createTablesCreate } from '../../layerholm/lib/db/tables-rules.js';
import { createSmallPartStock } from '../../layerholm/lib/inventory/small-parts.js';
import { createBotWorkshopCommands } from '../../layerholm/lib/bot/bot-workshop.js';

// ---------- shopping list price ----------
// Unit test: the shopping list does not contradict itself when an entry has no price. It names the gap and, if the entry was
// bought before, an estimate from the last purchase; the sums themselves stay as they were (public/shopping-list.js, public/purchase.js).

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
/** Text of a browser file. */
const sourcePrice = (n) => fs.readFileSync(path.join(PUBLIC, n), 'utf8');
/** A function or arrow constant of a browser file. */
function piece(file, start, end) {
  const src = sourcePrice(file);
  const a = src.indexOf(start);
  const b = src.indexOf(end, a);
  // source guard: false hit. The cut-out functions are run in vm below; this only reports a function that is not there to be cut out
  assert.ok(a >= 0 && b > a, `„${start}“ not found in ${file}`);
  return src.slice(a, b + end.length);
}
const ctx = vm.createContext({ iconHtml, fmtEur: (n) => `${n.toFixed(2).replace('.', ',')} €`, fmtDate: (d) => d, esc: (t) => t });
/** The two helpers of the note; missing in an older state, so the assertions on the page decide. */
const helper = (start, end) => (sourcePrice('shopping-list.js').includes(start) ? piece('shopping-list.js', start, end) : '');
vm.runInContext([helper('function shoppingListShopMissingPriceHtml', '\n}\n'), helper('const shoppingListShopKnownSum', '\n'),
  piece('shopping-list.js', 'function shoppingListShopTotalsHtml', '\n}\n'), piece('purchase.js', 'function purchasePriceCompare', '\n}\n'),
  'globalThis.f = { totals: shoppingListShopTotalsHtml, compare: purchasePriceCompare };'].join('\n'), ctx);
const { totals, compare } = ctx.f;
/** A shopping list entry. */
const item = (over) => ({ qty: 1, effective_price: null, last_price: null, ...over });
/** Text of the totals card below the list. */
const page = (items, wishTab = false) => totals({ items, wishTab, withPrice: items.filter((i) => i.effective_price != null),
  sum: items.reduce((s, i) => s + (i.effective_price ?? 0) * i.qty, 0),
  shipRows: [], shipSum: 0, shipGuess: false }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('only entries without a price: no „0,00 €“, the last purchase is named as an estimate', () => {
  for (const wish of [false, true]) {
    const html = page([item({ qty: 2, last_price: 19.99 })], wish);
    assert.match(html, /noch unbekannt/);
    assert.doesNotMatch(html, /(Versand|gesamt) 0,00 €/);
    assert.match(html, /1 Posten ohne Preis ist nicht mitgerechnet\. Nach deinem letzten Kauf wären das etwa 39,98 €\./);
  }
});

test('mixed: the sum holds the priced entries only, the estimate stands apart', () => {
  const html = page([item({ effective_price: 10 }), item({ last_price: 20 }), item({})]);
  assert.match(html, /Voraussichtlich inkl\. Versand 10,00 €/);
  assert.match(html, /2 Posten ohne Preis sind nicht mitgerechnet\. Für 1 davon ist es nach deinem letzten Kauf etwa 20,00 €\./);
});

test('nothing bought before: the gap without an estimate; all priced: no note', () => {
  assert.match(page([item({})]), /1 Posten ohne Preis ist nicht mitgerechnet\. (?!Nach)/);
  assert.doesNotMatch(page([item({ effective_price: 5 })]), /ohne Preis/);
});

test('the cheapest price of the history is called a purchase, not a current offer', () => {
  const html = compare({ last_price: 24.99, min_price: 19.99, last_date: '2026-12-01', kind: 'spool' });
  assert.match(html, /günstigster Kauf 19,99 €/);
});

// ---------- shop set kg price ----------
// A set behind the only shop link: the price per kilo counts one roll of the set, not the whole pack. Control: before, a set of
// four 1 kg rolls for 60 € showed 60 €/kg.

const purchase = source('purchase.js');
/** One constant with arrow function from the script. @param {string} name @returns {string} */
const constant = (name) => {
  const start = purchase.indexOf(`const ${name} =`), first = purchase.slice(start, purchase.indexOf('\n', start));
  return first.endsWith(';') ? first : purchase.slice(start, purchase.indexOf('\n};', start) + 3);
};

test('single link with a set of 4: 15 €/kg', () => {
  const ctx = vm.createContext({ iconHtml, fmtEur: (v) => `${v} €`, esc: String, purchaseShipTxt: String, purchaseTimeAgo: String, purchaseShopTierHtml: String,
    purchaseShopLinksMultiHtml: String });
  vm.runInContext([constant('purchasePackTxt'), constant('purchaseKgTxt'), cut(purchase, 'function purchaseShopLine')].join('\n'), ctx);
  const html = ctx.purchaseShopLine({ kind: 'spool', url: 'https://shop.example/x', shop_price: 60, shop_title: 'PLA 4 x 1 kg',
    links: [{ price: 60, pack_qty: 4, per_spool: 15, per_kg: 15 }] });
  assert.match(html, /Set mit 4 Rollen, 15 € je Rolle, 15 €\/kg/);
  assert.doesNotMatch(html, /60 €\/kg/);
});

// ---------- price signal old tab ----------
// The price traffic light was renamed: rows of the shopping list carry it under the new name and, for a tab left open over the update,
// under the old one. Producer (shopping list of the core) and both readers (today's and the old page) are tested together.

/** Round to cents. */
const round2 = (n) => Math.round(n * 100) / 100;

test('shopping rows carry the traffic light as signal', () => {
  const db = /** @type {any} */ (new DatabaseSync(':memory:'));
  db.function('local_offset', () => '+0 minutes');
  setupSchema(db);
  db.prepare("INSERT INTO spools (manufacturer, material, color, price, purchase_date, status, weight_g) VALUES ('M', 'PLA', 'red', 20, '2026-01-01', 'new', 1000)").run();
  db.prepare("INSERT INTO shopping (kind, manufacturer, material, color, qty, price) VALUES ('spool', 'M', 'PLA', 'red', 1, 15)").run();
  const core = /** @type {any} */ ({ db, round2, linkNo: () => 0, getSettings: () => ({}), safeJson: (_, fallback) => fallback, late: {} });
  createPriceHistory(core);
  createShoppingList(core);
  const [row] = core.listShopping();
  assert.equal(row.signal, 'green');
  assert.deepEqual(Object.keys(row).filter((k) => /signal|light/.test(k)), ['signal'], 'no second name from before the beta');
});

// ---------- part low edit ----------
// A small part that falls below its minimum is reported, also when the stock is corrected in the form (not only with + and −).
// Once per fall: saving again reports nothing. Control: before, editing was silent.

/** Stands in for the error class of the server. */
class Fail extends Error {}

/** The catalogue on an empty database; `sent` collects the reports. */
function catalog() {
  const db = new DatabaseSync(':memory:'), sent = /** @type {string[]} */ ([]);
  db.exec(`CREATE TABLE parts (id INTEGER PRIMARY KEY, name TEXT, category TEXT, unit TEXT, stock REAL, min REAL, location TEXT, url TEXT, price REAL, note TEXT,
    created_at TEXT, updated_at TEXT);
    CREATE TABLE parts_log (id INTEGER PRIMARY KEY, part_id INTEGER, ts TEXT, delta REAL, reason TEXT)`);
  /** Collect the report. */
  const notifyQuietly = (_type, _key, m) => sent.push(m.text);
  const parts = createSmallPartStock(/** @type {any} */ ({ db, HttpError: Fail, notifyQuietly, transaction: (fn) => fn() }));
  return { parts, sent };
}

test('edit below the minimum reports once', () => {
  const { parts, sent } = catalog();
  const { id } = parts.partSave(null, { name: 'Magnet', stock: '10', min: '5' });
  parts.partSave(id, { name: 'Magnet', stock: '3', min: '5' });
  parts.partSave(id, { name: 'Magnet', stock: '2', min: '5' });
  assert.equal(sent.length, 1);
  assert.match(sent[0], /^Magnet: noch 3 .*Mindestmenge 5/);
});

// ---------- part merge hint ----------
// The hint on "Zusammenführen …" names the direction the server merges in: the opened entry goes into the chosen one and
// disappears. Control: before, the hint said the opposite ("Doppelten Eintrag hierher übernehmen").

/**
 * Small parts page with a stand-in DOM: windows, API calls and button listeners are recorded.
 * @param {any[]} items parts the server lists
 * @returns {{ ctx: any, log: any[], windows: any[], clicks: Record<string, Function> }}
 */
function partsPage(items) {
  const log = /** @type {any[]} */ ([]), windows = /** @type {any[]} */ ([]);
  const clicks = /** @type {Record<string, Function>} */ ({});
  const ctx = loadScripts(['small-parts.js'], {
    /** Stand-in of the page: toast. */
    ROUTES: {}, iconHtml, vatTyped: Object, vatShowAll: Function.prototype, feat: Function.prototype, CALIB_MODAL_SWITCH_MS: 0, esc: String,
      /** Stand-ins of the page: number texts, toast. */
      fmtNum: String, numberText: (/** @type {any} */ v) => String(v ?? ''), toast: () => {},
    calibNormName: (/** @type {string} */ n) => n.toLowerCase(), setTimeout: (/** @type {Function} */ fn) => fn(),
    /** Stand-in of the page: close. */
    $: (/** @type {string} */ sel) => ({ close: () => {}, addEventListener: (/** @type {string} */ _t, /** @type {Function} */ fn) => { clicks[sel] = fn; } }),
    formOpenModal: (/** @type {any} */ o) => windows.push(o),
    /** Stand-in of the page: nothing overtakes the window here (two-device-windows-edge-test does that). */
    formChangesOvertaken: (/** @type {() => Promise<any>} */ send) => send(),
    /** Stand-in of the page: api. */
    api: async (/** @type {any[]} */ ...a) => { log.push(a); return a[0] === 'GET' ? { items } : { ...items[1], stock: 10 }; },
  });
  /** Stand-in of the page: renderSmallParts. */
  ctx.renderSmallParts = () => {}; // the page redraw after saving is not part of this test
  return { ctx, log, windows, clicks };
}

test('button hint and dialog agree with POST parts/<opened>/merge into <chosen>', async () => {
  const other = { id: 2, name: 'M3 Mutter', stock: 4, unit: 'Stk' }, opened = { id: 1, name: 'Mutter M3', stock: 6, unit: 'Stk' };
  const { ctx, log, windows, clicks } = partsPage([opened, other]);
  ctx.partsDialog(opened, []);
  assert.match(windows[0].body, /id="pt-merge" title="Diesen Eintrag in ein anderes Kleinteil übernehmen"/);
  clicks['#pt-merge']();
  await new Promise((r) => setImmediate(r));
  const merge = windows[1];
  assert.match(merge.body, /„Mutter M3“ verschwindet\./, 'the opened entry is the one that disappears');
  assert.match(merge.body, /<select name="into"><option value="">Kleinteil wählen<\/option><option value="2">/, 'only the other entries, none preselected');
  assert.doesNotMatch(merge.body, /<option value="1">/);
  await merge.onSubmit({ into: '2' });
  assert.equal(JSON.stringify(log.at(-1)), JSON.stringify(['POST', 'parts/1/merge', { into: 2 }]));
});

// ---------- back in stock link ----------
// „Wieder lieferbar“ counts every shop link of an entry, not only the first one: message and bot offers name the shop that has it
// again. Control: before, only the first link was looked at.

/** An entry whose second shop has it again; the first one stays sold out. */
const ENTRY = { kind: 'spool', manufacturer: 'Bambu', material: 'PLA', color: 'Rot', effective_price: 20, shop_available: 0, prev_available: 0,
  back_link: { host: 'second.example', price: 21 }, links: [], signal: 'none', hist_low: null };

test('bot offers list the entry as back in stock', () => {
  const bot = createBotWorkshopCommands({ data: { shopping: () => [ENTRY] } });
  assert.match(bot.cmdOffers(), /wieder lieferbar/);
});

// ---------- the taken-over line remembers its entry ----------
/** The lines "Alles in den Wareneingang übernehmen" makes from the entries. */
function takenOver(entries) {
  /** Stubs of the page. */
  const box = vm.createContext({ iconHtml, vatTyped: Object, goodsReceiptDraft: { items: [{}] }, goodsReceiptSaveDraft() {}, toast() {}, location: {},
    goodsReceiptNewSpoolLine: () => ({ kind: 'spool' }), goodsReceiptNewExpenseLine: () => ({ kind: 'expense' }) });
  vm.runInContext(`${piece('shopping-list.js', 'function shoppingListShoppingToReceipt', '\n}\n')}globalThis.run = shoppingListShoppingToReceipt;`, box);
  box.run(entries);
  return JSON.parse(JSON.stringify(box.goodsReceiptDraft.items));
}
/** Shopping list in memory with the booking's reconciliation. */
function listInDb(...entries) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE shopping (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, manufacturer TEXT, material TEXT, color TEXT, '
    + 'description TEXT, qty INTEGER, wish INTEGER, group_id INTEGER)');
  const add = db.prepare('INSERT INTO shopping (kind, manufacturer, material, color, description, qty, wish, group_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const e of entries) add.run(e.kind || 'spool', e.manufacturer || null, e.material || null, e.color || null, e.description || null, e.qty || 1, e.wish || 0, null);
  /** Test helper all. */
  const all = () => db.prepare('SELECT * FROM shopping ORDER BY id').all().map((r) => ({ ...r }));
  const { tickShopping } = createTablesCreate(/** @type {any} */ ({ db, parseNumber: Number }));
  return { all, tickShopping, left: () => all().map((r) => `${r.id}:${r.qty}`).join(' ') };
}

test('an entry without manufacturer is struck after booking, although the manufacturer was added', () => {
  const z = listInDb({ material: 'PETG' }, { material: 'ASA', qty: 2 });
  const lines = takenOver(z.all()).map((l) => ({ ...l, manufacturer: 'Sunlu', color: 'Rot' }));
  assert.equal(z.tickShopping(lines), 2);
  assert.equal(z.left(), '');
});

test('two similar entries: booking strikes exactly the one the line came from; part quantity only that much', () => {
  const z = listInDb({ material: 'PETG', qty: 3 }, { material: 'PETG', qty: 3 });
  const [, second] = takenOver(z.all());
  assert.equal(z.tickShopping([{ ...second, manufacturer: 'Sunlu', qty: '1' }]), 1);
  assert.equal(z.left(), '1:3 2:2');
});

test('accessory entry: struck by its id, although the description was changed', () => {
  const z = listInDb({ kind: 'other', description: 'Kleber' });
  assert.equal(z.tickShopping(takenOver(z.all()).map((l) => ({ ...l, description: 'Klebestift 40 g' }))), 1);
  assert.equal(z.left(), '');
});

test('without the id, or with the entry gone, the old comparison stays; more than the entry asks for strikes the next one', () => {
  const variety = { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot' };
  const z = listInDb(variety, variety);
  assert.equal(z.tickShopping([{ kind: 'spool', ...variety, qty: 1 }]), 1);
  assert.equal(z.left(), '2:1');
  assert.equal(z.tickShopping([{ kind: 'spool', ...variety, qty: 1, shopping_id: 1 }]), 1);
  assert.equal(z.left(), '');
  const more = listInDb(variety, variety);
  assert.equal(more.tickShopping([{ kind: 'spool', ...variety, qty: 2, shopping_id: 2 }]), 2);
  assert.equal(more.left(), '');
});

test('an entry moved to the wish list stays', () => {
  const z = listInDb({ material: 'PETG', wish: 1 });
  assert.equal(z.tickShopping([{ kind: 'spool', manufacturer: 'Sunlu', material: 'PETG', qty: 1, shopping_id: 1 }]), 0);
  assert.equal(z.left(), '1:1');
});

test('the accessory form offers no refill, the filament form does', () => {
  const box = vm.createContext({ iconHtml, purchaseShopGroups: [], PURCHASE_PRIO_OPTS: {}, ENTRY_PACK_FIELDS: [], feat: Function.prototype });
  vm.runInContext(piece('purchase-entry.js', 'function entryFormFields', '\n}\n') + 'globalThis.fields = entryFormFields;', box);
  /** Test helper keys. */
  const keys = (spool) => [...box.fields(spool)].map((f) => f.k);
  assert.ok(keys(true).includes('refill'));
  assert.ok(!keys(false).includes('refill'));
});

// source guard: the window title is a text; the message function is run in vm
test('after pasting: „Preise laden“ only with links, the window of a new folder is a purchase project', () => {
  const box = vm.createContext({ iconHtml, purchasePartsWord: (n) => `${n} Teile` });
  const line = sourcePrice('purchase.js').split('\n').find((l) => l.startsWith('const purchasePastedText'));
  vm.runInContext(line.replace('const ', 'var '), box);
  assert.equal(box.purchasePastedText(2, 'Kleber\nSchrauben'), '2 Teile eingefügt');
  assert.equal(box.purchasePastedText(2, 'Kleber https://shop.example/kleber\nSchrauben'), '2 Teile eingefügt, Preise laden');
  assert.match(sourcePrice('purchase.js'), /title: isNew \? 'Neues Einkaufsprojekt'/);
});

test('an empty purchase project has no line of stars above it', () => {
  const box = vm.createContext({ iconHtml, PURCHASE_PRIO_LEVELS: [3], PURCHASE_PRIO: { 3: 'Normal' }, shoppingListShopPrioOf: () => 3, shoppingListShopByName: () => 0,
    shoppingListRowsMark: () => '', shoppingListShopGroupCardHtml: (g) => `<card ${g.name}>` });
  vm.runInContext(`${piece('shopping-list.js', 'function shoppingListShopLevelsHtml', '\n}\n')}globalThis.f = shoppingListShopLevelsHtml;`, box);
  /** Test helper ctx. */
  const ctx = (items) => ({ items, shownGroups: [{ id: 1, name: 'Leer' }], groupOf: (i) => i.group_id });
  assert.doesNotMatch(box.f(ctx([])), /★|Posten/);
  assert.match(box.f(ctx([])), /<card Leer>/);
  assert.match(box.f(ctx([{ group_id: 1 }])), /★★★ Normal<\/span><span>1 Posten/);
});

test('last price of an accessory: price per piece and only the same name', () => {
  const db = /** @type {any} */ (new DatabaseSync(':memory:'));
  db.function('local_offset', () => '+0 minutes');
  setupSchema(db);
  const add = db.prepare('INSERT INTO expenses (date, category, description, price, pack_qty) VALUES (?, ?, ?, ?, ?)');
  add.run('2026-01-01', 'Zubehör', 'Duese X (4 Stück)', 12, 4);
  add.run('2026-02-01', 'Zubehör', 'Duese XL', 40, 1); // only contains the name: another item
  add.run('2026-01-05', 'Zubehör', 'm3 mutter (10 Stück)', 0.4, 1);
  db.exec("UPDATE expenses SET created_at = '2026-11-26 10:00:00' WHERE description LIKE 'm3%'"); // before the pieces were stored
  add.run('2026-03-01', 'Zubehör', 'M3 Schrauben (100 Stück)', 12, 1); // today one pack whose name says 100
  const shop = db.prepare("INSERT INTO shopping (kind, description, qty, price) VALUES ('other', ?, 1, ?)");
  shop.run('duese x', 3);
  shop.run('M3 Mutter', 0.04);
  shop.run('M3 Schrauben (100 Stück)', 12);
  const core = /** @type {any} */ ({ db, round2: (n) => Math.round(n * 100) / 100, linkNo: () => 0, getSettings: () => ({}), safeJson: (_, d) => d, late: {} });
  createPriceHistory(core);
  createShoppingList(core);
  const rows = Object.fromEntries(core.listShopping().map((r) => [r.description, r]));
  assert.deepEqual([rows['duese x'].last_price, rows['duese x'].signal], [3, 'green']);
  assert.deepEqual([rows['M3 Mutter'].last_price, rows['M3 Mutter'].signal], [0.04, 'green']);
  assert.equal(rows['M3 Schrauben (100 Stück)'].last_price, 12, 'a count in the name is not a piece count');
});

test('shop sum and take-over use packs and pack price, not the rounded price per roll (check run 18)', () => {
  const rows = vm.createContext({ iconHtml });
  vm.runInContext([helper('const shoppingListLineTotal', '\n'), piece('shopping-list.js', 'function shoppingListShopShippingRows', '\n}\n'),
    'const PRICE_EPSILON = 0.001; globalThis.f = shoppingListShopShippingRows;'].join('\n'), rows);
  const set = { qty: 3, effective_price: 3.33, line_total: 10, buy_qty: 4, set_size: 4, best_host: 'shop.example', best_ship_cost: 4.9, best_free_from: 10, links: [] };
  const [group] = Object.values(JSON.parse(JSON.stringify(rows.f([set]))));
  assert.equal(group.sub, 10, 'free shipping is reached with the pack price');
  const [line] = takenOver([{ ...set, id: 1, kind: 'spool' }]);
  assert.deepEqual([line.qty, line.price, line.price_mode], [4, '10', 'total']);
  const [single] = takenOver([{ id: 2, kind: 'other', qty: 3, set_size: 1, buy_qty: 3, effective_price: 9.99, line_total: 29.97 }]);
  assert.deepEqual([single.qty, single.price, single.price_mode], [3, '9,99', undefined]);
});

// ---------- „Alles in den Wareneingang“ a second time ----------
test('a second take-over adds no line twice and keeps what the user changed in the draft', () => {
  const said = [];
  /** The goods receipt with an empty first line. */
  const page = loadScripts([], { goodsReceiptDraft: { items: [{ material: '', manufacturer: '' }] }, goodsReceiptSaveDraft: () => { },
    /** Fresh lines as the goods receipt makes them. */
    goodsReceiptNewSpoolLine: () => ({ kind: 'spool', qty: 1 }), goodsReceiptNewExpenseLine: () => ({ kind: 'expense', qty: 1 }),
    toast: (m) => said.push(m), location: {} });
  vm.runInContext(cut(source('shopping-list.js'), 'function shoppingListShoppingToReceipt'), page);
  const entries = [{ id: 1, kind: 'spool', material: 'PLA', qty: 2, effective_price: 20 }, { id: 2, kind: 'accessory', description: 'Kleber', qty: 1 }];
  page.shoppingListShoppingToReceipt(entries);
  Object.assign(page.goodsReceiptDraft.items[0], { price: '17,49', qty: 3 });
  page.shoppingListShoppingToReceipt([...entries, { id: 3, kind: 'spool', material: 'PETG', qty: 1 }]);
  assert.equal(JSON.stringify(page.goodsReceiptDraft.items.map((l) => [l.shopping_id, l.qty, l.price])), JSON.stringify([[1, 3, '17,49'], [2, 1, ''], [3, 1, '']]));
  assert.match(said.at(-1), /^1 Posten zum Einbuchen übernommen · 2 schon dort$/);
  page.shoppingListShoppingToReceipt(entries);
  assert.equal(page.goodsReceiptDraft.items.length, 3);
  assert.equal(said.at(-1), 'Alles steht schon zum Einbuchen da');
});

test('a typed shop link shows one spool per pack; a size the user typed stays; the old link brings the old size back', () => {
  /** A field that reports typing. @param {string} value */
  const field = (value) => ({ value, defaultValue: value, dataset: {}, heard: [], addEventListener(_t, f) { this.heard.push(f); },
    /** The user types. */
    type(text) { this.value = text; this.heard.forEach((f) => f()); } });
  const fields = { url: field('https://shop.example/4er'), pack_qty: field('4'), url2: field(''), pack_qty2: field('1') };
  const box = vm.createContext({ iconHtml, $: (selector) => fields[/name=(\w+)/.exec(selector)[1]] });
  vm.runInContext(piece('purchase-entry.js', 'const ENTRY_LINK_PACKS', ';\n') + piece('purchase-entry.js', 'function entryWirePacks', '\n}\n') + 'entryWirePacks();', box);
  fields.url.type('https://shop.example/single');
  assert.equal(fields.pack_qty.value, '1');
  fields.url.type('https://shop.example/4er');
  assert.equal(fields.pack_qty.value, '4');
  fields.pack_qty.type('3');
  fields.url.type('https://shop.example/3er');
  assert.equal(fields.pack_qty.value, '3');
});
