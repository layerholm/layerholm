// Unit test of the USB scanner receiver (public/usb-scanner.js) and its effect in goods receipt (public/goods-receipt.js) in node:vm.
// The handheld scanner presents itself as a keyboard: type the code, Enter. It is recognised by its speed (gap per character, minimum length) –
// human typing must never count as a scan, and a scan must not end up as text in a field.
// Usage: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';
import { parseQrLink } from '../../layerholm/lib/util/qr-link.js';

/**
 * Source text of a mock environment (text file next to the test).
 * @param {string} file
 * @returns {string}
 */
function stub(file) { return fs.readFileSync(new URL(file, import.meta.url), 'utf8'); }

/**
 * Mock "key pressed" event with the parts the scanner receiver uses.
 * @param {string} key
 * @param {number} time
 * @param {any} target
 * @param {Record<string, any>} [more] additional fields, e.g. ctrlKey
 * @returns {any}
 */
function keysEvent(key, time, target, more = {}) {
  const ev = { key, timeStamp: time, target: target, defaultPrevented: false, ...more, preventDefault: prevent, stopPropagation: prevent };
  return ev;
}
/** Mock for preventDefault and stopPropagation: only records that it was prevented. */
function prevent() { /** @type {any} */ (this).defaultPrevented = true; }
/**
 * Mock document that remembers its listeners by event type.
 * @param {Record<string, Function[]>} listener
 */
function documentWith(listener) {
  /**
   * Remember listeners.
   * @param {string} type
   * @param {Function} fn
   */
  function remember(type, fn) { (listener[type] ||= []).push(fn); }
  return { addEventListener: remember };
}
/** Wait briefly until the scan queue is done. */
function waitShort() { return new Promise((r) => setTimeout(r, 10)); }
/**
 * Line items of the mock draft in goods receipt.
 * @param {vm.Context} ctx
 * @returns {any[]}
 */
function positions(ctx) { return vm.runInContext('goodsReceiptDraft.items', ctx); }
/**
 * Keyboard mock: presses keys like the browser and types strings with a fixed gap.
 * @param {Record<string, Function[]>} listener
 */
function keyboard(listener) {
  /**
   * Press one key: call listeners, then (if not prevented) write the character into the field.
   * @param {string} key
   * @param {number} time
   * @param {any} [target]
   */
  function keyEvent(key, time, target = { tagName: 'BODY' }) {
    const ev = keysEvent(key, time, target);
    for (const f of listener.keydown || []) f(ev);
    if (!ev.defaultPrevented && key.length === 1 && 'value' in target) target.value += key;
    return ev;
  }
  return keyEvent;
}
/**
 * Type a string with ms gap, then Enter after ms.
 * @param {Function} key
 * @param {string} text
 * @param {number} ms
 * @param {any} [target]
 * @param {number} [t0]
 */
function tapWith(key, text, ms, target, t0 = 1000) {
  let t = t0;
  for (const z of text) { key(z, t, target); t += ms; }
  return key('Enter', t, target);
}

/**
 * Load usb-scanner.js in a mock browser.
 * @param {{ an?: boolean, hash?: string, varieties?: Record<string, any> }} [opt]
 */
function start({ an = true, hash = '#stock', varieties = {} } = {}) {
  /** @type {Record<string, Function[]>} */
  const listener = {};
  /** @type {any[]} */
  const log = [];
  const doc = documentWith(listener);
  const ctx = vm.createContext({ console, setTimeout, Promise, window: doc, document: doc, location: { hash }, parseQrLink, __log: log, __opt: { an, varieties } });
  vm.runInContext(stub('usb-scanner-stubs.txt'), ctx);
  vm.runInContext(fs.readFileSync(new URL('../../layerholm/public/usb-scanner.js', import.meta.url), 'utf8'), ctx);
  vm.runInContext('usbscanWire();', ctx);
  const key = keyboard(listener);
  return { ctx, log, listeners: listener, keyHandle: key, typeKeys: tapWith.bind(null, key), settle: waitShort };
}
/**
 * All entries of one kind in the log.
 * @param {any[]} log
 * @param {string} kind
 */
function from(log, kind) { return log.filter((e) => e[0] === kind).map((e) => e[1]); }

