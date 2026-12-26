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

test('old storage keys move to the new keys once', () => {
  assert.deepEqual(load({ inventur: '{"loc":"A"}' }).data, { stocktaking: '{"loc":"A"}' });
  assert.deepEqual(load({ inventur: '{"loc":"A"}', stocktaking: '{"loc":"B"}' }).data, { stocktaking: '{"loc":"B"}' });
  assert.deepEqual(load({ einkaufUi: '{"tab":"wunsch"}', druckeUi: '{"f":"alle"}' }).data, { purchaseUi: '{"tab":"wunsch"}', printsUi: '{"f":"alle"}' });
  assert.deepEqual(load({ other: '1' }).data, { other: '1' });
});

test('the other old page keys move to English keys', () => {
  const old = { lagerUi: '1', kostenUi: '2', duesenUi: '3', kuQ: '4', zubUi: '5', tafelView: '6', kalView: '7', umstiegDone: '8', frischEingerichtet: '9' };
  assert.deepEqual(load(old).data, {
    stockUi: '1', costsUi: '2', nozzlesUi: '3', customersQuery: '4', accessoriesUi: '5', boardView: '6', calendarView: '7', switchoverDone: '8', freshSetup: '9',
  });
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
