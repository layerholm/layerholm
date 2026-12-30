// AMS: drawing, drying temperature, print head line and the questions after closing

import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { EXTRA_SETUPS, SETUPS, single, trays } from '../ams-view/setups.mjs';
import { colorRulesScript } from '../../layerholm/lib/inventory/color-rules.js';
import { createAmsDrying } from '../../layerholm/lib/inventory/ams-occupancy.js';
import { cut, textCutSource } from './browser-source.mjs';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { slotLabel } from '../../layerholm/lib/db/slot-place.js';

// ---------- ams routes ----------
// Unit tests: AMS drawing (public/gfx.js gfxAmsType): lines from the slots to switch and nozzles cross nowhere and stay short;
// units of the left nozzle stand left, units of the right nozzle stand right; long labels do not run into their neighbours.
// Measured on the finished SVG: crossings (vertical over horizontal, ends touching do not count) between the coloured ways and between the
// grey lines, and the length of all lines (grey: each stretch once, even where lines run side by side).
// Counter-check: with LH_PUBLIC=<folder with the old public/> the tests run against the old state and must turn red.

const PUBLIC = process.env.LH_PUBLIC || fileURLToPath(new URL('../../layerholm/public', import.meta.url));
const ENTITY = new Map([['&', '&amp;'], ['<', '&lt;'], ['>', '&gt;'], ['"', '&quot;'], ["'", '&#39;']]);
/** @type {(s: unknown) => string} */
const esc = (s) => [...String(s)].map((c) => ENTITY.get(c) || c).join('');
// Names the plain view (ams-graphic.js) takes from other scripts when it draws (printer.js, stock): small stand-ins
const stubs = {
  printerRefreshAmsK() {}, feat: () => false, printerIsPrintRunning: () => false, printerIsPrintBusy: () => false, stockRemainingInfo: () => null,
  pagesSolidColor: (/** @type {any} */ x) => x.color_hex, printerMatFits: () => true, stockSpoolTitle: () => '', DEFAULT_SPOOL_G: 1000,
  printerKTxtOf: (/** @type {any} */ t) => (t.k > 0 ? `K ${t.k}` : ''), printerAmsKValues: {},
};
const ctx = vm.createContext({ ...stubs, Object, Set, Array, Number, String, Math, Map, esc, document: { addEventListener() {} },
  state: { settings: { ui: {} } }, cssCol: (c) => c, fmtNum: (n) => String(Math.round(n)) });
vm.runInContext(textCutSource(), ctx);
// like in the browser: first the colour rules of the server (/gen/rules.js), then the scripts of the app
const FILES = ['terms.js', 'legacy/old-names.js', 'gfx.js', 'gfx-ams.js', 'ams-graphic.js'].filter((f) => fs.existsSync(path.join(PUBLIC, f))); // gfx-ams.js: not in the old state
for (const [name, code] of [['gen/rules.js', colorRulesScript()], ...FILES.map((f) => [f, fs.readFileSync(path.join(PUBLIC, f), 'utf8')])]) {
  vm.runInContext(code, ctx, { filename: name });
}
/** @param {string} name */
const g = (name) => vm.runInContext(name, ctx);
ctx.termsMulticolorOfModel = () => 'AMS'; // needs the drawing list of printer-drawings.js, not loaded here
const gfxAmsType = g('gfxAmsType');

// ---- Test setups: see tests/ams-view/setups.mjs ----
const FITS = { phone: null, pc1280: { w: 1180, h: 500 }, pc1920: { w: 1700, h: 670 }, pc1024: { w: 880, h: 440 } };

/** All sensible load combinations: per nozzle nothing or the first/last slot of a unit that may feed it. @param {{ blocks: any[], noz: any[], sw: boolean }} s */
function loadCases(s) {
  const ids = s.noz.map((z) => z.id);
  const options = ids.map((z) => [null, ...s.blocks.filter((b) => s.sw || ids.length === 1 || b.extruder === z).flatMap((b) => [[b, 0], [b, b.trays.length - 1]])]);
  /** @type {any[][]} */
  let out = [[]];
  for (const o of options) out = out.flatMap((acc) => o.map((x) => [...acc, x]));
  return out.filter((c) => c.some(Boolean));
}

