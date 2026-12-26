// Unit tests: rod clip for shelves with round rods (lib/inventory/slot-holder.js mount 'rod', route in lib/labels/compartment-labels.js).
// Call: node --test tests/unit/
// Checked: the rod fits freely through the clip (inner radius = diameter/2 + clearance, no part protrudes into it), the opening
// is at the back (top in the print) with 60° per side, the clip wraps around more than half, test sizes A/B/C, NFC recess under the
// clip, invalid diameter is rejected.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holderParts, CLAMP_PLAY, ROD } from '../../layerholm/lib/inventory/slot-holder.js';

const LABEL_T = 2;
/** All corner points of the white parts behind the label (clip and web). @type {(p: any) => number[][]} */
const back = (p) => p.white.flatMap((s) => (s.kind === 'box' ? [[s.v[0], s.v[1], s.v[2]], [s.v[3], s.v[4], s.v[5]]] : s.V)).filter((v) => v[2] > LABEL_T + 0.01);
/**
 * Check the clip: no point inside the free circle; above the center (back) nothing in the opening angle.
 * @param {number} d
 * @param {string} fitClass
 */
function checkClip(d, fitClass) {
  const p = holderParts({ url: 'TEST', mount: 'rod', d, fitClass, withoutCode: true });
  const ri = d / 2 + CLAMP_PLAY[fitClass], ro = ri + 1.8, yc = ro, zc = LABEL_T + ro;
  const points = back(p);
  for (const [, y, z] of points) {
    const r = Math.hypot(y - yc, z - zc);
    assert.ok(r >= ri - 1e-6, `Punkt ragt in die Stange (d ${d}, r ${r.toFixed(3)} < ${ri})`);
    const angle = (Math.atan2(y - yc, z - zc) * 180) / Math.PI; // 0 = back (opening)
    if (r > ri + 0.01 && r < ro + 0.01) assert.ok(Math.abs(angle) >= 60 - 1e-6, `Teil in der Öffnung (${angle.toFixed(1)}°)`);
  }
  // wrap-around: points on both sides behind the center (more than half the rod)
  assert.ok(points.some(([, y, z]) => z > zc + 1 && y < yc) && points.some(([, y, z]) => z > zc + 1 && y > yc), 'Arme greifen über die Mitte');
  return p;
}

test('Stange passt frei, Öffnung hinten 60° je Seite, Arme greifen über die Mitte – für dünne und dicke Stangen', () => {
  for (const d of [ROD.d[0], 8, ROD.std, 25, ROD.d[1]]) for (const fitClass of ['A', 'B', 'C']) checkClip(d, fitClass);
});

test('Maße und Testgrößen: Bügel steht hinten 2 × Außenradius vor, Punkte 1/2/3, einfarbig im Testdruck', () => {
  const p = holderParts({ url: 'TEST', mount: 'rod', d: 12, fitClass: 'B', withoutCode: true });
  assert.equal(p.black.length, 0);
  const ro = 6 + 0.2 + 1.8;
  assert.ok(Math.abs(p.size[2] - (LABEL_T + 2 * ro)) < 1e-6, `Tiefe ${p.size[2]}`);
  /**
   * Number of clamp points (small boxes just above the label) for a fit.
   * @param {string} fitClass fit class A/B/C
   * @returns {number}
   */
  const points = (fitClass) => holderParts({ url: 'TEST', mount: 'rod', d: 12, fitClass, withoutCode: true }).white
    .filter((s) => s.kind === 'box' && s.v[2] < LABEL_T && s.v[5] > LABEL_T + 0.5 && s.v[5] < LABEL_T + 1).length;
  assert.deepEqual(['A', 'B', 'C'].map(points), [1, 2, 3]);
});

test('Mit QR-Code und NFC: Schild 30 mm breit, Mulde unter dem Bügel; ohne NFC 20 mm', () => {
  const without = holderParts({ url: 'HTTPS://X/F/S-1', text: 'S-1', mount: 'rod', d: 12 });
  const withValue = holderParts({ url: 'HTTPS://X/F/S-1', text: 'S-1', mount: 'rod', d: 12, nfc: true });
  assert.equal(without.size[0], 20);
  assert.equal(withValue.size[0], 30);
  assert.ok(without.black.length > 0, 'QR-Code schwarz');
  const ro = 6 + 0.1 + 1.8;
  assert.ok(withValue.size[1] >= 2 * ro + 2 * 12.95, 'Platz für die Mulde unter dem Bügel');
});

test('Ungültiger Durchmesser bzw. Passung abgelehnt', () => {
  assert.throws(() => holderParts({ url: 'X', mount: 'rod', d: 3 }), /4 bis 40 mm/);
  assert.throws(() => holderParts({ url: 'X', mount: 'rod', d: 41 }), /4 bis 40 mm/);
  assert.throws(() => holderParts({ url: 'X', mount: 'rod', d: 12, fitClass: 'D' }), /Passung/);
});

test('Passung aus dem Testdruck gilt auch für die echten Schilder – dort ohne Testpunkte', () => {
  const real = holderParts({ url: 'HTTPS://X/F/S-1', text: 'S-1', mount: 'rod', d: 12, fitClass: 'C' });
  const test = holderParts({ url: 'TEST', mount: 'rod', d: 12, fitClass: 'C', withoutCode: true });
  const depth = (p) => Math.round(p.size[2] * 100) / 100;
  assert.equal(depth(real), depth(test), 'gleicher Bügel');
  assert.equal(depth(real), Math.round((LABEL_T + 2 * (6 + 0.3 + 1.8)) * 100) / 100);
  const points = real.white.filter((s) => s.kind === 'box' && s.v[2] < LABEL_T && s.v[5] > LABEL_T + 0.5 && s.v[5] < LABEL_T + 1).length;
  assert.equal(points, 0, 'keine Punkte auf echten Schildern');
});
