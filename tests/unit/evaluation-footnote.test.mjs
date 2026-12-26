// The evaluation names the samples in its footnote

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadScripts } from './browser-source.mjs';

test('Auswertung: die Fußnote nennt die Proben', () => {
  const page = loadScripts(['analysis.js'], { esc: String, fmtEur: String });
  const html = page.analysisFilamentTablesHtml({ total: 5, byMaterial: [], byManufacturer: [] });
  assert.match(html, /Summe aller gekauften Rollen und Proben/);
});

test('Druckfenster: sagt, dass die Rolle schon leer war', () => {
  /** Second argument of the page helpers. @param {unknown} _ @param {unknown} v @returns {unknown} */
  const second = (_, v) => v;
  const page = loadScripts(['prints.js'], { esc: String, legacyValue: second, store: { get: second, set: second }, state: {} });
  /** The note of a position. @type {(item: object) => string} */
  const note = vm.runInContext('printsWasEmptyHtml', page);
  assert.match(note({ deducted_g: 0, grams: 273.8 }), /laut App schon leer/);
  assert.equal(note({ deducted_g: null, grams: 5 }) + note({ deducted_g: 5, grams: 5 }), '');
});
