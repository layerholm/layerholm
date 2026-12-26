// Unit tests: AMS live view on the PC in a grid (public/gfx.js: gfxAmsGrid, gfxAmsBestCols, gfxAmsType; public/ams-graphic.js:
// lvLayoutRows, lvGeometry). Feedback 28.11.2026: with 3 × AMS 2 Pro + 2 × AMS HT everything was stacked in a
// narrow drawing and became tiny on the PC. On a wide screen the units now sit side by side, on the phone
// (without a size hint) the drawing stays exactly as before.
// Usage: node --test tests/unit/
// The browser scripts are classic scripts – here they run in a vm environment with the few names they need when
// drawing (esc, fmtNum, cssCol, state; document only for the click handlers that ams-graphic.js registers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { colorRulesScript } from '../../layerholm/lib/inventory/color-rules.js';

// Cross-check: with LH_PUBLIC=<folder with old public/> the tests run against the old state (the line routing tests below must then fail)
const PUBLIC = process.env.LH_PUBLIC || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
/** Escape HTML special characters (like esc() of the UI). @type {(s: unknown) => string} */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
const ctx = vm.createContext({
  esc, fmtNum: (n) => String(Math.round(n)), cssCol: (c) => c, state: { settings: { ui: {} } },
  document: { addEventListener() {} }, Map, Math, String, Number, Array, Set, Object,
});
// as in the browser: first the shared color rules of the server (/gen/rules.js), then the scripts
vm.runInContext(colorRulesScript(), ctx, { filename: 'gen/rules.js' });
const SCRIPTS = ['terms.js', 'gfx.js', 'gfx-ams.js', 'ams-graphic.js'].filter((f) => fs.existsSync(path.join(PUBLIC, f))); // gfx-ams.js is missing in the old state
for (const file of SCRIPTS) vm.runInContext(fs.readFileSync(path.join(PUBLIC, file), 'utf8'), ctx, { filename: file });
/** Get a name from the script (const names do not end up on the global object). @param {string} name */
const g = (name) => vm.runInContext(name, ctx);
const gfxAmsGrid = g('gfxAmsGrid'), gfxAmsBestCols = g('gfxAmsBestCols'), gfxAmsKind = g('gfxAmsType'), GFX_AMS_GRID = g('GFX_AMS_GRID');

/** Convert values from the vm environment into plain objects (deepEqual would otherwise compare the prototypes). @param {unknown} v */
const plain = (v) => JSON.parse(JSON.stringify(v));

// ---- Test setup like the owner's: H2C, 3 × AMS 2 Pro (4 spools each), 2 × AMS HT, two nozzles, diverter ----
const COLORS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#ffffff', '#212121', '#6d4c41', '#c0ca33', '#f06292'];
const VARIETIES = ['PLA', 'PETG', 'ABS', 'TPU'];
/** AMS 2 Pro with 4 spools. @param {number} id */
const pro = (id) => ({ id, name: `AMS ${id + 1}`, extruder: id === 0 ? 1 : 0, temp: 24, humidity: 18,
  trays: [0, 1, 2, 3].map((s) => ({ slot: s + 1, id: s, type: VARIETIES[s], name: VARIETIES[s], color: COLORS[id * 4 + s], empty: false, remain: 80 - s * 15 })) });
/** AMS HT with one spool. @param {number} id */
const ht = (id) => ({ id: 128 + id, name: `HT ${id + 1}`, ht: true, extruder: 0, humidity: 12, temp: 30,
  trays: [{ slot: 1, id: 0, type: 'PA-CF', name: 'PA-CF', color: '#444444', empty: false, remain: 55 }] });
const blocks = () => [pro(0), pro(1), pro(2), ht(0), ht(1)];
/** Slots as lvDrawUnits returns them; slot 2 of the first unit is loaded into the left nozzle. @param {any[]} bl */
const trays = (bl) => bl.flatMap((b) => b.trays.map((t, i) => ({ b, i, t, col: t.color, pct: t.remain, run: false, warn: '',
  pTxt: `${t.remain} %`, gTxt: `${t.remain * 10} g`, zid: b.id === 0 && i === 1 ? 1 : null })));
const NOZ = [{ id: 1, col: '#1e88e5', on: false }, { id: 0, col: 'none', on: false }];
/** gfxAmsType with the test setup. @param {{w: number, h: number}|null} fit */
const draw = (fit) => { const bl = blocks(); return gfxAmsKind(bl, trays(bl), () => '', NOZ, true, fit); };
/** Width and height from the viewBox. @param {string} svg */
const viewBox = (svg) => svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);