// ---- Measuring ----
/** Path of M/V/H into stretches. @param {string} d */
function stretches(d) {
  /** @type {{ h: boolean, a: number[], b: number[] }[]} */
  const out = [];
  let at = [0, 0];
  for (const [, cmd, nums] of d.matchAll(/([MVH])(-?[\d.]+(?: -?[\d.]+)?)/g)) {
    const v = nums.split(' ').map(Number), to = cmd === 'M' ? v : cmd === 'V' ? [at[0], v[0]] : [v[0], at[1]];
    if (cmd !== 'M' && (to[0] !== at[0] || to[1] !== at[1])) out.push({ h: at[1] === to[1], a: at, b: to });
    at = to;
  }
  return out;
}
/** crossings between two groups of paths: vertical strictly over horizontal; paths of the same group count once per pair. @param {string[]} ds */
function crossings(ds) {
  const all = ds.flatMap((d, i) => stretches(d).map((s) => ({ ...s, i })));
  /** @type {(v: number, a: number, b: number) => boolean} */
  const between = (v, a, b) => v > Math.min(a, b) && v < Math.max(a, b);
  let n = 0;
  for (const p of all) for (const q of all) {
    if (p.i >= q.i || p.h === q.h) continue;
    const H = p.h ? p : q, V = p.h ? q : p;
    if (between(V.a[0], H.a[0], H.b[0]) && between(H.a[1], V.a[1], V.b[1])) n++;
  }
  return n;
}
/**
 * Length of the grey lines (every stretch once) and of the coloured ways, crossings of each kind.
 * @param {string} svg
 * @param {boolean} [inline] grey lines stand alone (plain view)
 */
function measure(svg, inline = false) {
  const group = svg.match(/<g class="lv-pipe"[^>]*>(.*?)<\/g>/s);
  const grey = inline ? [...svg.matchAll(/<path d="([^"]+)" class="lv-pipe"/g)].map((m) => m[1]) : [...(group ? group[1] : '').matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
  const flows = [...svg.matchAll(/<path d="([^"]+)" class="lv-flow/g)].map((m) => m[1]);
  const cells = new Set();
  for (const s of grey.flatMap(stretches)) {
    const k = s.h ? 1 : 0, o = s.h ? 0 : 1;
    for (let v = Math.min(s.a[o], s.b[o]); v < Math.max(s.a[o], s.b[o]); v++) cells.add(`${k}_${Math.round(s.a[k])}_${Math.round(v)}`);
  }
  const flowLength = flows.flatMap(stretches).reduce((n, s) => n + Math.abs(s.a[0] - s.b[0]) + Math.abs(s.a[1] - s.b[1]), 0);
  return { crossCount: crossings(flows) + crossings(grey), greyLength: cells.size, flowLength };
}
/** Worst crossing count over all load cases, mean length of the coloured ways. @param {string} name @param {{ w: number, h: number }|null} fit */
function run(name, fit) {
  const s = SETUPS[name](), ids = s.noz.map((z) => z.id);
  let worst = 0, flowSum = 0, greyLength = 0;
  const cases = loadCases(s);
  for (const loads of cases) {
    const m = measure(gfxAmsType(s.blocks, trays(s.blocks, ids, loads), () => '', s.noz, s.sw, fit));
    worst = Math.max(worst, m.crossCount);
    flowSum += m.flowLength;
    greyLength = m.greyLength;
  }
  return { crossCount: worst, greyLength, flowLength: Math.round(flowSum / cases.length) };
}
const RESULT = Object.fromEntries(Object.keys(SETUPS).flatMap((n) => Object.entries(FITS).map(([f, fit]) => [`${n} | ${f}`, run(n, fit)])));
/** Sum over the setups for one screen kind. @param {string} fit @param {'crossCount'|'greyLength'|'flowLength'} key */
const total = (fit, key) => Object.entries(RESULT).filter(([k]) => k.endsWith(`| ${fit}`)).reduce((n, [, v]) => n + v[key], 0);

