// Small drawings for weighing and drying: decorative, theme-aware, switchable. That the dialogs show them and that they stand still with reduced
// motion is measured in Edge (tests/fun-edge-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source } from './browser-source.mjs';
import { FEATURES } from '../../layerholm/lib/core/features.js';

/** Load illustrations.js with a fake feat(). */
const load = (on) => {
  const ctx = { feat: (k) => (k === 'illustrations' ? on : true) };
  vm.runInNewContext(`${source('illustrations.js')}\nthis.html = illustrationsHtml;`, ctx);
  return /** @type {(k: string) => string} */ (/** @type {any} */ (ctx).html);
};

test('both drawings are decorative: aria-hidden, no text, no external files', () => {
  const html = load(true);
  for (const kind of ['weigh', 'dry']) {
    const svg = html(kind);
    assert.match(svg, /^<svg [^>]*aria-hidden="true"/, kind);
    assert.doesNotMatch(svg, /<text|<image|href=|url\(|style=/, kind);
    assert.doesNotMatch(svg, /#[0-9a-f]{3,6}\b/i, `${kind}: colours come from theme variables`);
  }
  assert.equal(html('other'), '');
});

test('switched off: no drawing at all', () => {
  assert.equal(load(false)('weigh'), '');
  assert.equal(load(false)('dry'), '');
});

test('feature switch exists, is on by default and sits in comfort', () => {
  const f = FEATURES.find((x) => x.key === 'illustrations');
  assert.ok(f);
  assert.equal(f.group, 'comfort');
  assert.notEqual(f.defaultOn, false);
});
