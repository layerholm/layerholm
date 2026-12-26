// Color mixer, nearest color and long-term rules

import test from 'node:test';
import assert from 'node:assert/strict';
import { mixRgb, shareSets, qualityOf, recipesFor } from '../../layerholm/lib/inventory/color-mixer.js';
import fs from 'node:fs';
import path from 'node:path';
import { createFilamentDb } from '../../layerholm/lib/inventory/filament-db.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { surplusMedia } from '../../layerholm/lib/core/retention.js';
import { pruneTouched } from '../../layerholm/lib/auth/auth.js';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

// ---------- color mixer ----------
// Filament mixer: mixing, share splits, the recipe search and its limits.

const BLUE = { id: 1, name: 'Blau', hex: '#0000ff', remaining: 500 };
const YELLOW = { id: 2, name: 'Gelb', hex: '#ffff00', remaining: 500 };
const WHITE = { id: 3, name: 'Weiß', hex: '#ffffff', remaining: 500 };

test('a single colour stays itself, a half-half mix lies between', () => {
  assert.deepEqual(mixRgb([{ rgb: [255, 0, 0], share: 100 }]), [255, 0, 0]);
  const mid = mixRgb([{ rgb: [0, 0, 0], share: 50 }, { rgb: [255, 255, 255], share: 50 }]);
  assert.ok(mid[0] > 100 && mid[0] < 200);
});

test('share splits add up to 100 and no part is below 10', () => {
  for (const n of [1, 2, 3]) for (const set of shareSets(n)) { assert.equal(set.reduce((a, b) => a + b, 0), 100); assert.ok(set.every((x) => x >= 10)); }
  assert.equal(shareSets(2).length, 9);
});

test('an exact spool colour is found with one spool', () => {
  const r = recipesFor('#0000ff', [BLUE, YELLOW, WHITE], 100);
  assert.equal(r.results[0].parts.length, 1);
  assert.equal(r.results[0].quality, 'nah dran');
  assert.match(r.note, /Näherung/);
});

test('light blue comes from blue and white', () => {
  const r = recipesFor('#8080ff', [BLUE, YELLOW, WHITE], 100);
  const names = r.results[0].parts.map((p) => p.name).sort();
  assert.deepEqual(names, ['Blau', 'Weiß']);
});

test('a spool with too little left cannot carry its share', () => {
  const little = { ...WHITE, remaining: 5 };
  const r = recipesFor('#8080ff', [BLUE, little], 100);
  assert.ok(r.results.every((x) => x.parts.every((p) => p.name !== 'Weiß')));
});

test('quality words', () => {
  assert.equal(qualityOf(0), 'nah dran');
  assert.equal(qualityOf(100), 'ungefähr');
  assert.equal(qualityOf(300), 'weit weg');
});

// ---------- color suggestion ----------
// Unit test: nearest colors from the filament database (lib/inventory/filament-db.js nearestColors) – for guest wishes
// whose color is not in stock. Same material family, sorted by color distance, once per manufacturer+name.

