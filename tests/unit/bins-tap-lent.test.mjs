// Swapping with a roll that cannot be picked (lent) works by tapping too: with a roll picked, its compartment is the target.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

/** The tap handler of the shelf, as the page has it. */
const code = fs.readFileSync(new URL('../../layerholm/public/bins.js', import.meta.url), 'utf8').match(/^function binsClick\b[\s\S]*?^\}/m)?.[0];

/** Tap the chip of a lent roll that lies in this compartment (0 = beside the shelf). @param {number} picked @param {number} bin */
function tap(picked, bin) {
  const moved = /** @type {number[][]} */ ([]), said = /** @type {string[]} */ ([]);
  /** A button that is no roll chip to pick, inside its compartment. */
  const chip = { dataset: { why: 'ist verliehen' }, closest: (/** @type {string} */ q) => (q === 'button' ? chip : { getAttribute: () => String(bin) }) };
  /** The page around the handler: nobody is only looking, and nothing fails. */
  vm.runInNewContext(`${code}\nbinsClick({ target: chip })`, { chip, binsUi: { picked, swallow: false }, viewerOnly: () => false, fail: () => {},
    /** What the page says and what it moves. */
    toast: (/** @type {string} */ text) => said.push(text), binsMove: async (/** @type {number[]} */ ...args) => moved.push(args) });
  return { moved: JSON.stringify(moved), said: said.join() };
}

test('a picked roll and a tap on the lent one: swap', () => {
  assert.deepEqual(tap(4, 2), { moved: '[[4,2]]', said: '' });
});
test('without a picked roll, or beside the shelf, the lent one only says why it stays', () => {
  for (const [picked, bin] of [[0, 2], [4, 0]]) {
    const r = tap(picked, bin);
    assert.equal(r.moved, '[]');
    assert.match(r.said, /ist verliehen/);
  }
});