test('lines: no crossing in any setup, on the phone and at the PC, for every load of the nozzles', () => {
  for (const [k, v] of Object.entries(RESULT)) assert.equal(v.crossCount, 0, `${k}: ${v.crossCount} crossings`);
});

test('lines: shorter than before at the PC (before: grey 19216, coloured 7978 over all setups at 1280 px)', () => {
  assert.ok(total('pc1280', 'greyLength') < 17500, `grey ${total('pc1280', 'greyLength')}`);
  assert.ok(total('pc1280', 'flowLength') < 6800, `coloured ${total('pc1280', 'flowLength')}`);
  // 2 nozzles with switch, 2 AMS: both columns lead straight into the switch (before: 694 / 1155)
  const h2d = RESULT['H2D: 2 nozzles with switch, 2 AMS | pc1280'];
  assert.ok(h2d.flowLength < 520 && h2d.greyLength < 900, JSON.stringify(h2d));
  // 2 nozzles without switch, 2 AMS: every column only to its own nozzle (before: 743 / 1218)
  const free = RESULT['2 nozzles without switch, 2 AMS | pc1280'];
  assert.ok(free.flowLength < 560 && free.greyLength < 950, JSON.stringify(free));
});

test('lines on the phone: no longer than before (before: coloured 9463, grey 17869 over all setups)', () => {
  assert.ok(total('phone', 'flowLength') <= 9500 && total('phone', 'greyLength') < 17500, `coloured ${total('phone', 'flowLength')}, grey ${total('phone', 'greyLength')}`);
});

/** viewBox width and height. @param {string} svg */
const viewBox = (svg) => svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);

test('layout: phone = one column of 370 units, PC = units side by side', () => {
  const s = SETUPS['H2C: with switch, 3 AMS + 2 HT'](), ids = [1, 0];
  const t = trays(s.blocks, ids, [[s.blocks[0], 1], null]);
  assert.equal(viewBox(gfxAmsType(s.blocks, t, () => '', s.noz, s.sw, null))[0], 370, 'phone: width of a single column');
  const pc = gfxAmsType(s.blocks, t, () => '', s.noz, s.sw, FITS.pc1280);
  assert.ok(viewBox(pc)[0] >= 2 * 340, `PC: ${viewBox(pc)[0]}`);
  assert.ok(viewBox(pc)[1] < viewBox(gfxAmsType(s.blocks, t, () => '', s.noz, s.sw, null))[1] / 1.5, 'PC much lower than the phone column');
});

test('layout: units of the left nozzle stand left, units of the right nozzle stand right; no column mixes both (PC)', () => {
  const plans = g('gfxAmsPlans'), noz = [1, 0, 0, 1, 0];
  for (const p of plans(noz)) {
    if (p.cols === 1) continue;
    const left = noz.map((n, i) => (n === 1 ? p.colOf[i] : -1)).filter((c) => c >= 0), right = noz.map((n, i) => (n === 0 ? p.colOf[i] : -1)).filter((c) => c >= 0);
    assert.ok(Math.max(...left) < Math.min(...right), `left ${left} right ${right}`);
    assert.equal(p.split, Math.max(...left) + 1);
  }
  // one column (phone): the right nozzle on top
  const stack = g('gfxAmsPlanStack')(noz);
  assert.deepEqual(JSON.parse(JSON.stringify(stack.rowOf)), [3, 0, 1, 4, 2]);
  // two units of different nozzles never share a row of narrow units
  const rows = g('gfxAmsRows')([single(0, 1), single(1, 0), single(2, 0)], true);
  assert.deepEqual(JSON.parse(JSON.stringify(rows.map((r) => r.map((b) => b.id)))), [[128], [129, 130]]);
  assert.deepEqual(JSON.parse(JSON.stringify(g('gfxAmsRows')([single(0, 1), single(1, 0)], false).map((r) => r.length))), [2]);
});

