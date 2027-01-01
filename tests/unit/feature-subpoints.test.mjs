// The assignment of subpoints in lib/core/features.js: one level, same area, every subpoint named, and whatever reaches outside is off by
// default, so the folded line of a main switch only warns about what somebody switched on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES } from '../../layerholm/lib/core/features.js';

const byKey = new Map(FEATURES.map((f) => [f.key, f]));
const subs = FEATURES.filter((f) => f.parent);

test('every subpoint has an existing main switch of the same area, one level deep', () => {
  assert.equal(subs.length, 63);
  for (const f of subs) {
    const parent = byKey.get(f.parent);
    assert.ok(parent, `${f.key}: ${f.parent} missing`);
    assert.equal(parent.group, f.group, `${f.key}: other area than ${f.parent}`);
    assert.equal(parent.parent, undefined, `${f.key}: ${f.parent} is a subpoint itself`);
    assert.ok(f.short, `${f.key}: no short name`);
  }
});

test('keys stay unique and a prerequisite that is switched off along stays where one can find it', () => {
  assert.equal(byKey.size, FEATURES.length);
  for (const f of subs.filter((x) => x.alone)) assert.ok(!f.needs?.includes(f.parent), `${f.key} cannot work without ${f.parent}`);
});

test('printer, power and data switches under a main switch are named in its folded line and off by default', () => {
  for (const f of subs) if (f.warning) assert.equal(f.outward, true, f.key);
  for (const f of subs.filter((x) => x.outward)) assert.equal(f.defaultOn, false, f.key);
  assert.deepEqual(['batch_start', 'power_button', 'self_update'].filter((k) => !byKey.get(k).outward), []);
});
