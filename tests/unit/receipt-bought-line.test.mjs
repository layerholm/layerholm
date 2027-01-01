// The line under a printer ("520,00 € · ...") must not read as if the other devices of the receipt were part of that amount.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';

test('each other device stands with its own share', () => {
  const ctx = vm.createContext({ esc: (/** @type {string} */ t) => t, fmtEur: (/** @type {number} */ n) => `${n} €` });
  vm.runInContext(cut(source('purchase-receipt.js'), 'function purchaseReceiptBoughtHtml'), ctx);
  const line = ctx.purchaseReceiptBoughtHtml({ price: 520, other_devices: [{ name: 'P1S · AMS A', amount: 329 }, { name: 'AMS B', amount: 0 }] });
  assert.match(line, /520 € · auf demselben Beleg: P1S · AMS A 329 €, AMS B</);
  assert.doesNotMatch(line, /\bmit\b/);
});