test('labels: extra values (K) stand in their own line, long names are cut to the width', () => {
  const lines = g('gfxAmsLabelLines');
  assert.deepEqual(JSON.parse(JSON.stringify(lines({ pTxt: '85 % · K 0.025', gTxt: '≈ 850 g' }))), ['85 %', '≈ 850 g', 'K 0.025']);
  assert.deepEqual(JSON.parse(JSON.stringify(lines({ pTxt: '', gTxt: '' }))), []);
  const clip = g('gfxAmsClip');
  assert.equal(clip('AMS 1', 160, ' · → rechts'), 'AMS 1');
  const cut = clip('Werkstatt Regal links neben dem Fenster AMS 2 Pro', 160, ' · → rechts');
  assert.ok(cut.endsWith('…') && cut.length < 25, cut);
  // every label line is narrower than the distance of the slots (80 units; a character is about 5.6 units)
  const s = SETUPS['H2D: with switch, 2 AMS + 2 HT'](), t = trays(s.blocks, [1, 0], []).map((d) => ({ ...d, pTxt: '85 % · K 0.025' }));
  const svg = gfxAmsType(s.blocks, t, () => ' · → Düse links', s.noz, s.sw, null);
  for (const m of svg.matchAll(/<text x="[\d.]+" y="[\d.]+" text-anchor="middle" class="lv-muted">([^<]+)</g)) assert.ok(m[1].length * 5.6 < 80, m[1]);
  assert.match(svg, />K 0\.025</);
});

// ---- Plain view (setting "classic"): same lines, same order ----
/** The plain view of a setup with the given loads, as SVG. @param {{ blocks: any[], noz: any[], sw: boolean }} s @param {any[]} loads @param {{ w: number, h: number }|null} fit */
function plainSvg(s, loads, fit) {
  const ids = s.noz.map((z) => z.id);
  const live = {
    enabled: true, status: 'connected', ams: s.blocks.map(({ appU, ...b }) => ({ ...b })), ext: [], printer: { iface: 'bambu', model: 'H2C', track_switch: s.sw ? 'yes' : 'no' },
    print: null, track_switch: s.sw,
  };
  ctx.printerLvNozzles = () => s.noz.map((z, k) => ({ id: z.id, active: false, loaded: loads[k] ? { ams: loads[k][0].id, slot: loads[k][0].trays[loads[k][1]].slot } : null }));
  ctx.__live = live; ctx.__units = s.blocks.map((b) => b.appU).filter(Boolean); ctx.__fit = fit;
  void ids;
  return vm.runInContext('(() => { const c = lvLiveContext(__live, __units, __fit); return lvAssembleSvg(c, lvDrawUnits(c)); })()', ctx);
}
const PLAIN = Object.fromEntries(Object.keys(SETUPS).flatMap((n) => Object.entries(FITS).map(([f, fit]) => {
  const s = SETUPS[n](), cases = loadCases(s);
  let worst = 0, flowSum = 0, greyLength = 0;
  for (const loads of cases) { const m = measure(plainSvg(s, loads, fit), true); worst = Math.max(worst, m.crossCount); flowSum += m.flowLength; greyLength = m.greyLength; }
  return [`${n} | ${f}`, { crossCount: worst, greyLength, flowLength: Math.round(flowSum / cases.length) }];
})));

test('plain view: no crossing in any setup, on the phone and at the PC', () => {
  for (const [k, v] of Object.entries(PLAIN)) assert.equal(v.crossCount, 0, `${k}: ${v.crossCount} crossings`);
});

test('plain view: units side by side at the PC, one column on the phone; coloured ways shorter than before', () => {
  const s = SETUPS['H2C: with switch, 3 AMS + 2 HT'](), loads = [[s.blocks[0], 1], null];
  assert.equal(viewBox(plainSvg(s, loads, null))[0], 360, 'phone: one column');
  assert.ok(viewBox(plainSvg(s, loads, FITS.pc1280))[0] >= 2 * 360, 'PC: side by side');
  const total = (/** @type {string} */ fit) => Object.entries(PLAIN).filter(([k]) => k.endsWith(`| ${fit}`)).reduce((n, [, v]) => n + v.flowLength, 0);
  assert.ok(total('pc1280') < 5200, `coloured ${total('pc1280')} (before 6177)`);
});

