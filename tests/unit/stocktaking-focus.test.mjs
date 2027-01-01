// Stocktaking at the PC: the cursor goes to the number field after opening, typing or scanning, not after a click in the list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const CODE = fs.readFileSync(new URL('../../layerholm/public/stocktaking.js', import.meta.url), 'utf8');
/** The source of one function. @param {string} name */
const cut = (name) => CODE.match(new RegExp(`^(?:async )?function ${name}\\([\\s\\S]*?^}`, 'm'))[0];

test('a redraw takes the cursor to the field only when the entry came from the field or a scanner', () => {
  let focused = 0;
  /** Every element of the page. */
  const element = {
    /** Not needed. */
    addEventListener() {},
    /** Count. */
    focus() { focused++; },
  };
  /** A computer with a mouse. */
  const matchMedia = () => ({ matches: true });
  /** Does nothing. */
  const nothing = () => {};
  /** Every selector finds the same element. */
  const find = () => element;
  const page = vm.createContext({ $: find, window: { matchMedia }, invWireRows: nothing, lockedClick: nothing });
  vm.runInContext(`${cut('invWireCheck')}\n${cut('invFocusCodeField')}`, page);
  /** Stocktaking without a location. */
  const isNone = () => true;
  page.ctx = { inv: { found: [] }, toField: true, isNone };
  vm.runInContext('invWireCheck(ctx, [], [])', page);
  vm.runInContext('invWireCheck(ctx, [], [])', page);
  assert.equal(focused, 1);
});

test('without the function "USB scanner" typing outside a field goes to the number field', () => {
  let focused = 0, usb = false;
  const body = {}, document = { body, activeElement: body };
  /** The number field. */
  const $ = () => ({
    /** Count. */
    focus() { focused++; },
  });
  const page = vm.createContext({ document, $, feat: () => usb });
  const press = vm.runInContext(`${cut('invTypingToField')}\ninvTypingToField`, page);
  press({ key: '1' });
  press({ key: ' ' });
  press({ key: 'Tab' });
  usb = true; // the app reads the scan itself
  press({ key: '2' });
  assert.equal(focused, 1);
});

test('on a phone the selection of the reconciliation gets its own row', () => {
  const page = vm.createContext({ spoolDot: () => '', esc: String, stockSpoolTitle: () => 'PLA', fmtDate: String, fmtItemPrice: String,
    locPickWrap: (select) => `<span class="loc-pick half">${select}</span>` });
  const html = vm.runInContext(`${cut('invMissingHtml')}\ninvMissingHtml([{ id: 1 }], '')`, page);
  assert.match(html, /class="item inv-miss"/);
  const css = fs.readFileSync(new URL('../../layerholm/public/style.css', import.meta.url), 'utf8');
  // source guard: the layout rule for narrow screens needs a browser to show
  assert.match(css, /@media \(max-width: 560px\) \{[^\n]*\.item\.inv-miss > \.loc-pick\.half \{ flex: 1 1 100%; max-width: none; \}/);
});
