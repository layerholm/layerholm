// Splitting the price of a combo (public/purchase-receipt-split.js): same proportion, exact to the cent, the printer takes the rest.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source } from './browser-source.mjs';

const ctx = vm.createContext({});
vm.runInContext(source('purchase-receipt-split.js'), ctx);
/** Shares as a plain object, or the problem. @param {number|null} total @param {Array<[string, number|null]>} parts @param {number|null} [extra] */
function split(total, parts, extra = null) {
  const result = ctx.receiptSplitShares(total, parts.map(([key, alone]) => ({ key, alone })), extra);
  return result.shares ? Object.fromEntries(result.shares) : result.problem;
}

test('both single prices known: same proportion', () => {
  assert.deepEqual(split(1200, [['printer:1', 1000], ['ams:2', 500]]), { 'printer:1': 800, 'ams:2': 400 });
});
test('rounding never loses a cent: the printer takes what is left', () => {
  const shares = split(1000, [['printer:1', 999], ['ams:2', 333], ['ams:3', 333]]);
  assert.equal(Math.round(Object.values(shares).reduce((a, b) => a + b, 0) * 100), 100000);
});
test('without a price of its own the printer gets the rest', () => {
  assert.deepEqual(split(1399, [['printer:1', null], ['ams:2', 349]]), { 'printer:1': 1050, 'ams:2': 349 });
});
test('further parts lower the share of the AMS and stay with the printer', () => {
  assert.deepEqual(split(2000, [['printer:1', 1500], ['ams:2', 500]], 500), { 'printer:1': 1600, 'ams:2': 400 });
});
test('a unit without a price is left out', () => {
  assert.deepEqual(split(1200, [['printer:1', 1000], ['ams:2', 500], ['ams:3', null]]), { 'printer:1': 800, 'ams:2': 400 });
});
test('missing or impossible prices are said, nothing is shared', () => {
  assert.match(split(null, [['printer:1', 1000], ['ams:2', 500]]), /was die Combo gekostet hat/);
  assert.match(split(1200, [['printer:1', 1000], ['ams:2', null]]), /anderen Teile/);
  assert.match(split(300, [['printer:1', null], ['ams:2', 349]]), /höher als der Preis/);
});
