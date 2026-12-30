// The reserve on a remaining weight (lib/printing/spool-margin.js): the browser gets the same rule as the print start check.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { withSafetyMargin, spoolMarginScript } from '../../layerholm/lib/printing/spool-margin.js';
import { FEATURES } from '../../layerholm/lib/core/features.js';

test('the script for the browser computes the same need as the server', () => {
  const box = vm.createContext({});
  vm.runInContext(`${spoolMarginScript()}globalThis.margin = withSafetyMargin;`, box);
  for (const grams of [1, 95, 120.5, 1000]) assert.equal(box.margin(grams), withSafetyMargin(grams));
  assert.equal(withSafetyMargin(100), 108);
});

test('the narrow window is off by default and belongs to its page', () => {
  const feature = FEATURES.find((f) => f.key === 'companion');
  assert.equal(feature.defaultOn, false);
  assert.deepEqual(feature.routes, ['companion']);
});
