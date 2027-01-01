// What a first-time user could not read off the screen: the number in the circle of the stock list, and where "Drucker gespeichert" stands.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';

test('the circle with a number says what it counts, also to a screen reader', () => {
  const ctx = vm.createContext({
    stockSortKeyOf: () => 'k', listGroupIdOf: () => 'g', stockOnlyState: () => false, stockTrafficLightClass: () => 'amp-ok',
    counted: (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many) => `${n} ${n === 1 ? one : many}`,
  });
  vm.runInContext(cut(source('stock-list.js'), 'function listGroupCountHtml'), ctx);
  const html = ctx.listGroupCountHtml([{ status: 'new' }], false, null, { presentCount: new Map([['0\u0001k', 3]]), exact: [], filtered: false });
  assert.match(html, /title="3 Rollen im Lager" role="img" aria-label="3 Rollen im Lager">3</);
});

test('"Drucker gespeichert" stands above the buttons, not below all of them', () => {
  let where = '';
  /** The row of buttons. */
  const row = { insertAdjacentHTML: (/** @type {string} */ position) => { where = position; } };
  const form = { querySelector: (/** @type {string} */ s) => (s === '.shortcut' ? null : { closest: () => row }) };
  const ctx = vm.createContext({ authShortcutStep: () => 'printer' });
  vm.runInContext(cut(source('setup.js'), 'function authShortcutToPrinter'), ctx);
  ctx.authShortcutToPrinter(form);
  assert.equal(where, 'beforebegin');
});
