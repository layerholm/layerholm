// Hide printer messages (HMS): ✕ per message, remembered per printer and code; if the message returns it is shown again (owner request, round 3).
// The functions are loaded from the source of printer.js and ams-graphic.js (public/*.js are not modules).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

const dr = source('printer.js'), ams = source('ams-graphic.js');
const NEW_LINE = String.fromCharCode(10);

/**
 * New environment with a device-storage stub.
 * @param {{ an?: boolean, viewOnly?: boolean }} [opt] an: feature “hide_hms” enabled
 * @returns {{ f: any, storage: Map<string, string> }}
 */
function environment({ an = true, viewOnly: onlyView = false } = {}) {
  const storage = new Map();
  const k = {
    esc: (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`),
    feat: (n) => (n === 'hide_hms' ? an : n === 'error_help'),
    viewerOnly: () => onlyView,
    store: { get: (key, def) => (storage.has(key) ? JSON.parse(storage.get(key)) : def), set: (key, v) => storage.set(key, JSON.stringify(v)) },
    printerHmsCodeHtml: (c) => c, lvHmsHelpLink: () => '',
  };
  const names = ['printerHmsHideRead', 'printerHmsVisible', 'printerHmsHideHtml', 'printerHmsHtml', 'printerHmsRowHtml', 'printerHmsOwnHtml'];
  const constants = [/^const PRINTER_HMS_HIDE_KEY = .*;$/m, /^const printerHmsHead = .*;$/m].map((re) => dr.match(re)[0]);
  const code = [source('legacy/old-names.js'), ...constants, ...names.map((n) => cut(dr, `function ${n}`)), cut(ams, 'function lvHmsHtml'),
    'this.f = { printerHmsVisible, printerHmsHideHtml, printerHmsHtml, lvHmsHtml };'].join(NEW_LINE);
  vm.runInNewContext(code, k);
  return { f: k.f, storage: storage };
}
/**
 * Live state of a connected printer with messages.
 * @param {number} id printer
 * @param {string[]} codes message codes
 * @returns {any}
 */
function live(id, codes) {
  return { printer: { id }, status: 'connected', hms_info: codes.map((code) => ({ code })) };
}

test('ohne Ausblenden zeigt jede Meldung ein ✕ mit aria-label (Kasten und AMS-Seite)', () => {
  const { f } = environment();
  const l = live(1, ['0500_0600_0002_0005', '0700_1000_0001_0001']);
  for (const html of [f.printerHmsHtml(l), f.lvHmsHtml(l)]) {
    assert.equal((html.match(/data-hms-off=/g) || []).length, 2, html);
    assert.match(html, /aria-label="Meldung 0500_0600_0002_0005 ausblenden"/);
  }
});

test('ausgeblendeter Code verschwindet nur für diesen Drucker', () => {
  const { f, storage: storage } = environment();
  storage.set('hmsOff', JSON.stringify({ 1: ['0500_0600_0002_0005'] }));
  const l1 = live(1, ['0500_0600_0002_0005', '0700_1000_0001_0001']);
  assert.deepEqual(f.printerHmsVisible(l1, l1.hms_info).map((h) => h.code), ['0700_1000_0001_0001']);
  const l2 = live(2, ['0500_0600_0002_0005']);
  assert.equal(f.printerHmsVisible(l2, l2.hms_info).length, 1, 'anderer Drucker zeigt den Code weiter');
  assert.match(f.printerHmsHtml(l1), /1 Meldung vom Drucker/);
});

test('verschwinden alle, verschwindet auch der Kasten', () => {
  const { f, storage: storage } = environment();
  storage.set('hmsOff', JSON.stringify({ 1: ['A'] }));
  assert.equal(f.printerHmsHtml(live(1, ['A'])), '');
  assert.equal(f.lvHmsHtml(live(1, ['A'])), '');
});

test('kommt die Meldung neu (war zwischendurch weg), erscheint sie wieder', () => {
  const { f, storage: storage } = environment();
  storage.set('hmsOff', JSON.stringify({ 1: ['A', 'B'] }));
  const l = live(1, ['B']);
  assert.equal(f.printerHmsVisible(l, l.hms_info).length, 0, 'B bleibt ausgeblendet');
  assert.deepEqual(JSON.parse(storage.get('hmsOff')), { 1: ['B'] }, 'A ist weg, also vergessen');
  const fresh = live(1, ['A', 'B']);
  assert.deepEqual(f.printerHmsVisible(fresh, fresh.hms_info).map((h) => h.code), ['A']);
});

test('Gegenprobe: Funktion aus – alles sichtbar, kein ✕, nichts gelöscht', () => {
  const { f, storage: storage } = environment({ an: false });
  storage.set('hmsOff', JSON.stringify({ 1: ['A'] }));
  const l = live(1, ['A']);
  assert.equal(f.printerHmsVisible(l, l.hms_info).length, 1);
  assert.doesNotMatch(f.printerHmsHtml(l), /data-hms-off/);
  assert.doesNotMatch(f.lvHmsHtml(l), /data-hms-off/);
});

test('Gegenprobe: verbundener Drucker ohne Meldungsliste löscht nichts, getrennter Drucker auch nicht', () => {
  const { f, storage: storage } = environment();
  storage.set('hmsOff', JSON.stringify({ 1: ['A'] }));
  f.printerHmsVisible({ printer: { id: 1 }, status: 'disconnected' }, []);
  assert.deepEqual(JSON.parse(storage.get('hmsOff')), { 1: ['A'] });
});

test('kaputter Speicher stört nicht', () => {
  const { f, storage: storage } = environment();
  storage.set('hmsOff', JSON.stringify([1, 2]));
  const l = live(1, ['A']);
  assert.equal(f.printerHmsVisible(l, l.hms_info).length, 1);
});