test('schnelle Zeichenfolge mit Enter ist ein Scan, auch ohne Fokus in einem Feld', async () => {
  const s = start({ hash: '#goods-receipt' });
  const enter = s.typeKeys('6977252427203', 8);
  await s.settle();
  assert.deepEqual(from(s.log, 'receipt'), ['6977252427203']);
  assert.ok(enter.defaultPrevented, 'Enter wird verschluckt (kein Absenden eines Formulars)');
});

test('alle echten Codes des Inhabers werden erkannt, auch der alphanumerische', async () => {
  for (const code of ['6977252427203', '6977252429108', '6937285502667', '03360603A']) {
    const s = start({ hash: '#goods-receipt' });
    s.typeKeys(code, 10);
    await s.settle();
    assert.deepEqual(from(s.log, 'receipt'), [code], code);
  }
});

test('langsames Tippen ist nie ein Scan', async () => {
  for (const ms of [60, 120, 250]) {
    const s = start({ hash: '#goods-receipt' });
    s.typeKeys('6977252427203', ms);
    await s.settle();
    assert.deepEqual(s.log.filter((e) => e[0] !== 'toast'), [], `Abstand ${ms} ms`);
  }
});

test('zu kurze schnelle Folge (unter der Mindestlänge) ist kein Scan', async () => {
  const s = start({ hash: '#goods-receipt' });
  s.typeKeys('12345', 5); // 5 characters
  await s.settle();
  assert.deepEqual(s.log, []);
});

test('Pause mitten in der Folge: nur der schnelle Rest zählt, und der ist zu kurz', async () => {
  const s = start({ hash: '#goods-receipt' });
  for (const [i, z] of [...'abcd'].entries()) s.keyHandle(z, 1000 + i * 5);
  s.typeKeys('efgh', 5, undefined, 2000); // 4 characters after the pause
  await s.settle();
  assert.deepEqual(s.log, []);
});

test('Scan im Textfeld landet nicht als Text; vorher Getipptes bleibt', async () => {
  const s = start({ hash: '#goods-receipt' });
  const field = { tagName: 'INPUT', type: 'text', value: 'Sunlu', dataset: {} };
  const enter = s.typeKeys('03360603A', 8, field);
  await s.settle();
  assert.equal(field.value, 'Sunlu', 'Feldinhalt wie vor dem Scan');
  assert.ok(enter.defaultPrevented);
  assert.deepEqual(from(s.log, 'receipt'), ['03360603A']);
});

test('menschliches Tippen im Textfeld bleibt Text und löst nichts aus', async () => {
  const s = start({ hash: '#goods-receipt' });
  const field = { tagName: 'INPUT', type: 'text', value: '', dataset: {} };
  const enter = s.typeKeys('Sunlu PETG', 140, field);
  await s.settle();
  assert.equal(field.value, 'Sunlu PETG');
  assert.equal(enter.defaultPrevented, false, 'Enter geht normal an das Formular');
  assert.deepEqual(s.log, []);
});

test('ausdrücklich dafür gedachtes Feld (data-usbscan) behält den Scan als Text und Enter', async () => {
  const s = start({ hash: '#stocktaking' });
  const field = { tagName: 'INPUT', type: 'text', value: '', dataset: { usbscan: '' } };
  const enter = s.typeKeys('6977252427203', 8, field);
  await s.settle();
  assert.equal(field.value, '6977252427203');
  assert.equal(enter.defaultPrevented, false);
  assert.deepEqual(s.log, []);
});

test('Funktion „USB-Scanner“ aus: nichts wird abgefangen', async () => {
  const s = start({ an: false, hash: '#goods-receipt' });
  const field = { tagName: 'INPUT', type: 'text', value: '', dataset: {} };
  const enter = s.typeKeys('6977252427203', 8, field);
  await s.settle();
  assert.equal(field.value, '6977252427203');
  assert.equal(enter.defaultPrevented, false);
  assert.deepEqual(s.log, []);
});

test('Tasten mit Strg/Alt/Meta zählen nicht zum Code', async () => {
  const s = start({ hash: '#goods-receipt' });
  let t = 1000;
  for (const z of '6977252427203') {
    const ev = keysEvent(z, t, { tagName: 'BODY' }, { ctrlKey: true });
    for (const f of s.listeners.keydown || []) f(ev);
    t += 5;
  }
  for (const f of s.listeners.keydown || []) f(keysEvent('Enter', t, { tagName: 'BODY' }));
  await s.settle();
  assert.deepEqual(s.log, []);
});

