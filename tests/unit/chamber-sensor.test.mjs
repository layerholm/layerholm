// Models without a chamber temperature sensor report a fixed number (tester: "Bauraum 5 °C" on a P1S). No chamber for them, so no
// place of the app shows one (live view, bot, metrics, Home Assistant all read this state).
import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../../layerholm/lib/printers/printer-state.js';
import { heatersOf } from '../../layerholm/lib/printers/heaters.js';
import { loadScripts, source, cut } from './browser-source.mjs';
import vm from 'node:vm';

const RAW = { print: { bed_temper: 70, bed_target_temper: 70, chamber_temper: 5, nozzle_temper: 245, nozzle_target_temper: 245 } };

for (const model of ['P1P', 'P1S', 'A1', 'A1M', 'A2L']) {
  test(`${model}: no chamber`, () => {
    const live = summarize(RAW, model);
    assert.equal(live.chamber, null);
    assert.ok(!JSON.stringify(heatersOf(live)).includes('Bauraum'));
  });
}

for (const model of ['X1C', 'P2S', 'H2D', 'P3C', '', undefined]) {
  test(`${model || 'no model'}: chamber as reported`, () => assert.equal(summarize(RAW, model).chamber.cur, 5));
}

test('printer page: no chamber tile without a chamber value', () => {
  const ctx = loadScripts([], { printerNozzleTile: () => '', printerTile: (label) => `<${label}>` });
  vm.runInContext(cut(source('printer.js'), 'function printerTilesHtml'), ctx);
  /** The tiles of a printer with this chamber value. */
  const tiles = (chamber) => ctx.printerTilesHtml({ l: { bed: {}, chamber }, nozzles: [{ id: 0 }] });
  assert.ok(!tiles(null).includes('Bauraum'));
  assert.ok(tiles({ cur: 40 }).includes('Bauraum'));
});
