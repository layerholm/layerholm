// The waves of a heated chamber in the printer drawing (tester: a P3C showed them though it has no chamber heating, an H2D that was
// heating showed none). Only models with active chamber heating, and only while a target temperature is set.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadScripts } from './browser-source.mjs';

const ctx = loadScripts(['terms.js', 'gfx.js', 'printer-drawings.js'], { esc: String, cssCol: String, spoolSvgPaint: () => null, window: {}, state: {}, $: () => null });
const DRAWING_MODELS = vm.runInContext('DRAWING_MODELS', ctx);
const { printerType } = ctx;
ctx.gfxPrintObj = () => ({ svg: '', ow: 40, vis: 0 }); // the printed object needs a canvas and plays no part here

/** Does the drawing of this model show the waves? @param {string} model @param {number|undefined} chamberTgt @returns {boolean} */
const waves = (model, chamberTgt) => printerType({ model, plateCol: '#333', nozzles: [{ id: 0, active: true }], trayOf: () => null, printing: true, pct: 50,
  objCol: '#abc', chamberTgt }).includes('lv-heat');

test('the models with active chamber heating are these', () => {
  assert.equal(DRAWING_MODELS.filter((m) => m.hot && m.brand !== 'other').map((m) => m.id).join(), 'X1E,X2D,H2S,H2D,H2C,H3C');
});

for (const model of ['X1E', 'X2D', 'H2S', 'H2D', 'H2C', 'H3C']) {
  test(`${model}: waves only while a chamber target is set`, () => {
    assert.equal(waves(model, 65), true);
    assert.equal(waves(model, 0), false);
    assert.equal(waves(model, undefined), false);
  });
}

for (const model of ['P3C', 'P1S', 'P2S', 'X1C', 'A1']) {
  test(`${model}: no chamber heating, no waves even with a target`, () => assert.equal(waves(model, 65), false));
}