test('je Seite: Wareneingang, Inventur, sonst Lager; Layerholm-Link öffnet die Seite', async () => {
  const variety = { manufacturer: 'Sunlu', material: 'PETG', color: 'Schwarz' };
  const stock = start({ hash: '#stock', varieties: { 6977252427203: variety } });
  stock.typeKeys('6977252427203', 8); await stock.settle();
  assert.deepEqual(from(stock.log, 'variety-lookup'), ['6977252427203']);
  assert.deepEqual(from(stock.log, 'show-stock'), ['Schwarz']);
  assert.ok(from(stock.log, 'toast').some((m) => m.includes('6977252427203')), 'Hinweis nennt den gelesenen Code');

  const inv = start({ hash: '#stocktaking' });
  vm.runInContext('invOnCode = (r) => { globalThis.__inv = r; };', inv.ctx);
  inv.typeKeys('6937285502667', 8); await inv.settle();
  assert.equal(vm.runInContext('JSON.stringify(globalThis.__inv)', inv.ctx), JSON.stringify({ kind: 'ean', value: '6937285502667' }));

  const link = start({ hash: '#stock' });
  link.typeKeys('http://werkstatt.local/S/42', 8); await link.settle();
  assert.deepEqual(from(link.log, 'open'), ['http://werkstatt.local/S/42']);
  assert.deepEqual(from(link.log, 'variety-lookup'), []);
});

test('Scans hintereinander laufen nacheinander, keiner geht verloren', async () => {
  const s = start({ hash: '#goods-receipt' });
  s.typeKeys('6977252427203', 8, undefined, 1000);
  s.typeKeys('6977252429108', 8, undefined, 1500);
  await s.settle();
  assert.deepEqual(from(s.log, 'receipt'), ['6977252427203', '6977252429108']);
});

// ---- Goods receipt: variety for the code → create line item, second scan quantity +1
/**
 * Load the goods receipt functions of the scanner with a mock draft.
 * @param {Record<string, any>} varieties Code → variety (null = unknown, cancel in the dialog)
 */
function inboxStart(varieties) {
  const text = source('goods-receipt.js');
  const code = ['async function goodsReceiptScanCode', 'function goodsReceiptAddScannedSort',
    'function goodsReceiptEmptySpoolLine'].map((a) => cut(text, a)).join(String.fromCharCode(10));
  /** @type {any[]} */
  const log = [];
  const ctx = vm.createContext({ console, __log: log, __varieties: varieties });
  vm.runInContext(stub('usb-scanner-inbox-stubs.txt'), ctx);
  vm.runInContext(code, ctx);
  return { ctx, log, items: positions.bind(null, ctx) };
}

test('Wareneingang: erster Scan füllt die leere Startposition, zweiter Scan zählt hoch', async () => {
  const variety = { manufacturer: 'Sunlu', material: 'PETG', color: 'Schwarz' };
  const e = inboxStart({ 6977252427203: variety });
  await vm.runInContext('goodsReceiptScanCode("6977252427203")', e.ctx);
  assert.equal(e.items().length, 1, 'keine zusätzliche leere Zeile');
  assert.equal(JSON.stringify([e.items()[0].manufacturer, e.items()[0].material, e.items()[0].color, e.items()[0].qty]), JSON.stringify(['Sunlu', 'PETG', 'Schwarz', 1]));
  await vm.runInContext('goodsReceiptScanCode("6977252427203")', e.ctx);
  assert.equal(e.items().length, 1);
  assert.equal(e.items()[0].qty, 2, 'zweiter Scan derselben Sorte: Menge +1');
  assert.ok(e.log.some((m) => m.includes('6977252427203') && m.includes('2')), 'Hinweis nennt Code und neue Menge');
});

test('Wareneingang: andere Sorte wird eine neue Position; unbekannt und abgebrochen ändert nichts', async () => {
  const e = inboxStart({ A: { manufacturer: 'Sunlu', material: 'PETG', color: 'Schwarz' }, B: { manufacturer: 'Elegoo', material: 'PLA', color: 'Weiß' } });
  await vm.runInContext('goodsReceiptScanCode("A")', e.ctx);
  await vm.runInContext('goodsReceiptScanCode("B")', e.ctx);
  assert.equal(e.items().length, 2);
  assert.equal(e.items()[1].color, 'Weiß');
  await vm.runInContext('goodsReceiptScanCode("unbekannt")', e.ctx);
  assert.equal(e.items().length, 2);
  assert.equal(JSON.stringify(e.items().map((/** @type {any} */ i) => i.qty)), '[1,1]');
});
