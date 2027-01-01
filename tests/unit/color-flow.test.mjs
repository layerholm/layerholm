// Sorting along the colour gradient (lib/inventory/color-rules.js): the browser gets the same functions through /gen/rules.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { colorFlowRank, colorGroup, colorRulesScript } from '../../layerholm/lib/inventory/color-rules.js';

const SPOOLS = [['#000000', 'Schwarz'], ['', 'Überraschung'], ['#1d4ed8', 'Blau'], ['#ff000000', 'Klar'], ['#c1121f', 'Rot/Blau'], ['#ffffff', 'Weiß'],
  ['#404040', 'Dunkelgrau'], ['#c1121f', 'Rot'], ['#c0c0c0', 'Silber'], ['#5c0a0f', 'Dunkelrot'], ['#facc15', 'Gelb'], ['#f97316', 'Orange']];
const WANTED = ['Rot', 'Dunkelrot', 'Orange', 'Gelb', 'Blau', 'Weiß', 'Silber', 'Dunkelgrau', 'Schwarz', 'Klar', 'Rot/Blau', 'Überraschung'];

test('rainbow, then white to black, clear, several colours, unknown last', () => {
  const sorted = [...SPOOLS].sort((a, b) => colorFlowRank(a[0], a[1]) - colorFlowRank(b[0], b[1])).map((s) => s[1]);
  assert.deepEqual(sorted, WANTED);
});

test('dark shades count as their colour', () => {
  assert.equal(colorGroup('#5c0a0f', 'Weinrot'), 'Rot');
  assert.equal(colorGroup('#14532d', 'Waldgrün'), 'Grün');
  assert.equal(colorGroup('', 'Natur'), 'Natur');
});

test('the browser script gives the same ranks', () => {
  const inBrowser = vm.runInNewContext(`${colorRulesScript()}\n;(list) => list.map(([hex, name]) => colorFlowRank(hex, name))`);
  assert.deepEqual([...inBrowser(SPOOLS)], SPOOLS.map(([hex, name]) => colorFlowRank(hex, name)));
});