test('gfxAmsGrid: Zellen zeilenweise auf die Spalten, jede Rasterzeile so hoch wie ihre höchste Zelle', () => {
  const m = { cellW: 100, gapX: 10, gapY: 5 };
  const r = plain(gfxAmsGrid([50, 70, 60, 40], 3, m));
  assert.equal(r.cols, 3);
  assert.deepEqual(r.pos, [
    { c: 0, r: 0, x: 0, y: 0 }, { c: 1, r: 0, x: 110, y: 0 }, { c: 2, r: 0, x: 220, y: 0 },
    { c: 0, r: 1, x: 0, y: 75 },
  ]);
  assert.equal(r.w, 320);
  assert.equal(r.h, 75 + 45);
});

test('gfxAmsGrid: Spaltenzahl wird auf 1 … Zahl der Zellen begrenzt', () => {
  const m = { cellW: 100, gapX: 10, gapY: 0 };
  assert.equal(gfxAmsGrid([10, 10], 9, m).cols, 2);
  assert.equal(gfxAmsGrid([10, 10], 0, m).cols, 1);
  assert.equal(gfxAmsGrid([], 3, m).cols, 1);
  assert.equal(gfxAmsGrid([], 3, m).w, 100);
  // one column = everything stacked as before
  assert.deepEqual(plain(gfxAmsGrid([20, 30], 1, m).pos.map((p) => p.y)), [0, 20]);
});

test('gfxAmsBestCols: Handy (ohne Platz) eine Spalte, am PC so viele, dass die Zeichnung am größten wird', () => {
  const heights = [250, 250, 250, 238];
  assert.equal(gfxAmsBestCols(heights, GFX_AMS_GRID, 104, null), 1);
  assert.equal(gfxAmsBestCols([250], GFX_AMS_GRID, 104, { w: 1800, h: 700 }), 1);
  assert.equal(gfxAmsBestCols(heights, GFX_AMS_GRID, 104, { w: 380, h: 900 }), 1, 'schmaler Platz: untereinander');
  // 1920 × 1080 (box about 1240 px wide, 62 % of 1080 high) and 1366 × 768 (about 1000 × 476 px): side by side
  assert.ok(gfxAmsBestCols(heights, GFX_AMS_GRID, 104, { w: 1240, h: 670 }) >= 2);
  assert.ok(gfxAmsBestCols(heights, GFX_AMS_GRID, 104, { w: 1000, h: 476 }) >= 2);
  // very wide and flat (e.g. 2560 × 1080): all four cells in one row
  assert.equal(gfxAmsBestCols(heights, GFX_AMS_GRID, 104, { w: 2400, h: 500 }), 4);
  // the column count with the largest rendering is chosen
  const fit = { w: 1240, h: 670 }, best = gfxAmsBestCols(heights, GFX_AMS_GRID, 104, fit);
  /** Scale with c columns. @param {number} c */
  const scale = (c) => { const r = gfxAmsGrid(heights, c, GFX_AMS_GRID); return Math.min(fit.w / r.w, fit.h / (r.h + 104), 1.6); };
  for (const c of [1, 2, 3, 4]) assert.ok(scale(best) >= scale(c) - 1e-9, `Spalten ${best} schlechter als ${c}`);
});

test('gfxAmsType ohne Platzangabe (Handy): eine schmale Spalte wie bisher, nichts verschoben', () => {
  // one nozzle: order of the units stays, nothing is moved
  const bl = blocks(), one = [{ id: 0, col: '#1e88e5', on: false }];
  const svg = gfxAmsKind(bl, trays(bl), () => '', one, false, null);
  const [w] = viewBox(svg);
  assert.equal(w, g('GFX_AMS_WIDTH') + 30);
  assert.ok(!svg.includes('translate('));
  assert.ok(!svg.includes('data-grid'));
  // two nozzles: one column, the units of the right nozzle are on top (AMS 1 is on the left and moves down)
  const two = draw(null);
  assert.equal(viewBox(two)[0], g('GFX_AMS_WIDTH') + 30);
  assert.ok(!two.includes('data-grid'));
  assert.match(two, /translate\(0 [1-9]\d*\)/);
});