test('plain view: the K value stands in its own line below the slot', () => {
  const s = SETUPS['H2D: with switch, 2 AMS + 2 HT']();
  s.blocks[0].trays[0].k = 0.025;
  const svg = plainSvg(s, [null, null], FITS.pc1280);
  assert.match(svg, />K 0\.025</);
  assert.doesNotMatch(svg, /% · K/);
});

// AMS_REPORT=1 prints the measured values (crossings, line lengths) per setup and the sums, for the comparison before / after
if (process.env.AMS_REPORT) {
  /** @param {Record<string, { crossCount: number, greyLength: number, flowLength: number }>} r @param {string} fit @param {string} title */
  const sum = (r, fit, title) => {
    const rows = Object.entries(r).filter(([k]) => k.endsWith(`| ${fit}`));
    /** Create a roll with this place text. */
    const add = (/** @type {'crossCount' | 'greyLength' | 'flowLength'} */ key) => rows.reduce((n, [, v]) => n + v[key], 0);
    console.log(`${title} ${fit}: crossings ${add('crossCount')}, grey ${add('greyLength')}, coloured ${add('flowLength')}`);
    if (process.env.AMS_REPORT === '2') for (const [k, v] of rows) console.log(`   ${k}: ${JSON.stringify(v)}`);
  };
  for (const fit of ['phone', 'pc1280']) { sum(RESULT, fit, 'drawing'); sum(PLAIN, fit, 'plain  '); }
}

// ---------- ams drying temp ----------
// Drying in the AMS: the log keeps the temperature measured inside the unit (the printer reports no target temperature).
// From the printer report to the log entry. Control: before, the temperature was always empty.

/** Stands in for parts that play no part here. */
function nothing() {}
/** The AMS drying with one app unit holding spool 7; returns the tracking and the log entries. */
function setup() {
  const log = /** @type {any[]} */ ([]);
  const unit = { name: 'AMS 2 Pro', slot_list: [{ spool: { id: 7 } }] };
  /** Collect the log entry. */
  const dryLogAdd = (id, entry) => log.push({ id, ...entry });
  /** The app unit of printer AMS 128. */
  const amsToApp = () => new Map([[128, unit]]);
  const core = /** @type {any} */ ({ today: () => '2026-12-23', db: { prepare: () => ({ run: nothing, get: nothing }) }, fmtDur: String, dryLogAdd, amsToApp, notify: nothing,
    getRow: nothing, amsInserted: new Map(), spoolLabel: String, late: { dryStart: nothing, dryEnd: nothing, kwhTxt: String } });
  createAmsDrying(core);
  return { core, log };
}
/** Printer report with one AMS HT. @param {number} left remaining minutes of drying @param {string} temp inside temperature */
const report = (left, temp) => ({ print: { ams: { ams: [{ id: '128', dry_time: String(left), temp, tray: [] }] } } });

test('highest temperature while drying ends up in the log', (t) => {
  t.after(() => delete process.env.DRY_MIN_MINUTES);
  process.env.DRY_MIN_MINUTES = '0';
  const { core, log } = setup();
  const rt = { pid: 1, dryingSince: new Map() };
  for (const [left, temp] of /** @type {Array<[number, string]>} */ ([[300, '31.0'], [200, '64.6'], [100, '63.0'], [0, '40.0']])) core.trackDrying(report(left, temp), rt);
  assert.deepEqual(log.map((e) => [e.id, e.temp, e.source]), [[7, 65, 'ams']]);
});

// ---------- ams line ----------
// AMS live and printer: dashed line to the print head, spool, heat and print head always move, even with "reduce motion"
// (owner decision 30.11.: "Yes, always move", audit run 6 D-606; their PC reports reduce although the Windows animations are on).

const CSS = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public', 'style.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ''); // comments do not count

