// Style "Layerholm": style list, CSS, contrasts, default style per installation and per device, "translucent" toggle.
// Browser scripts run in a dummy environment (vm), the database in memory. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { cut } from './browser-source.mjs';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
/** Source text from public/. @param {string} file @returns {string} */
function read(file) { return fs.readFileSync(path.join(PUBLIC, file), 'utf8'); }
const OLD_STYLES = ['standard', 'glass', 'win', 'workshop', 'compact', 'contrast', 'paper', 'night', 'material', 'mac'];
const CSS = read('style.css');
/**
 * Replacement for store (basics.js) on an object; values are stored as a JSON copy like in localStorage.
 * @param {Record<string, any>} storage
 * @returns {{ get: Function, set: Function }}
 */
function storeStub(storage) {
  return {
    get: (k, d) => (k in storage ? storage[k] : d),
    set: store.bind(null, storage),
  };
}
/** Store a value as a JSON copy. @param {Record<string, any>} storage @param {string} k @param {any} v @returns {void} */
function store(storage, k, v) { storage[k] = JSON.parse(JSON.stringify(v)); }
/** Does nothing (stand-in for browser functions without effect in the test). @returns {void} */
function nothing() { /* intentionally empty */ }

/**
 * Run early.js in a dummy environment.
 * @param {Record<string, string>} storage content of localStorage (raw text)
 * @returns {any} environment; root element under ctx.wurzel
 */
function earlyRun(storage = {}) {
  const dataset = /** @type {Record<string, string>} */ ({});
  const root = { dataset, style: { setProperty: nothing, removeProperty: nothing } };
  const ctx = vm.createContext({
    window: {}, MutationObserver: class { observe = nothing; }, screen: { width: 1280 }, document: { documentElement: root }, matchMedia: () => ({ matches: false }), rootEl: root,
    localStorage: { getItem: (k) => (k in storage ? storage[k] : null) },
  });
  vm.runInContext(read('legacy/old-prefs.js'), ctx);
  vm.runInContext(read('early.js'), ctx);
  return ctx;
}
/** Style list from styles.js. @returns {string[][]} */
function stylesList() {
  const text = read('styles.js'), i = text.indexOf('const STYLES_LIST = ');
  return vm.runInNewContext(`(${text.slice(i + 'const STYLES_LIST = '.length, text.indexOf('\n];', i) + 2)})`);
}

test('Stil-Liste: Layerholm vorn, alle zehn bisherigen Stile noch da, Liste gleich EARLY_STYLES', () => {
  const list = stylesList().map((e) => e[0]);
  assert.equal(list[0], 'layerholm');
  assert.equal(list.length, 11);
  for (const old of OLD_STYLES) assert.ok(list.includes(old), `${old} fehlt`);
  const early = earlyRun().EARLY_STYLES;
  assert.deepEqual([...list.filter((s) => s !== 'standard')].sort(), [...early].sort());
});