test('gfxAmsType am PC: Einheiten nebeneinander, Leitungen je Spalte bis zur Weiche, Kennungen eindeutig', () => {
  const svg = draw({ w: 1240, h: 670 });
  const [w, h] = viewBox(svg);
  assert.ok(w >= 2 * 340, `breit: ${w}`);
  assert.ok(h < 700, `flach: ${h}`);
  assert.ok(svg.includes('data-grid="1"'));
  assert.match(svg, /data-css="max-width:\d+px"/);
  assert.ok(svg.includes('translate('), 'Zellen ins Raster verschoben');
  const ids = [...svg.matchAll(/<pattern id="([^"]+)"/g)].map((x) => x[1]);
  assert.equal(ids.length, 14, '12 Rollen in den AMS 2 Pro + 2 im AMS HT');
  assert.equal(new Set(ids).size, ids.length, 'Muster-Kennungen eindeutig');
  // per column a gray strand ("M x y V …" with x = strand of the column) to the diverter: either in from the top (without "H") or at the height
  // of the diverter's middle with "H" to its side
  const pipes = svg.match(/<g class="lv-pipe"[^>]*>(.*?)<\/g>/s)[1];
  const cols = Math.round((w + GFX_AMS_GRID.gapX) / (GFX_AMS_GRID.cellW + GFX_AMS_GRID.gapX));
  const geo = g('gfxAmsPathGeometry')(0, true, true, cols);
  const strands = [...pipes.matchAll(/M([\d.]+) ([\d.]+) V([\d.]+)(?: H([\d.]+))?"/g)].filter((t) => [0, 1, 2, 3].some((c) => Number(t[1]) === geo.TX(c)));
  assert.equal(new Set(strands.map((t) => t[1])).size, cols, 'ein Strang je Spalte');
  const sides = strands.filter((t) => t[4] !== undefined), tops = strands.filter((t) => t[4] === undefined);
  assert.ok(new Set(sides.map((t) => t[3])).size <= 1, 'Stränge von der Seite enden alle auf Höhe der Mitte der Weiche');
  assert.equal(tops.length, 0, 'three columns: no strand comes in from the top');
  assert.equal(sides.length, strands.length, 'every strand comes from the side');
  // the colored path of the loaded spool leads into the diverter and on to the left nozzle
  assert.match(svg, /class="lv-flow"/);
});

test('gfxAmsType: ohne Weiche hat jede Spalte nur einen Strang, zur Düse ihrer Einheiten', () => {
  const bl = blocks();
  const svg = gfxAmsKind(bl, trays(bl), () => '', NOZ, false, { w: 1240, h: 670 });
  const pipes = svg.match(/<g class="lv-pipe"[^>]*>(.*?)<\/g>/s)[1];
  const toHead = [...pipes.matchAll(/M([\d.]+) [\d.]+ V[\d.]+ H([\d.]+) V[\d.]+"/g)];
  const [w] = viewBox(svg);
  const cols = Math.round((w + GFX_AMS_GRID.gapX) / (GFX_AMS_GRID.cellW + GFX_AMS_GRID.gapX));
  assert.ok(cols >= 2);
  // AMS 1 is on the left nozzle, all others on the right: one strand on the left, one per further column on the right; no column mixes
  assert.equal(toHead.length, cols);
  const geo = g('gfxAmsPathGeometry')(0, true, false, cols, 1);
  assert.deepEqual(toHead.map((t) => Number(t[2])), toHead.map((_, c) => (c === 0 ? geo.nozX(1) : geo.nozX(0))));
});

test('Rückmeldung H2C: Düsenwert ohne passende Düse, nichts geladen, ohne Weiche → trotzdem Stränge zum Kopf', () => {
  const lvExtruderOf = g('lvExtruderOf');
  const nozzles = [{ id: 0, loaded: null, active: false }, { id: 1, loaded: null, active: false }];
  const nothingLoaded = () => undefined;
  // value 14 (no nozzle assigned) counts as not reported → first nozzle; valid values (also as text) stay
  assert.equal(lvExtruderOf({ extruder: 14, trays: [{}] }, nozzles, nothingLoaded), 0);
  assert.equal(lvExtruderOf({ extruder: null, trays: [{}] }, nozzles, nothingLoaded), 0);
  assert.equal(lvExtruderOf({ extruder: 1, trays: [{}] }, nozzles, nothingLoaded), 1);
  assert.equal(lvExtruderOf({ extruder: '1', trays: [{}] }, nozzles, nothingLoaded), 1);
  // one spool of the unit is in nozzle 1 → nozzle 1
  assert.equal(lvExtruderOf({ extruder: 14, trays: [{}] }, nozzles, () => nozzles[1]), 1);
});

test('Rückmeldung H2C: 3 × AMS 2 Pro + HT-Paar ohne Weiche → je Spalte ein Strang zum Kopf', () => {
  const lvExtruderOf = g('lvExtruderOf');
  const nozzles = [{ id: 0, loaded: null, active: false }, { id: 1, loaded: null, active: false }];
  const nothingLoaded = () => undefined;
  // like the owner's: 3 × AMS 2 Pro + HT pair, all on the right, nothing loaded, no diverter, 1515 px wide
  for (const raw of [14, 0, null]) {
    const bl = blocks().map((b) => ({ ...b, extruder: raw }));
    for (const b of bl) b.extruder = lvExtruderOf(b, nozzles, nothingLoaded);
    const tr = trays(bl).map((d) => ({ ...d, zid: null }));
    const svg = gfxAmsKind(bl, tr, () => '', [{ id: 0, col: 'none', on: false }, { id: 1, col: 'none', on: false }], false, { w: 1450, h: 560 });
    const [w] = viewBox(svg);
    const cols = Math.round((w + GFX_AMS_GRID.gapX) / (GFX_AMS_GRID.cellW + GFX_AMS_GRID.gapX));
    const pipes = svg.match(/<g class="lv-pipe"[^>]*>(.*?)<\/g>/s)[1];
    const toHead = [...pipes.matchAll(/M[\d.]+ [\d.]+ V[\d.]+ H([\d.]+) V[\d.]+"/g)];
    assert.ok(cols >= 2);
    assert.equal(toHead.length, cols, `Wert ${raw}: je Spalte ein Strang zum Kopf`);
    assert.ok(toHead.every((m) => Number(m[1]) === Number(toHead[0][1])), 'alle zur selben (rechten) Düse');
  }
});

test('Rückmeldung: trocknende AMS (zweite Kopfzeile) und nicht trocknende stehen in einer Reihe bündig', () => {
  const gfxAmsHeadAlign = g('gfxAmsHeadAlign'), gfxAmsCells = g('gfxAmsCells'), gfxAmsAlignedGrid = g('gfxAmsAlignedGrid');
  const SHIFT = g('GFX_AMS_DRYING_SHIFT');
  // row 1: drying, not drying, drying · row 2: HT pair (no second line)
  assert.deepEqual(plain(gfxAmsHeadAlign([SHIFT, 0, SHIFT, 0], 3)), [0, SHIFT, 0, 0]);
  assert.deepEqual(plain(gfxAmsHeadAlign([0, SHIFT, 0, 0], 2)), [SHIFT, 0, 0, 0]);
  assert.deepEqual(plain(gfxAmsHeadAlign([SHIFT, 0, 0], 1)), [0, 0, 0], 'eine Spalte (Handy): nichts verschoben');
  const bl = blocks().map((b, i) => ({ ...b, drying: i === 0 || i === 2, dry_min: 527, power_w: 34 }));
  const cells = gfxAmsCells(bl, trays(bl), () => '');
  assert.deepEqual(plain(cells.map((c) => c.shift)), [SHIFT, 0, SHIFT, 0]);
  const grid = gfxAmsAlignedGrid(cells, 3);
  // top edge of the housings = cell position + fixed head + header-row offset of the cell
  const top = cells.map((c, i) => grid.pos[i].y + c.shift);
  assert.equal(top[0], top[1], 'AMS 2 Pro 1 (trocknet) und 2 (trocknet nicht) bündig');
  assert.equal(top[1], top[2], 'AMS 2 Pro 2 und 3 bündig');
  assert.ok(grid.pos[3].y >= grid.pos[1].y + cells[1].h, 'zweite Reihe unter der verschobenen Einheit');
  assert.ok(grid.pos[3].y >= grid.pos[0].y + cells[0].h, 'zweite Reihe unter der trocknenden Einheit');
  // in the drawing: the non-drying unit sits lower by the drying row, the lines move along
  const svg = gfxAmsKind(bl, trays(bl), () => '', NOZ, true, { w: 1240, h: 600 });
  assert.ok(viewBox(svg)[0] >= 3 * 370, 'drei Spalten');
  assert.match(svg, new RegExp(`translate\\(${GFX_AMS_GRID.cellW + GFX_AMS_GRID.gapX} ${SHIFT - cells[1].y}\\)`));
});




test('lvHexFar: derselbe RGB-Abstand wie auf dem Server (lib/inventory/color-rules.js); ohne gültige Farbe nie „weit weg“', () => {
  const far = g('lvHexFar');
  assert.equal(far('#000000', '#ffffff'), true);
  assert.equal(far('#101010', '#121212'), false);
  assert.equal(far('#000000', 'broken'), false);
});

// ---- Item O (07.12.2026): line routing – fewer crossings, corners and shorter paths ----
// Measured on the finished SVG: length, corners and crossings of the paths (only paths made of M/V/H).
/** Split a path made of M/V/H into polylines (one per "M"). @param {string} d @returns {number[][][]} */
function paths(d) {
  /** @type {number[][][]} */
  const out = [];
  let x = 0, y = 0;
  for (const t of d.match(/[MVH]-?[\d.]+(?: -?[\d.]+)?/g) || []) {
    const v = t.slice(1).trim().split(/\s+/).map(Number);
    if (t[0] === 'M') { [x, y] = v; out.push([[x, y]]); continue; }
    if (t[0] === 'V') y = v[0]; else x = v[0];
    out[out.length - 1].push([x, y]);
  }
  return out;
}
/** is v really between a and b? @param {number} v @param {number} a @param {number} b @returns {boolean} */
const between = (v, a, b) => v > Math.min(a, b) && v < Math.max(a, b);
/**
 * Length, corners and crossings (vertical over horizontal, without touching at the ends) of several paths.
 * @param {string[]} ds paths
 * @returns {{ pathLength: number, corners: number, crossCount: number }}
 */
function measureWays(ds) {
  let len = 0, corners = 0;
  /** @type {{ zi: number, h: boolean, a: number[], b: number[] }[]} */
  const all = [];
  ds.flatMap(paths).forEach((z, zi) => {
    const s = z.slice(1).map((p, i) => [z[i], p]).filter(([a, b]) => a[0] !== b[0] || a[1] !== b[1]);
    s.forEach(([a, b], i) => {
      len += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
      all.push({ zi, h: a[1] === b[1], a, b });
      if (i && (s[i - 1][0][1] === s[i - 1][1][1]) !== (a[1] === b[1])) corners++;
    });
  });
  let cross = 0;
  for (const p of all) for (const q of all) {
    if (p.zi >= q.zi || p.h === q.h) continue;
    const H = p.h ? p : q, V = p.h ? q : p;
    if (between(V.a[0], H.a[0], H.b[0]) && between(H.a[1], V.a[1], V.b[1])) cross++;
  }
  return { pathLength: Math.round(len), corners, crossCount: cross };
}
/** Paths of the loaded spools (colored) from the SVG, identical paths only once. @param {string} svg */
const runWays = (svg) => [...new Set([...svg.matchAll(/<path d="([^"]+)" class="lv-flow/g)].map((m) => m[1]))];

// ---- Setup: H2C/H2D with two nozzles and diverter, every spool loaded ----
/** AMS 2 Pro with 4 spools, attached to nozzle ex. @param {number} id @param {number} ex */
const amsPro = (id, ex) => ({ id, name: `AMS ${id + 1}`, extruder: ex, temp: 24, humidity: 18,
  trays: [0, 1, 2, 3].map((s) => ({ slot: s + 1, id: s, type: 'PLA', name: 'PLA', color: COLORS[(id * 4 + s) % 12], empty: false, remain: 80 })) });
/** AMS HT. @param {number} id @param {number} ex */
const amsHt = (id, ex) => ({ id: 128 + id, name: `HT ${id + 1}`, ht: true, extruder: ex, humidity: 12, temp: 30,
  trays: [{ slot: 1, id: 0, type: 'PA-CF', name: 'PA-CF', color: '#444444', empty: false, remain: 55 }] });
/** Slots, all loaded into the nozzle of their unit. @param {any[]} bl */
const loaded = (bl) => bl.flatMap((b) => b.trays.map((t, i) => ({ b, i, t, col: t.color, pct: t.remain, run: false, warn: '', pTxt: '', gTxt: '', zid: b.extruder })));
/** Drawing with two nozzles and diverter. @param {any[]} bl @param {{w: number, h: number}|null} fit */
const drawEx = (bl, fit) => gfxAmsKind(bl, loaded(bl), () => '', NOZ, true, fit);
const PC = { w: 1200, h: 500 };


test('gfxAmsType, eine Spalte (Handy): zwei AMS an verschiedenen Düsen kreuzen sich nicht mehr', () => {
  for (const ex of [[1, 0], [0, 1]]) {
    const svg = drawEx([amsPro(0, ex[0]), amsPro(1, ex[1])], null);
    assert.equal(measureWays(runWays(svg)).crossCount, 0, `Düsen ${ex}`);
  }
});

test('gfxAmsType am PC: 2 und 4 AMS mit Weiche ohne Kreuzung, weniger Ecken, kürzere Wege als vorher', () => {
  const two = measureWays(runWays(drawEx([amsPro(0, 1), amsPro(1, 0)], PC)));
  assert.equal(two.crossCount, 0);
  assert.ok(two.pathLength < 4300, `2 AMS: Länge ${two.pathLength} (vorher 5120)`);
  assert.ok(two.corners <= 20, `2 AMS: Ecken ${two.corners} (vorher 24)`);
  const four = measureWays(runWays(drawEx([amsPro(0, 1), amsPro(1, 0), amsPro(2, 0), amsPro(3, 1)], { w: 1200, h: 700 })));
  assert.equal(four.crossCount, 0);
  assert.ok(four.pathLength < 10500, `4 AMS: Länge ${four.pathLength} (vorher 12320)`);
  assert.ok(four.corners <= 40, `4 AMS: Ecken ${four.corners} (vorher 48)`);
});

test('gfxAmsType: 4 AMS + HT bei drei Spalten und Düsen oben/unten gemischt: keine Kreuzung', () => {
  const svg = drawEx([amsPro(0, 1), amsPro(1, 0), amsPro(2, 0), amsPro(3, 0), amsHt(0, 0)], { w: 1500, h: 600 });
  assert.equal(measureWays(runWays(svg)).crossCount, 0);
  assert.ok(+svg.match(/viewBox="0 0 ([\d.]+)/)[1] > 1000, 'drei Spalten');
});

test('gfxAmsPathGeometry: Strang auf der Seite zum Kopf; gerade Spaltenzahl – beide Stränge in der Mitte gehen von oben in die Weiche', () => {
  const geo = g('gfxAmsPathGeometry');
  const P = GFX_AMS_GRID.cellW + GFX_AMS_GRID.gapX, W = g('GFX_AMS_WIDTH');
  const g2 = geo(300, true, true, 2), g4 = geo(300, true, true, 4);
  // two columns: the left one puts its strand on its right, the right one on its left: both strands lie close to the middle
  assert.equal(g2.CX, (2 * W + GFX_AMS_GRID.gapX) / 2);
  assert.deepEqual([g2.onRight(0), g2.onRight(1)], [true, false]);
  assert.deepEqual([g2.direct(0), g2.direct(1)], [true, true]);
  assert.ok(g2.TX(0) < g2.CX && g2.CX < g2.TX(1));
  // four columns: only the two middle ones go in from the top, the outer ones from the side
  assert.deepEqual([0, 1, 2, 3].map((c) => g4.direct(c)), [false, true, true, false]);
  assert.deepEqual([0, 1, 2, 3].map((c) => g4.onRight(c)), [true, true, false, false]);
  assert.deepEqual([g4.swIn(0), g4.swIn(3)], [g4.CX - g4.SW, g4.CX + g4.SW]);
  // odd column count: the head sits below the middle of the middle column
  assert.equal(geo(300, true, true, 3).CX, P + W / 2);
  // one column (phone): as before
  const g1 = geo(300, true, true, 1);
  assert.equal(g1.CX, (W + g('GFX_AMS_EDGE_PAD')) / 2);
  assert.equal(g1.direct(0), false);
  assert.equal(g1.W, W + 30);
  // two nozzles without diverter: the head sits at the boundary between the columns of the left and the right nozzle
  assert.equal(geo(300, true, false, 3, 1).CX, P - GFX_AMS_GRID.gapX / 2);
  assert.equal(geo(300, true, false, 3, 2).CX, 2 * P - GFX_AMS_GRID.gapX / 2);
});

test('gfxAmsType: Weg in der mittleren Spalte (gerade Spaltenzahl) geht von oben in die Weiche', () => {
  const svg = drawEx([amsPro(0, 0), amsPro(1, 0)], PC);
  const geo = g('gfxAmsPathGeometry')(0, true, true, 2);
  // the gray strand of the left column ends at the top edge of the diverter, without a horizontal piece at the end
  const pipes = svg.match(/<g class="lv-pipe"[^>]*>(.*?)<\/g>/s)[1];
  const strand = [...pipes.matchAll(/M([\d.]+) ([\d.]+) V([\d.]+)"/g)].filter((m) => Number(m[1]) === geo.TX(0));
  assert.equal(strand.length, 1, 'ein Strang geht gerade hinein');
  for (const w of runWays(svg)) assert.ok(paths(w)[0].length >= 2);
});

