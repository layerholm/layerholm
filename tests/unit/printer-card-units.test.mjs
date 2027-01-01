// The app creates the units a printer reports only after saving: the card picks them up without drawing the page again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';

/** A page with one printer card whose list holds `shown` units, while the server knows `stored`. @param {number} shown @param {object[]} stored */
async function refresh(shown, stored) {
  const done = { listed: null, head: '' };
  /** Stands for the wiring the test does not look at. */
  const nothing = () => {};
  /** The list in the card. */
  const old = { isConnected: true, replaceWith: (/** @type {object} */ list) => { done.listed = list; } };
  /** The head line of the card. */
  const head = { set outerHTML(/** @type {string} */ html) { done.head = html; } };
  const parts = { '.sub-count': { textContent: String(shown) }, 'summary span': { textContent: 'AMS' } };
  const ctx = vm.createContext({
    /** The page. */
    $: (/** @type {string} */ s) => (s.startsWith('details.prn-ams') ? old : s.startsWith('details[data-prnfold') ? head : parts[s]),
    /** The server. */
    api: async (/** @type {string} */ _method, /** @type {string} */ path) => (path === 'ams_units' ? stored : [{ id: 1, active: 1 }]),
    /** The box the new list is built in. */
    document: { createElement: () => ({ set innerHTML(/** @type {string} */ html) { this.firstElementChild = { html }; } }) },
    prnSetMainId: () => 1, prnSetUnitPrinter: (/** @type {any} */ u) => u.printer_id,
    prnSetAmsListHtml: (/** @type {object[]} */ own) => `${own.length} units`, prnSetFoldHeadHtml: (/** @type {object} */ _p, /** @type {object[]} */ own) => `head ${own.length}`,
    prnSetWireUnits: nothing, purchaseReceiptWireCopy: nothing, repWireButtons: nothing, renderSettings: nothing,
  });
  vm.runInContext(cut(source('settings-printer.js'), 'async function prnSetRefreshUnits'), ctx);
  await ctx.prnSetRefreshUnits(1);
  return done;
}

test('a unit the printer reported appears in the card and in its head line', async () => {
  const done = await refresh(0, [{ id: 5, printer_id: 1 }, { id: 6, printer_id: 2 }]);
  assert.deepEqual(done.listed, { html: '1 units' });
  assert.equal(done.head, 'head 1');
});

test('nothing new: the card stays as it is', async () => {
  assert.equal((await refresh(1, [{ id: 5, printer_id: 1 }])).listed, null);
});
