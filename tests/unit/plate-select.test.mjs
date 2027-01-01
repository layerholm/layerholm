// The plate choice of the printer page: a plate called only "Plate" looked like a heading (report 5 of a tester), so type and size stand behind it.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';

/** The options of the choice as [value, text], in order. @param {any[]} plates @param {any} [plate] @returns {string[][]} */
function options(plates, plate) {
  const ctx = vm.createContext({ esc: String, plateShareAway: () => '' });
  vm.runInContext(cut(source('printer.js'), 'function printerPlateSelectHtml'), ctx);
  return [...ctx.printerPlateSelectHtml({ plates, plate, l: {} }).matchAll(/<option value="(\d*)"[^>]*>([^<]*)/g)].map(([, value, text]) => [value, text]);
}

test('each plate says type and size, the request to choose stands first', () => {
  const plates = [{ id: 3, name: 'Plate', type: 'Textured PEI', size: '256 x 256' }, { id: 4, name: 'Smooth' }, { id: 5, name: 'Gone', retired: 1 }];
  assert.deepEqual(options(plates), [['', 'Platte wählen'], ['3', 'Plate · Textured PEI · 256 x 256'], ['4', 'Smooth']]);
  assert.deepEqual(options(plates, plates[1]).map(([value]) => value), ['3', '4'], 'a chosen plate needs no request');
});