// source guard: forbidden pattern, no reduce-motion rule and no global rule may stop the print animations (tests/fun-edge-test.mjs measures them in Edge)
test('Keine reduce-Regel hält die Druck-Animationen an', () => {
  const reduceBlocks = [...CSS.matchAll(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([^@]*?\})\s*\}/g)].map((m) => m[1]);
  assert.ok(reduceBlocks.length > 0, 'reduce-Regeln gefunden (Test liest die Datei richtig)');
  for (const b of reduceBlocks) assert.doesNotMatch(b, /lv-flow|lv-spool|lv-heat|pr-headwrap/, `reduce-Regel darf die Druck-Animationen nicht anhalten: ${b.trim()}`);
  assert.doesNotMatch(CSS, /\*\s*\{[^}]*animation:\s*none/, 'keine allgemeine Regel, die alle Animationen abschaltet');
});

// ---------- ams open after close ----------
// N1-3: after the answer to "spool out?" the next question (foreign spool) must come right after the dialog closes,
// not only on the next page visit. amsOpenCheck skips while a dialog is open; the answer used to run it while its own dialog
// was still open (the dialog closes only after onSubmit returned).
// Counter-check: LH_PUBLIC=<folder with the old public/> runs the test against the old state (it must turn red).

const PUBLIC_OPEN_AFTER_CLOSE = process.env.LH_PUBLIC || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
const text = fs.readFileSync(path.join(PUBLIC_OPEN_AFTER_CLOSE, 'ams.js'), 'utf8');
/** Let pending timers and promises run. @returns {Promise<void>} */
const nextTick = () => new Promise((resolve) => setTimeout(resolve, 5));

const QUESTIONS = [
  { key: 'A1', kind: 'out', spool: { id: 1 } },
  { key: 'B2', kind: 'new', type: 'PLA', spool: null },
];
/**
 * Source of the functions of ams.js that handle the questions.
 * @returns {string}
 */
function questionCode() {
  return ['amsOpenHoldBack', 'amsOpenResume', 'amsOpenLinked', 'amsOpenCheck', 'amsOpenAnswer', 'amsPostAsking', 'amsOpenAfterClose'].map((n) => {
    const at = text.indexOf(`function ${n}`);
    return cut(text, `${text.slice(at - 6, at) === 'async ' ? 'async ' : ''}function ${n}`);
  }).concat(text.match(/^const ams(Before|DoneToast) = .*$/gm)).join('\n');
}
/**
 * The server: the list of questions for GET, an acknowledgement otherwise.
 * @param {string} method
 * @returns {Promise<unknown>}
 */
async function api(method) { return method === 'GET' ? QUESTIONS : { ok: true }; }

/**
 * Stand-in for the old-name helper of the browser: the value stays as it is.
 * @param {string} _kind kind of value
 * @param {any} value the value
 * @returns {any}
 */
function legacyValue(_kind, value) {
  return value;
}

/**
 * Environment with those functions and fakes for everything else.
 * @param {{ wizard?: boolean, tour?: boolean }} [screen] what has the screen at the start
 * @returns {{ shown: string[], modal: any, run: (code: string) => any, screen: { wizard?: boolean, tour?: boolean } }}
 */
function setupOpenAfterClose(screen = {}) {
  const modal = Object.assign(new EventTarget(), { open: false });
  /** @type {string[]} */
  const shown = [];
  /** @param {{ key: string }} question A question dialog opens (and with it the modal). @returns {void} */
  const show = (question) => { shown.push(question.key); modal.open = true; };
  const ctx = vm.createContext({ formAfterClose: (then) => modal.addEventListener('close', then, { once: true }),
    legacyValue, formModal: modal, amsOpenHeld: false,
    /** Stand-in of the router: the redraw after a question that waited. */
    route() {},
    sessionStorage: { getItem: () => (screen.wizard ? '1' : null) },
    /** The tour marks the page while it runs. */
    document: { documentElement: { get dataset() { return screen.tour ? { touring: '1' } : {}; } } },
    viewerOnly: () => false, toast() {}, fail(e) { throw e; }, setTimeout, Set, api,
    amsOpenOut: show, amsOpenNew: show, amsOpenAsked: new Set(), URLSearchParams, location: { hash: '#printer?t=live' },
    /** Stand-in of the browser history. */
    history: { replaceState() {} } });
  vm.runInContext(questionCode(), ctx);
  return { shown, modal, screen, run: (/** @type {string} */ c) => vm.runInContext(c, ctx) };
}

