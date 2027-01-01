// The distance in the month and year review: metres from grams with the density of each variety, kilometres from 1000 m, one comparison.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { pluralSource, source } from './browser-source.mjs';

const RADIUS_CM = 0.0875;
const densities = { PLA: 1.24, ABS: 1.04 };
/** Metres of a weight, as stock.js computes them. @param {any} s @param {number} g */
const stockMetersOf = (s, g) => (g > 0 ? Math.round(g / (((/** @type {any} */ (densities))[s.material] ?? 1.24) * Math.PI * RADIUS_CM * RADIUS_CM) / 100) : 0);
const ctx = vm.createContext({ Math, Number, Object, stockMetersOf, fmtNum: (/** @type {number} */ n, d = 1) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: d }) });
vm.runInContext(`${pluralSource()}\n${source('review-picture.js')}`, ctx);
/** Call a function of the page script. @param {string} name @param {unknown} value */
const call = (name, value) => vm.runInContext(`${name}(${JSON.stringify(value)})`, ctx);

test('metres come from the density of each variety, grams without a spool count as PLA', () => {
  const one = call('reviewPictureMeters', { kg: 1, lengths: [{ material: 'PLA', g: 1000 }] });
  assert.equal(one, stockMetersOf({ material: 'PLA' }, 1000));
  assert.equal(one, 335);
  const mixed = call('reviewPictureMeters', { kg: 2, lengths: [{ material: 'ABS', g: 1000 }] });
  assert.equal(mixed, stockMetersOf({ material: 'ABS' }, 1000) + 335);
  assert.equal(call('reviewPictureMeters', { kg: 0 }), 0);
});

test('from 1000 m on kilometres with one decimal', () => {
  assert.equal(call('reviewPictureDistance', 999), '999 m');
  assert.equal(call('reviewPictureDistance', 1000), '1 km');
  assert.equal(call('reviewPictureDistance', 12345), '12,3 km');
});

test('one comparison: none when it is short, football pitches, from a marathon on marathons', () => {
  assert.equal(call('reviewPictureCompare', 100), '');
  assert.equal(call('reviewPictureCompare', 210), 'etwa 2 Fußballfelder lang');
  assert.equal(call('reviewPictureCompare', 1340), 'etwa 13 Fußballfelder lang');
  assert.equal(call('reviewPictureCompare', 42195), 'etwa 1 Marathonstrecke');
  assert.equal(call('reviewPictureCompare', 90000), 'etwa 2,1 Marathonstrecken');
});