// source guard: stylesheet contract, every style needs CSS rules and every referenced image must be shipped
test('CSS: jeder Stil hat Regeln und eine Kachel; die Bilder des Layerholm-Blocks liegen in public/', () => {
  for (const s of earlyRun().EARLY_STYLES) {
    assert.ok(CSS.includes(`[data-style="${s}"]`), `[data-style="${s}"] fehlt`);
    assert.ok(CSS.includes(`.stl-p-${s}`), `.stl-p-${s} fehlt`);
  }
  const block = CSS.slice(CSS.indexOf('Style "Layerholm" (final version'));
  const images = [...block.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(images.length >= 3);
  for (const b of images) assert.ok(fs.existsSync(path.join(PUBLIC, b)), `${b} fehlt in public/`);
});

/** Value of a variable from the Layerholm block. @param {string} selektor start of the block @param {string} name @returns {string} */
function variable(selektor, name) {
  const start = CSS.indexOf(`${selektor} {`);
  // source guard: stylesheet contract, the Layerholm block must exist
  assert.ok(start >= 0, selektor);
  const end = CSS.indexOf('}', start), m = new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(CSS.slice(start, end));
  // source guard: stylesheet contract, the block defines every checked variable
  assert.ok(m, `${name} in ${selektor}`);
  return m[1];
}
/**
 * Check all text pairs of a Layerholm block (light or dark).
 * @param {any} early environment of early.js (earlyRgb, earlyContrast)
 * @param {string} selektor start of the block
 * @returns {void}
 */
function contrastsCheck(early, selektor) {
  /** Contrast of two variables. @param {string} x @param {string} y @returns {number} */
  const contrast = (x, y) => early.earlyContrast(early.earlyRgb(variable(selektor, x)), early.earlyRgb(variable(selektor, y)));
  const reasons = ['--bg', '--surface', '--surface-2'], colors = ['--text', '--muted', '--accent', '--warn', '--danger', '--ok'];
  for (const reason of reasons) {
    // source guard: contrast limits of the colours in style.css
    for (const color of colors) assert.ok(contrast(color, reason) >= 4.5, `${selektor} ${color} auf ${reason}: ${contrast(color, reason).toFixed(2)}`);
  }
  // source guard: contrast limits of the colours in style.css
  assert.ok(contrast('--accent-text', '--accent') >= 4.5, 'Schrift auf Akzent');
  // source guard: contrast limits of the colours in style.css
  assert.ok(contrast('--accent', '--accent-soft') >= 4.5, 'Akzent auf Akzent-hell');
  // source guard: contrast limits of the colours in style.css
  assert.ok(contrast('--lh-side-text', '--lh-side') >= 4.5, 'Seitenleiste');
  // source guard: contrast limits of the colours in style.css
  assert.ok(contrast('--lh-focus', '--surface') >= 3, 'Fokusrahmen');
}
test('Kontraste Layerholm hell und dunkel: Text 4,5 : 1, Bedienelemente 3 : 1', () => {
  const early = earlyRun();
  contrastsCheck(early, ':root[data-style="layerholm"]');
  contrastsCheck(early, ':root[data-style="layerholm"][data-dark]');
});

/** Fresh database with the schema. @returns {DatabaseSync} */
function newDb() {
  const db = new DatabaseSync(':memory:');
  setupSchema(/** @type {any} */ (db));
  return db;
}
/** style_default from the database. @param {DatabaseSync} db @returns {string} */
function styleStandard(db) {
  return JSON.parse(/** @type {{ value: string }} */ (db.prepare("SELECT value FROM settings WHERE key = 'style_default'").get()).value);
}

test('Standard-Stil: neue Installation bekommt layerholm, zweiter Start ändert nichts', () => {
  const db = newDb();
  assert.equal(styleStandard(db), 'layerholm');
  db.prepare("UPDATE settings SET value = '\"standard\"' WHERE key = 'style_default'").run();
  setupSchema(/** @type {any} */ (db));
  assert.equal(styleStandard(db), 'standard', 'zweiter Start überschreibt die Wahl nicht');
});

test('Standard-Stil: bestehende Installation (Einstellungen ohne style_default) behält standard', () => {
  const db = newDb();
  db.prepare("DELETE FROM settings WHERE key = 'style_default'").run(); // state before the update
  setupSchema(/** @type {any} */ (db));
  assert.equal(styleStandard(db), 'standard');
});

/** data-style after the early script. @param {Record<string, string>} s localStorage @returns {string|undefined} */
function style(s) { return earlyRun(s).rootEl.dataset.style; }
test('Gerät behält seine Wahl; ohne Wahl gilt der Standard der Installation (frühes Skript)', () => {
  assert.equal(style({ uiPref: '{"style":"glass"}', uiStyleDefault: '"layerholm"' }), 'glass');
  assert.equal(style({ uiPref: '{}', uiStyleDefault: '"layerholm"' }), 'layerholm');
  assert.equal(style({ uiStyleDefault: '"layerholm"' }), 'layerholm');
  assert.equal(style({ uiPref: '{"theme":"dark","style":"standard"}', uiStyleDefault: '"layerholm"' }), undefined, 'standard = kein data-style');
  assert.equal(style({ uiPref: '{}' }), undefined, 'ohne Merker: Klassisch');
  assert.equal(style({ uiPref: '{}', uiStyleDefault: '"gibtsnicht"' }), undefined);
});

/**
 * displayAdoptDefaultStyle from appearance.js with dummies.
 * @param {Record<string, any>} uiPref stored appearance of this device
 * @param {string} style style in memory (displayUiPref.style)
 * @returns {{ ctx: any, storage: Record<string, any>, applied: number }}
 */
function adoptRun(uiPref, style) {
  /** Counts calls of displayApplyUiPref. @returns {void} */
  function count() { ctx.applied++; }
  const storage = /** @type {Record<string, any>} */ ({ uiPref });
  const ctx = vm.createContext({
    store: storeStub(storage),
    DISPLAY_STYLES: earlyRun().EARLY_STYLES, displayUiPref: { style }, applied: 0,
    displayApplyUiPref: count, displayApplyBg: nothing,
  });
  vm.runInContext(cut(read('appearance.js'), 'function displayAdoptDefaultStyle'), ctx);
  return { ctx, storage: storage, applied: () => ctx.applied };
}
test('displayAdoptDefaultStyle: Gerät ohne Wahl übernimmt, Gerät mit Wahl bleibt', () => {
  const without = adoptRun({}, 'standard');
  without.ctx.displayAdoptDefaultStyle({ style_default: 'layerholm' });
  assert.equal(without.ctx.displayUiPref.style, 'layerholm');
  assert.equal(without.storage.uiStyleDefault, 'layerholm');
  assert.equal(without.applied(), 1);
  const withValue = adoptRun({ style: 'glass' }, 'glass');
  withValue.ctx.displayAdoptDefaultStyle({ style_default: 'layerholm' });
  assert.equal(withValue.ctx.displayUiPref.style, 'glass');
  assert.equal(withValue.storage.uiStyleDefault, 'layerholm', 'Merker wird trotzdem gespeichert');
  const old = adoptRun({}, 'standard');
  old.ctx.displayAdoptDefaultStyle({ style_default: 'standard' });
  assert.equal(old.ctx.displayUiPref.style, 'standard');
  assert.equal(old.applied(), 0);
  const nonsense = adoptRun({}, 'standard');
  nonsense.ctx.displayAdoptDefaultStyle({ style_default: '<x>' });
  assert.equal(nonsense.storage.uiStyleDefault, undefined);
});

/**
 * translucent-glass data attribute after the early script.
 * @param {Record<string, any>} pref stored appearance
 * @param {string} [def] default style of the installation
 * @returns {string|undefined}
 */
function glass(pref, def = '') {
  return earlyRun({ uiPref: JSON.stringify(pref), ...(def ? { uiStyleDefault: JSON.stringify(def) } : {}) }).rootEl.dataset.lhGlass;
}
test('Schalter „durchscheinend“: data-lh-glass nur mit Layerholm und eingeschaltetem Schalter, auch nach Neuladen', () => {
  assert.equal(glass({ style: 'layerholm', lhGlass: true }), '1');
  assert.equal(glass({ style: 'layerholm', lhGlass: false }), undefined);
  assert.equal(glass({ style: 'layerholm' }), undefined);
  assert.equal(glass({ style: 'glass', lhGlass: true }), undefined, 'anderer Stil: kein Attribut');
  assert.equal(glass({ lhGlass: true }), undefined, 'Klassisch');
  assert.equal(glass({ lhGlass: true }, 'layerholm'), '1', 'Standard-Stil Layerholm zählt');
});

test('Schalter wird mit der Darstellung gespeichert (displayUiPref.lhGlass) und im Auswahlfeld nur bei Layerholm gezeigt', () => {
  const storage = /** @type {Record<string, any>} */ ({});
  const ctx = vm.createContext({
    store: storeStub(storage), displayUiPref: { style: 'layerholm', lhGlass: true },
    displayApplyUiPref: nothing, displayApplyBg: nothing,
  });
  vm.runInContext(cut(read('appearance.js'), 'function displayStoreUiPref'), ctx);
  ctx.displayStoreUiPref();
  assert.equal(storage.uiPref.lhGlass, true);
  assert.equal(earlyRun({ uiPref: JSON.stringify(storage.uiPref) }).rootEl.dataset.lhGlass, '1');
  for (const style of ['layerholm', 'glass', 'standard']) {
    const page = vm.createContext({ displayUiPref: { style, lhGlass: false } });
    const html = vm.runInContext(`${read('styles.js').match(/^const stylesLhGlassHtml = [\s\S]*?<\/label>`;/m)[0]}\nstylesLhGlassHtml()`, page);
    assert.equal(/id="stl-lhglas-row" hidden/.test(html), style !== 'layerholm', style);
  }
});

test('Klick auf eine Stil-Kachel zeigt oder versteckt den Schalter „durchscheinend“ und speichert die Wahl', () => {
  const row = { hidden: true }, clicks = /** @type {Record<string, Function>} */ ({}), saved = /** @type {string[]} */ ([]);
  /** Style tile with the name of the style. @param {string} style @returns {any} */
  const tile = (style) => ({ dataset: { style }, classList: { toggle: nothing },
    /** Stand-in of the page: addEventListener. */
    addEventListener: (/** @type {string} */ _t, /** @type {Function} */ fn) => { clicks[style] = fn; } });
  const tiles = [tile('layerholm'), tile('glass')], pref = { style: 'standard' };
  const ctx = vm.createContext({
    $: (/** @type {string} */ sel) => (sel === '#stl-lhglas-row' ? row : { addEventListener: nothing }),
    $$: (/** @type {string} */ sel) => (sel === '[data-style]' ? tiles : []),
    displayUiPref: pref, displayStoreUiPref: () => saved.push(pref.style), displayWireDevice: nothing, stylesWire: nothing,
  });
  vm.runInContext(['function displayWireChoice', 'function displayWireLookChoices'].map((n) => cut(read('appearance.js'), n)).join('\n'), ctx);
  ctx.displayWireLookChoices({});
  clicks.layerholm();
  assert.equal(row.hidden, false);
  clicks.glass();
  assert.equal(row.hidden, true);
  assert.deepEqual(saved, ['layerholm', 'glass']);
});

test('Leistenfarbe (theme-color): Layerholm hell Sand, dunkel Schwarz-Petrol; andere Stile unverändert', () => {
  const ctx = vm.createContext({});
  vm.runInContext(`${read('appearance.js').match(/const DISPLAY_BAR_COLORS = [^\n]+/)[0]}\n${cut(read('appearance.js'), 'function displayBarColor')}`, ctx);
  assert.equal(ctx.displayBarColor('layerholm', false), '#F5F1E8');
  assert.equal(ctx.displayBarColor('layerholm', true), '#0B181B');
  assert.equal(ctx.displayBarColor('night', true), '#000000');
  assert.equal(ctx.displayBarColor('glass', false), '#f4f5f4');
  assert.equal(ctx.displayBarColor('standard', true), '#0f1312');
});

// source guard: manifest and index.html contract, icons must be named and shipped
test('Symbole: Manifest nennt maskable und any getrennt', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.deepEqual(manifest.icons.filter((i) => i.purpose === 'maskable').map((i) => i.src), ['icon-maskable-512.png']);
  for (const i of manifest.icons) assert.ok(fs.existsSync(path.join(PUBLIC, i.src)), `${i.src} fehlt`);
  assert.equal(manifest.theme_color, '#0F5C68');
  assert.match(read('index.html'), /rel="icon" href="layerholm-favicon\.svg"/);
  assert.match(read('index.html'), /rel="apple-touch-icon" href="apple-touch-icon\.png"/);
  assert.ok(fs.existsSync(path.join(PUBLIC, 'apple-touch-icon.png')));
});
