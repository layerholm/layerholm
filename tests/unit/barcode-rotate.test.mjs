// Unit test: barcode reader in the browser (public/barcode.js) – codes photographed at an angle. An EAN-13 is drawn by the test itself, rotated by an angle
// and given noise; the straight scan (horizontal/vertical) finds nothing, the rotation search (bcScanRotated) does.
// The script is a classic browser script – loaded here via vm (without canvas: only the pure scanning is tested).
// Usage: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');

globalThis.document = {}; // only the name – nothing is drawn here
vm.runInThisContext(fs.readFileSync(path.join(APP, 'public', 'barcode.js'), 'utf8')); // in the real global scope: a separate vm context would be much slower
/** Evaluate an expression in the reader's global scope. @param {string} code @returns {any} */
const run = (code) => vm.runInThisContext(code);
const PAPER = 235, INK = 25; // brightness of paper and bars

/** Module sequence (1 = bar) of an EAN-13 from the reader's patterns. */
function ean13Modules(code) {
  const L = run('BC_EAN_L'), G = run('BC_EAN_G'), first = run('BC_EAN_FIRST')[Number(code[0])];
  /** Bar/gap widths → module sequence, starting with a bar (1) or a gap (0). */
  const runsToBits = (runs, bar) => runs.map((n) => String(bar = !bar ? 1 : 0).repeat(n)).join('');
  let bits = '101';
  for (let i = 0; i < 6; i++) bits += runsToBits((first[i] === 'L' ? L : G)[Number(code[i + 1])], 1); // left: starts with a gap
  bits += '01010';
  for (let i = 0; i < 6; i++) bits += runsToBits(L[Number(code[i + 7])], 0); // right: starts with a bar
  return `${bits}101`; // guard at the end
}

/** Brightness of the code at a pixel (u, v in pixels in the unrotated code), otherwise paper. */
function codeGray(bits, mw, hgt, u, v) {
  if (u < 0 || v < 0 || v >= hgt || u >= bits.length * mw) return PAPER;
  return bits[Math.floor(u / mw)] === '1' ? INK : PAPER;
}

/** Photo stub: white background, EAN-13 (module width mw, height hgt) rotated by deg degrees in the image center, slight noise. */
function photo(code, deg, { w = 800, h = 600, mw = 2, hgt = 60 } = {}) {
  const bits = ean13Modules(code), total = bits.length * mw;
  const gray = new Uint8Array(w * h);
  const rad = (deg * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
  let seed = 7;
  for (let i = 0; i < gray.length; i++) {
    const dx = (i % w) - w / 2, dy = Math.floor(i / w) - h / 2;
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const noise = ((seed >> 8) % 11) - 5;
    gray[i] = codeGray(bits, mw, hgt, dx * cos + dy * sin + total / 2, -dx * sin + dy * cos + hgt / 2) + noise;
  }
  return { gray, w, h };
}

const CODE = '4006381333931';
/** Straight scan (horizontal and vertical, without rotation search) with a unique hit or null. @param {any} img @returns {string|null} */
function upright(img) {
  globalThis.__img = img;
  globalThis.__votes = new Map();
  run('for (const m of [0, 1]) bcVoteLines(__img, m, __votes)');
  return run('bcPick(__votes)');
}
/** Rotating search of the reader. @param {any} img @returns {string|null} */
function rotated(img) {
  globalThis.__img = img;
  globalThis.__votes = new Map();
  return run('bcScanRotated(__img, __votes)');
}

test('gerade liegender Code: gerade Abtastung findet ihn', () => {
  assert.equal(upright(photo(CODE, 0)), CODE);
});

for (const deg of [30, -35, 45, 55]) {
  test(`Code um ${deg}° gedreht: gerade Abtastung scheitert (Gegenprobe), Drehsuche liest ihn`, () => {
    const img = photo(CODE, deg);
    assert.equal(upright(img), null, 'ohne Drehsuche nicht lesbar – sonst prüft der Test nichts');
    assert.equal(rotated(img), CODE);
  });
}

test('Foto ohne Code: Drehsuche meldet nichts (keine Zufallstreffer)', () => {
  const gray = new Uint8Array(700 * 500).fill(200);
  for (let i = 0; i < gray.length; i += 97) gray[i] = 90;
  assert.equal(rotated({ gray, w: 700, h: 500 }), null);
});
