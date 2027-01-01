// german-all: allow legacy names (local data of this device written by the old version: group names and old storage keys)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadScripts } from './browser-source.mjs';

/** Load the legacy file with a fake local storage. @param {Record<string, string>} data @returns {{ ctx: any, data: Record<string, string> }} */
function load(data) {
  const storage = {
    /** @param {string} k @returns {string|null} */
    getItem(k) { return Object.hasOwn(data, k) ? data[k] : null; },
    /** @param {string} k @param {any} v @returns {void} */
    setItem(k, v) { data[k] = String(v); },
    /** @param {string} k @returns {void} */
    removeItem(k) { delete data[k]; },
  };
  return { ctx: loadScripts(['legacy/old-names.js'], { localStorage: storage }), data };
}

test('open state of settings groups: old group names move to the new names, the new key wins', () => {
  const open = vm.runInContext('legacyOpenKeys', load({}).ctx)({ konto: true, 'drucker:2': true, stock: false, lager: true, storage: true });
  assert.deepEqual({ ...open }, { account: true, 'printer:2': true, stock: false, storage: true });
});

test('stored calendar and board views: old words read as new ones', () => {
  const read = vm.runInContext('legacyValue', load({}).ctx);
  assert.deepEqual([read('calendarView', 'monat'), read('calendarView', 'woche'), read('calendarView', 'tag'), read('calendarView', 'day')], ['month', 'week', 'day', 'day']);
  assert.deepEqual([read('boardView', 'tafel'), read('boardView', 'liste'), read('boardView', 'list')], ['board', 'list', 'list']);
});

test('old tab names of the purchase page and the printer area are read as new names', () => {
  const { ctx } = load({});
  assert.equal(vm.runInContext("legacyValue('purchaseTab', 'zettel')", ctx), 'list');
  assert.equal(vm.runInContext("legacyValue('purchaseTab', 'wish')", ctx), 'wish');
  assert.equal(vm.runInContext("legacyValue('printerTab', 'neu')", ctx), 'record');
  assert.equal(vm.runInContext("legacyValue('printerTab', 'warteschlange')", ctx), 'queue');
  assert.equal(vm.runInContext("legacyValue('helpTopic', 'rolle')", ctx), 'spool');
});

test('printer parameter: printer=, old links say drucker=', () => {
  const { ctx } = load({});
  /** Value of the printer parameter. @param {string} query @returns {any} */
  function read(query) { return vm.runInContext(`legacyPrinterParam(new URLSearchParams(${JSON.stringify(query)}))`, ctx); }
  assert.equal(read('printer=2'), '2');
  assert.equal(read('drucker=3'), '3');
  assert.equal(read('printer=1&drucker=3'), '1');
  assert.equal(read('t=x'), null);
});