test('Vorschläge: gleiche Materialfamilie, nächster Farbcode zuerst, keine Doppelten', () => {
  const dir = tempDir('lh-fdb-');
  const e = (m, n, mat, hex) => ({ m, n, mat, hex, w: 1000, sw: null, st: null, et: null, bt: null, d: null });
  fs.writeFileSync(path.join(dir, 'filament-db.json'), JSON.stringify([
    e('Bambu Lab', 'Magenta', 'PLA', '#ec008c'), e('Bambu Lab', 'Magenta', 'PLA', '#ec008c'), e('Sunlu', 'Pink', 'PLA', '#ff69b4'),
    e('Polymaker', 'Black', 'PLA', '#000000'), e('Sunlu', 'Hot Pink', 'PETG', '#ff1493'),
  ]));
  try {
    const db = createFilamentDb({ DATA_DIR: dir });
    const pla = db.nearestColors('PLA', '#ff1493', 3);
    assert.deepEqual(pla.map((x) => x.name), ['Magenta', 'Pink', 'Black'], 'nur PLA, nach Abstand, Magenta nur einmal');
    assert.equal(db.nearestColors('PETG', '#ff1493', 3)[0].name, 'Hot Pink');
    assert.equal(db.nearestColors('PETG', '#ff1493', 3)[0].distance, 0);
    assert.deepEqual(db.nearestColors('PLA', 'no-code'), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- long term ----------
// Unit tests for long-term rules: keeping media packages (lib/core/retention.js surplusMedia) and the cache
// of the sessions (lib/auth/auth.js pruneTouched).

const m = (d) => `layerholm-media-${d}.tar`;

test('surplusMedia: only the two newest media packages stay', () => {
  const names = [m('2026-11-01'), m('2026-11-15'), m('2026-11-08'), m('2026-11-22'), 'layerholm-2026-11-22.tar', 'foreign.tar'];
  // newest first: 22, 15 stay; 08 and 01 may go – night packages and foreign files are never named
  assert.deepEqual(surplusMedia(names), [m('2026-11-08'), m('2026-11-01')]);
});

test('surplusMedia: the current media package always stays, even if it is not among the newest', () => {
  const names = [m('2026-11-01'), m('2026-11-08'), m('2026-11-15')];
  assert.deepEqual(surplusMedia(names, m('2026-11-01')), []);
  assert.deepEqual(surplusMedia([m('2026-11-01')]), []); // a single one: nothing to delete
  assert.deepEqual(surplusMedia([]), []);
});

test('pruneTouched: small list stays untouched, large one loses only outdated entries', () => {
  const now = Date.parse('2026-11-26T12:00:00Z');
  const hour = 3600000;
  const small = new Map([['a', now - 5 * hour]]);
  pruneTouched(small, now);
  assert.equal(small.size, 1); // below 200 entries nothing is cleaned up (not worth it)
  const big = new Map();
  for (let i = 0; i < 300; i++) big.set(`old${i}`, now - 2 * hour); // older than an hour: ineffective
  big.set('fresh', now - 10 * 60000);
  pruneTouched(big, now);
  assert.deepEqual([...big.keys()], ['fresh']);
});

// ---------- scaling calc ----------
// Scale calculator (public/scaling.js): percent from actual and target dimension and from a scale 1:x, input with comma, invalid values.
// The functions are loaded from the page source (public/*.js are not modules).

const text = source('scaling.js');
const context = {};
vm.runInNewContext(['const SCALING_PERCENT = 100;', cut(text, 'function scalingParse'), cut(text, 'function scalingPercentOf'), cut(text, 'function scalingRatioPercent'),
  'this.f = { scalingParse, scalingPercentOf, scalingRatioPercent };'].join('\n'), context);
const { scalingParse, scalingPercentOf, scalingRatioPercent } = /** @type {any} */ (context).f;

test('Ist 48 mm, Soll 50 mm: 104,17 Prozent', () => {
  assert.equal(Math.round(scalingPercentOf(48, 50) * 100) / 100, 104.17);
  assert.equal(scalingPercentOf(50, 25), 50);
});

test('Maßstab 1:87 sind 1,15 Prozent, 1:1 sind 100, 1:0,5 sind 200', () => {
  assert.equal(Math.round(scalingRatioPercent(87) * 100) / 100, 1.15);
  assert.equal(scalingRatioPercent(1), 100);
  assert.equal(scalingRatioPercent(0.5), 200);
});

test('Eingabe mit Komma oder Punkt; leer und Text sind ungültig', () => {
  assert.equal(scalingParse('12,5'), 12.5);
  assert.equal(scalingParse(' 3.25 '), 3.25);
  for (const bad of ['', '  ', 'abc', 'Infinity', null, undefined]) assert.equal(scalingParse(bad), null, String(bad));
});

test('Null, negative und fehlende Werte ergeben kein Ergebnis', () => {
  for (const [a, t] of [[0, 5], [5, 0], [-1, 5], [5, -2], [null, 5], [5, null]]) assert.equal(scalingPercentOf(a, t), null, `${a}/${t}`);
  for (const r of [0, -3, null]) assert.equal(scalingRatioPercent(r), null, String(r));
});
