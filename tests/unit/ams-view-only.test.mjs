// Tapping a slot on the AMS page: "Nur ansehen" may read what lies there, but gets no window for choosing a spool.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

/**
 * What a tap opens.
 * @param {boolean} viewer
 * @param {object|null} spool
 * @param {string} [removed] area the account lacks
 * @returns {string[]}
 */
function tapped(viewer, spool, removed = '') {
  const seen = [];
  const page = vm.createContext({ viewerOnly: () => viewer, areaOff: (/** @type {string} */ area) => area === removed,
    toast: (text) => seen.push(text), amsSlotMenu: () => seen.push('menu'), amsPickSpool: () => seen.push('pick') });
  vm.runInContext(cut(source('ams.js'), 'function amsOpenSlot'), page);
  page.units = [{ id: 1, slot_list: [{ slot: 2, spool }] }];
  vm.runInContext('amsOpenSlot(units, 1, 2)', page);
  return seen;
}

test('an empty slot offers the choice of a spool only to accounts that may load one', () => {
  assert.deepEqual(tapped(false, null), ['pick']);
  assert.deepEqual(tapped(true, null), ['Das Fach ist leer']);
  assert.deepEqual(tapped(false, null, 'stock'), ['Das Fach ist leer']);
});

test('an occupied slot shows its spool to both', () => {
  assert.deepEqual(tapped(false, { id: 7 }), ['menu']);
  assert.deepEqual(tapped(true, { id: 7 }), ['menu']);
});