test('a question waits for the tour and the setup wizard and comes afterwards, nothing gets lost', async () => {
  for (const busy of ['tour', 'wizard']) {
    const { shown, run, screen } = setupOpenAfterClose({ [busy]: true });
    await run('amsOpenCheck(() => {})');
    assert.deepEqual(shown, [], `nothing opens while the ${busy} has the screen`);
    screen[busy] = false;
    await run('amsOpenResume()');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(shown.length, 1, `after the ${busy} the question comes`);
  }
});

test('a tour that starts while the server answers holds the question back', async () => {
  const { shown, run, screen } = setupOpenAfterClose();
  const running = run('amsOpenCheck(() => {})');
  screen.tour = true;
  await running;
  assert.deepEqual(shown, []);
  assert.equal(run('amsOpenHeld'), true);
});

test('next question comes right after the dialog of the answer closed', async () => {
  const { shown, modal, run } = setupOpenAfterClose();
  await run('amsOpenCheck(() => {})');
  assert.deepEqual(shown, ['A1'], 'first question shown');
  // answer from inside the open dialog (like "Ja, herausgenommen" → where to → submit)
  await run("amsOpenAnswer({ key: 'A1', action: 'lager' }, 'ok', () => {})");
  await nextTick();
  assert.deepEqual(shown, ['A1'], 'while the dialog is open nothing new opens');
  modal.open = false;
  modal.dispatchEvent(new Event('close'));
  await nextTick();
  assert.deepEqual(shown, ['A1', 'B2'], 'after closing the next question comes at once');
});

test('answer with a closed dialog (redraw checks too): next question shown exactly once', async () => {
  const { shown, run } = setupOpenAfterClose();
  await run('amsOpenCheck(() => {})');
  const m = run('formModal');
  m.open = false;
  await run("amsOpenAnswer({ key: 'A1', action: 'bleibt' }, 'ok', () => amsOpenCheck(() => {}))");
  await nextTick();
  assert.deepEqual(shown, ['A1', 'B2']);
});

test('a link to one question (?ask=) shows it first, also after it was put off', async () => {
  const { shown, modal, run } = setupOpenAfterClose();
  await run('amsOpenCheck(() => {})');
  modal.open = false; // „Später“
  run("location.hash = '#printer?t=live&ask=A1'");
  await run('amsOpenCheck(() => {})');
  assert.deepEqual(shown, ['A1', 'A1']);
});

// ---------- place text of a roll in the AMS ----------
test('Start: „AMS · Slot 2“ wird „AMS · Fach 2“, von Hand geschriebene Orte bleiben', () => {
  const db = new DatabaseSync(':memory:');
  try {
    setupSchema(db);
    const unit = Number(db.prepare("INSERT INTO ams_units (name, type, slots, printer_id) VALUES ('AMS 1', 'AMS', 4, 1)").run().lastInsertRowid);
    const spool = db.prepare("INSERT INTO spools (manufacturer, material, color, location, ams_unit_id, ams_slot) VALUES ('Acme', 'PLA', 'Rot', ?, ?, ?)");
    /** Create a roll with this place text. */
    const add = (/** @type {string} */ place, /** @type {number|null} */ u, /** @type {number|null} */ slot) => Number(spool.run(place, u, slot).lastInsertRowid);
    const old = add('AMS 1 · Slot 2', unit, 2), own = add('AMS 1 · Slot 3', null, null), other = add('Regal A', unit, 4);
    /** Place text of a roll. */
    const place = (/** @type {number} */ id) => db.prepare('SELECT location FROM spools WHERE id = ?').get(id)?.location;
    for (let start = 1; start <= 2; start++) {
      setupSchema(db);
      assert.equal(place(old), slotLabel('AMS 1', 4, 2), `Start ${start}`);
      assert.equal(place(old), 'AMS 1 · Fach 2');
      assert.equal(place(own), 'AMS 1 · Slot 3', 'nicht im AMS: Text bleibt');
      assert.equal(place(other), 'Regal A');
    }
  } finally { db.close(); }
});

