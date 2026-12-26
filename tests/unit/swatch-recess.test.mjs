// The NFC recess of the color swatch is 26 × 26 × 0.6 mm as handbook and page say, so a 25 mm sticker lies flat. Control: before,
// rims above and below left 26 × 24 mm.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { swatchParts } from '../../layerholm/lib/profiles/pattern-geometry.js';

test('recess 26 x 26 mm, 0.6 mm deep', () => {
  // boxes right of the 50 mm plate as [x0, y0, z0, x1, y1, z1]: the floor and two rims
  const boxes = swatchParts({ nfc: true }).white.map((s) => /** @type {any} */ (s).v).filter((v) => v && v[0] >= 50);
  assert.deepEqual(boxes.map((v) => [v[0], v[3], v[1], v[4]]), [[50, 78, 0, 26], [77, 78, 0, 26], [50, 51, 0, 26]]);
  assert.equal(Math.round((boxes[1][5] - boxes[0][5]) * 100) / 100, 0.6);
});
