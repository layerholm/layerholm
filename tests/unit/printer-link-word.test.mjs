// A printer that was never set up is not "not connected": every page says it with the same words (printerLinkWord in public/printer-help.js)
// and the workshop tablet does not count it as trouble.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';
import { glanceSources } from '../../layerholm/lib/guests/friends.js';

const WORD = /^const printerLinkWord = .*$/m.exec(source('printer-help.js'))?.[0] ?? '';
/** The named functions and one-line constants of a page script beside printerLinkWord. @param {string} file @param {string[]} names @returns {any} */
function load(file, names) {
  const text = source(file);
  const parts = names.map((n) => (text.includes(`function ${n}(`) ? cut(text, `function ${n}(`)
    : new RegExp(`^const ${n} = [\\s\\S]*?;\\r?$`, 'm').exec(text)?.[0].replace(/^const /, 'var ')));
  const ctx = vm.createContext({ esc: String, errorText: String, printerHmsVisible: () => [], plural: () => '', printerLvLastMessageHtml: () => '' });
  vm.runInContext([WORD.replace(/^const /, 'var '), ...parts].join('\n'), ctx);
  return ctx;
}
const never = { ready: false, connected: false }, gone = { ready: true, connected: false };

test('workshop tablet: never set up is no trouble, a lost connection is', () => {
  const page = load('workshop-tablet.js', ['tabletLinkText', 'tabletTroubles']);
  assert.equal(page.tabletTroubles(never, null).length, 0);
  assert.equal(page.tabletTroubles(gone, null).join(), 'nicht verbunden');
  assert.equal(page.tabletLinkText(never), 'nicht eingerichtet');
});

test('dashboard, wall display and printer page use the same words', () => {
  const glance = load('glance.js', ['glanceLink', 'glanceState']);
  assert.equal(glance.glanceState(never), 'Nicht eingerichtet');
  assert.equal(glance.glanceState(gone), 'Nicht verbunden');
  assert.equal(load('wall-display.js', ['wallState']).wallState(never, null).label, 'nicht eingerichtet');
  const card = load('printer.js', ['printerStatusHtml']);
  assert.match(card.printerStatusHtml({ configured: false, enabled: false, error: 'Es fehlt noch: Adresse' }), /● nicht eingerichtet\. Es fehlt noch: Adresse/);
});

test('the server tells the pages which printer is set up', () => {
  const core = { printersOverview: () => [{ id: 1, name: 'A', connected: false, ready: false }], runtimes: new Map() };
  assert.equal(glanceSources(/** @type {any} */ (core)).printers()[0].ready, false);
});