test('Update: „AMS 2 Pro 1“ heißt einmalig „AMS 2 Pro A“, samt Platz der Rollen; eigene Namen bleiben', () => {
  const db = new DatabaseSync(':memory:');
  try {
    setupSchema(db);
    const unit = db.prepare('INSERT INTO ams_units (name, type, slots, printer_id) VALUES (?, ?, ?, ?)');
    /** @param {string} name @param {string} type @param {number} slots @param {number} printer */
    const add = (name, type, slots, printer) => Number(unit.run(name, type, slots, printer).lastInsertRowid);
    const ids = [add('AMS 2 Pro 1', 'AMS 2 Pro', 4, 1), add('AMS 2 Pro 2', 'AMS 2 Pro', 4, 1), add('AMS HT 1', 'AMS HT', 1, 1), add('AMS 2 Pro 1 (Keller)', 'AMS 2 Pro', 4, 2),
      add('CFS 1', 'CFS', 4, 3), add('Regal 1', 'AMS', 4, 1), add('AMS 3P', 'AMS 3P', 7, 4), add('AMS 1', 'AMS', 4, 4), add('AMS C', 'AMS', 4, 5), add('AMS 3', 'AMS', 4, 5),
      add('AMS 3H 33', 'AMS 3H', 8, 6)];
    const spool = db.prepare("INSERT INTO spools (manufacturer, material, color, location, ams_unit_id, ams_slot) VALUES ('Acme', 'PLA', 'Rot', ?, ?, ?)");
    /** @param {string} place @param {number} u @param {number} slot */
    const addSpool = (place, u, slot) => Number(spool.run(place, u, slot).lastInsertRowid);
    const spoolIds = [addSpool('AMS 2 Pro 2 · Fach 3', ids[1], 3), addSpool('AMS HT 1', ids[2], 1), addSpool('Regal A', ids[0], 1)];
    db.exec("DELETE FROM settings WHERE key = 'ams_letters'"); // as in a database from before the update
    setupSchema(db);
    /** Names of the units now. */
    const names = () => ids.map((id) => db.prepare('SELECT name FROM ams_units WHERE id = ?').get(id)?.name);
    assert.deepEqual(names(), ['AMS 2 Pro A', 'AMS 2 Pro B', 'AMS HT A', 'AMS 2 Pro A (Keller)', 'CFS 1', 'Regal 1', 'AMS 3P', 'AMS A', 'AMS C', 'AMS 3', 'AMS 3H']);
    assert.deepEqual(spoolIds.map((id) => db.prepare('SELECT location FROM spools WHERE id = ?').get(id)?.location), ['AMS 2 Pro B · Fach 3', 'AMS HT A', 'Regal A']);
    db.prepare("UPDATE ams_units SET name = 'AMS 2 Pro 1' WHERE id = ?").run(ids[0]);
    setupSchema(db);
    assert.equal(names()[0], 'AMS 2 Pro 1', 'später selbst so genannt: bleibt');
  } finally { db.close(); }
});

test('external spools hang in the open: no lid, no housing, one holder per spool', () => {
  const s = EXTRA_SETUPS['H2C: with switch, AMS + 2 external']();
  /** The drawing of these units alone. @type {(blocks: any[]) => string} */
  const draw = (blocks) => String(gfxAmsType(blocks, trays(blocks, [1, 0], [null, null]), () => '', s.noz, true, null));
  const open = draw(s.blocks.filter((/** @type {any} */ b) => b.ext)), closed = draw(s.blocks.filter((/** @type {any} */ b) => !b.ext));
  assert.match(closed, /ams-lid|ams-body/, 'the AMS keeps its housing');
  assert.doesNotMatch(open, /ams-lid|ams-body/);
  assert.equal(open.match(/fill="#5b6066"/g)?.length, 2);
});
