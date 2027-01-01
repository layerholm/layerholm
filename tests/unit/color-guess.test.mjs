// The palette shows no „?“ for a color without a code whose name the app knows: the dot already has that color.

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './browser-source.mjs';

/** Swatch of a color without a stored code. @param {string} color @returns {string} */
function swatch(color) {
  const page = loadScripts(['colors.js'], { ROUTES: {}, esc: String, cssCol: String, colorCss: () => '#123456', colorFill: () => '',
    spoolHex: (s) => (s.color === 'Grün' ? '#2e9e44' : '') });
  return page.colorSwatchHtml({ color, hex: '', key: 'k', manufacturer: 'eSun', material: 'PETG' });
}

test('known name: no question mark, the note says where the color comes from', () => {
  assert.match(swatch('Grün'), /data-css="--c:#123456"><\/span>/);
  assert.match(swatch('Grün'), /Code fehlt, nach Name</);
});

test('unknown name: question mark and „Farbcode fehlt“ as before', () => {
  assert.match(swatch('Zyx'), />\?<\/span>/);
  assert.match(swatch('Zyx'), />Farbcode fehlt</);
});
