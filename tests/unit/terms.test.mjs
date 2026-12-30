// Unit tests: terms (lib/core/terms.js and public/terms.js): name of the multicolor unit per device, a single
// untested notice, and that nowhere in the program a different wording appears for "not tested on a real device".
// Usage: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { MULTICOLOR_NEUTRAL, UNTESTED_TEXT, UNTESTED_OUTLETS, UNTESTED_IDLE_OFF, UNTESTED_SCALE_CHIP, BILLING_BETA_TEXT, CHECKED,
multicolorNameDetermine, multicolorNameFromModel, multicolorBend, multicolorSource, largeUnitOf,
  multicolorText,
  multicolorNameNow, isStandardUnit, SLOT_KIND_TYPES, UNTESTED_BLUETOOTH_SCANNER, UNTESTED_OWN_DRYER, UNTESTED_EMERGENCY, UNTESTED_POWER_BUTTON,
} from '../../layerholm/lib/core/terms.js';
import { FEATURES } from '../../layerholm/lib/core/features.js';
import { PRINTER_TYPES, PRINTER_MODELS } from '../../layerholm/lib/printers/printer-types.js';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
const PUBLIC = path.join(APP, 'public');
const ctx = vm.createContext({});
for (const f of ['terms.js', 'printer-drawings.js']) vm.runInContext(fs.readFileSync(path.join(PUBLIC, f), 'utf8'), ctx, { filename: f });
/** Run code in the browser context. @param {string} code @returns {any} */
const browser = (code) => vm.runInContext(code, ctx);

test('Browser und Server haben dieselben Begriffe', () => {
  assert.equal(browser('TERMS_NEUTRAL'), MULTICOLOR_NEUTRAL);
  assert.equal(browser('TERMS_UNCHECKED'), UNTESTED_TEXT);
  assert.equal(browser('TERMS_UNCHECKED_OUTLETS'), UNTESTED_OUTLETS);
  assert.equal(browser('TERMS_UNCHECKED_IDLE_OFF'), UNTESTED_IDLE_OFF);
  assert.equal(browser('TERMS_UNCHECKED_SCALE_CHIP'), UNTESTED_SCALE_CHIP);
  assert.equal(browser('TERMS_BILLING_BETA'), BILLING_BETA_TEXT);
  assert.equal(browser('TERMS_UNCHECKED_BLUETOOTH_SCANNER'), UNTESTED_BLUETOOTH_SCANNER);
  assert.equal(browser('TERMS_UNCHECKED_OWN_DRYER'), UNTESTED_OWN_DRYER);
  assert.equal(browser('TERMS_UNCHECKED_EMERGENCY'), UNTESTED_EMERGENCY);
  assert.equal(browser('TERMS_UNCHECKED_POWER_BUTTON'), UNTESTED_POWER_BUTTON);
  /** Equal by JSON form. @param {any} a @param {any} b */
  const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
  same(browser('TERMS_CHECKED_PRINTER'), CHECKED.printers);
  same(browser('TERMS_CHECKED_UNITS'), CHECKED.units);
  same(browser('TERMS_CHECKED_OUTLETS'), CHECKED.outlets);
});

test('Name der Mehrfarb-Einheit: Bambu AMS, Creality CFS, sonst neutral', () => {
  assert.equal(browser('termsMulticolorOfModel("H2C")'), 'AMS');
  assert.equal(browser('termsMulticolorOfModel("P1S")'), 'AMS');
  assert.equal(browser('termsMulticolorOfModel("K2PLUS")'), 'CFS');
  assert.equal(browser('termsMulticolorOfModel("VORON")'), MULTICOLOR_NEUTRAL);
  assert.equal(browser('termsMulticolorOfModel("")'), MULTICOLOR_NEUTRAL);
});

test('vier Fächer in Reihe: AMS, CFS, MMU und Toolchanger, nicht HT, 3H oder extern; Browser wie Server', () => {
  const types = ['AMS', 'AMS 2 Pro', 'AMS Lite', 'AMS HT', 'AMS 3H', 'Extern', '', ...Object.values(SLOT_KIND_TYPES)];
  for (const type of types) assert.equal(browser(`termsStandardUnit(${JSON.stringify(type)})`), isStandardUnit(type), type);
  assert.deepEqual(types.filter(isStandardUnit), ['AMS', 'AMS 2 Pro', 'AMS Lite', 'CFS', 'MMU', 'Toolchanger']);
});

test('geprüft sind nur H2C, AMS HT, AMS 2 Pro und Shelly', () => {
  /** Ask the browser function. @param {string} kind @param {string} id @returns {boolean} */
  const checked = (kind, id) => browser(`termsChecked(${JSON.stringify(kind)}, ${JSON.stringify(id)})`);
  assert.ok(checked('printer', 'H2C'));
  for (const m of ['P1S', 'X1C', 'A1', 'K2', 'VORON', 'MK4', 'PRO2', '']) assert.ok(!checked('printer', m), m);
  assert.ok(checked('unit', 'AMS HT') && checked('unit', 'AMS 2 Pro'));
  for (const t of ['AMS', 'AMS lite', 'CFS']) assert.ok(!checked('unit', t), t);
  assert.ok(checked('outlet', 'shelly'));
  for (const t of ['tasmota', 'fritz', 'ha']) assert.ok(!checked('outlet', t), t);
  assert.equal(browser('termsUncheckedHtml("printer", "H2C")'), '');
  assert.match(browser('termsUncheckedHtml("printer", "K2")'), /Nicht an echtem Gerät geprüft\./);
  assert.match(browser('termsUncheckedHtml("always")'), /Nicht an echtem Gerät geprüft\./);
});

test('Druckerschnittstellen ohne geprüftes Gerät tragen den einen Hinweis; Bambu nicht', () => {
  /** Hint text of the interface. @param {string} id @returns {string} */
  const hint = (id) => browser(`drawingIface(${JSON.stringify(id)}).hint`);
  for (const id of ['moonraker', 'octoprint', 'prusalink', 'creality', 'raise3d']) assert.ok(hint(id).includes(UNTESTED_TEXT), id);
  assert.ok(!hint('bambu').includes(UNTESTED_TEXT));
});

/**
 * All text files of the app, excluding the manual PDF and libraries.
 * @param {string} dir
 * @returns {string[]}
 */
function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'vendor' || e.name === 'node_modules' ? [] : files(p);
    return /\.(js|html)$/.test(e.name) ? [p] : [];
  });
}

test('kein zweiter Wortlaut für „nicht an echtem Gerät geprüft“ in Oberfläche und Funktionsliste', () => {
  const old = /noch nicht an (einem|jedem) (echten )?(Gerät|Modell)|nur mit Attrappe getestet|Am echten Gerät noch nicht|nur gegen Diagnosedaten|Noch nicht an einer echten/i;
  const hit = [];
  for (const f of [...files(PUBLIC), ...files(path.join(APP, 'lib'))]) {
    if (f.endsWith('terms.js')) continue;
    fs.readFileSync(f, 'utf8').split('\n').forEach((z, i) => { if (old.test(z) && !/^\s*(\/\/|\*|\/\*)/.test(z)) hit.push(`${path.relative(APP, f)}:${i + 1}`); });
  }
  assert.deepEqual(hit, []);
  for (const f of FEATURES) assert.doesNotMatch(f.description || '', old, f.key);
  for (const t of Object.values(PRINTER_TYPES)) assert.doesNotMatch(t.name, /Testphase/, t.name);
});

test('sichtbare Texte nennen die Mehrfarb-Einheit nicht pauschal „AMS“ (Ausnahme: je Gerät gewählt)', () => {
  // The feature list and the types are server texts without a device: the neutral name must appear there.
  for (const f of FEATURES) {
    if (['ams_slot_edit', 'bambu_send'].includes(f.key)) continue; // Bambu features: AMS is the correct name here
    const text = `${f.title} ${f.description || ""}`;
    if (!/Bambu|CFS/.test(text)) assert.doesNotMatch(text, /bAMSb/, f.key);
  }
});

// source guard: texts. An "untested" hint that must be gone (owner 09.12.) and the tab label "AMS/CFS" in both places it is written
test('NFC nutzt der Inhaber am echten Gerät: kein Ungeprüft-Hinweis; Reiter heißt „AMS/CFS“ (Inhaber 09.12.)', () => {
  for (const f of ['nfc.js', 'spool-card.js']) {
    const s = fs.readFileSync(path.join(PUBLIC, f), 'utf8');
    const nfcPart = f === 'nfc.js' ? s : s.slice(s.indexOf('hitzefeste Tags'), s.indexOf('hitzefeste Tags') + 200);
    assert.ok(!/termsUncheckedHtml\(.always.\)/.test(nfcPart), `${f}: NFC ohne Ungeprüft-Hinweis`);
  }
  const strip = fs.readFileSync(path.join(PUBLIC, 'tabbar.js'), 'utf8');
  assert.match(strip, /\['ams', 'AMS\/CFS',/);
  assert.match(fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8'), /<span>AMS\/CFS<\/span>/);
});

// ---- Name of the multicolor unit by the configured printers (owner's wish: Bambu only, AMS should appear everywhere) ----

/** Name in the browser with state set. @param {string[]} models @param {string} [choice] @returns {string} */
const browserName = (models, choice) => browser(
  `state = { printers: ${JSON.stringify(models.map((model) => ({ model })))}, settings: ${JSON.stringify(choice ? { multicolor_name: choice } : {})} }; termsName()`);

const CASES = /** @type {Array<[string, string[], string|undefined, string]>} */ ([
  ['nur Bambu → AMS', ['H2C'], undefined, 'AMS'],
  ['mehrere Bambu → AMS', ['H2C', 'P1S', 'A1M'], 'auto', 'AMS'],
  ['nur Creality mit CFS → CFS', ['K2', 'K2PLUS'], undefined, 'CFS'],
  ['gemischt Bambu und Prusa → neutral', ['H2C', 'MK4'], undefined, MULTICOLOR_NEUTRAL],
  ['gemischt Bambu und CFS → neutral', ['H2C', 'K2'], undefined, MULTICOLOR_NEUTRAL],
  ['kein Drucker → neutral', [], undefined, MULTICOLOR_NEUTRAL],
  ['nur Prusa (keine Mehrfarb-Einheit) → neutral', ['MK4'], undefined, MULTICOLOR_NEUTRAL],
  ['Einstellung CFS übersteuert Bambu', ['H2C'], 'cfs', 'CFS'],
  ['Einstellung AMS übersteuert gemischt', ['H2C', 'MK4'], 'ams', 'AMS'],
  ['Einstellung AMS übersteuert „kein Drucker“', [], 'ams', 'AMS'],
  ['Einstellung neutral übersteuert Bambu', ['H2C'], 'neutral', MULTICOLOR_NEUTRAL],
  ['unbekannte Einstellung zählt wie automatisch', ['H2C'], 'nonsense', 'AMS'],
]);

test('Name der Mehrfarb-Einheit nach Druckern und Einstellung (Server und Browser gleich)', () => {
  for (const [title, models, choice, expected] of CASES) {
    assert.equal(multicolorNameDetermine(models, choice), expected, 'Server: ' + title);
    assert.equal(browserName(models, choice), expected, 'Browser: ' + title);
  }
});

test('Reiter heißt AMS bei Bambu, CFS bei CFS und bleibt „AMS/CFS“ bei gemischt und ohne Drucker', () => {
  /** Tab in the browser. @param {string[]} m models @param {string} w choice @returns {string} */
  const tab = (m, w) => browser(`state = { printers: ${JSON.stringify(m.map((model) => ({ model })))}, settings: { multicolor_name: '${w}' } }; termsTab()`);
  assert.equal(tab(['H2C'], 'auto'), 'AMS');
  assert.equal(tab(['K2'], 'auto'), 'CFS');
  assert.equal(tab(['H2C', 'MK4'], 'auto'), 'AMS/CFS');
  assert.equal(tab([], 'auto'), 'AMS/CFS');
  assert.equal(tab(['H2C'], 'neutral'), 'AMS/CFS');
  assert.equal(tab(['MK4'], 'ams'), 'AMS');
});

test('Modell → Name: Server und Browser stimmen für jedes Druckermodell überein', () => {
  for (const m of PRINTER_MODELS) assert.equal(multicolorNameFromModel(m), browser(`termsMulticolorOfModel(${JSON.stringify(m)})`), m);
  assert.equal(multicolorNameFromModel(''), MULTICOLOR_NEUTRAL);
  assert.equal(multicolorNameFromModel('no-such'), MULTICOLOR_NEUTRAL);
});

test('Großes AMS je Modell: Server und Browser stimmen für jedes Druckermodell überein', () => {
  for (const m of [...PRINTER_MODELS, '', 'no-such', 'h3c']) {
    assert.deepEqual(JSON.parse(browser(`JSON.stringify(termsLargeUnitOf(${JSON.stringify(m)}) ?? String(termsLargeUnitOf(${JSON.stringify(m)})))`)),
      JSON.parse(JSON.stringify(largeUnitOf(m) ?? String(largeUnitOf(m)))), m);
  }
  assert.deepEqual([largeUnitOf('H3C'), largeUnitOf('P3C'), largeUnitOf('H2D'), largeUnitOf('')],
    [{ type: 'AMS 3H', slots: 9 }, { type: 'AMS 3P', slots: 7 }, null, undefined]);
});

// Sentence with the neutral word → sentence with AMS or CFS, with correct German inflection (AMS and CFS are neuter)
const INFLECTIONS = /** @type {Array<[string, string]>} */ ([
  ['In die Mehrfarb-Einheit legen', 'Ins AMS legen'],
  ['Rolle in die Mehrfarb-Einheit legen?', 'Rolle ins AMS legen?'],
  ['Rolle aus der Mehrfarb-Einheit genommen?', 'Rolle aus dem AMS genommen?'],
  ['Rolle in der Mehrfarb-Einheit erkannt', 'Rolle im AMS erkannt'],
  ['steckt in einer Mehrfarb-Einheit', 'steckt in einem AMS'],
  ['aus dieser Mehrfarb-Einheit nehmen', 'aus diesem AMS nehmen'],
  ['jedes Fach der Mehrfarb-Einheit', 'jedes Fach des AMS'],
  ['die Mehrfarb-Einheit trocknet', 'das AMS trocknet'],
  ['eine Mehrfarb-Einheit trocknet', 'ein AMS trocknet'],
  ['Keine Mehrfarb-Einheit eingerichtet', 'Kein AMS eingerichtet'],
  ['Neue Mehrfarb-Einheit / Halterung', 'Neues AMS / Halterung'],
  ['Drucker & Mehrfarb-Einheiten', 'Drucker & AMS'],
  ['In Mehrfarb-Einheiten (alle)', 'In AMS (alle)'],
  ['Fächer der Mehrfarb-Einheiten', 'Fächer der AMS'],
  ['bei der Mehrfarb-Einheit', 'beim AMS'],
  ['von der Mehrfarb-Einheit', 'vom AMS'],
  ['Mehrfarb-Einheit feucht ab', 'AMS feucht ab'],
  ['nichts davon', 'nichts davon'],
]);

test('Beugung: ins AMS, im AMS, aus dem AMS, in einem AMS … (Server und Browser gleich)', () => {
  for (const [before, after] of INFLECTIONS) {
    assert.equal(multicolorBend(before, 'AMS'), after, 'Server: ' + before);
    assert.equal(browser(`terms(${JSON.stringify(before)}, 'AMS')`), after, 'Browser: ' + before);
    assert.equal(multicolorBend(before, 'CFS'), after.replaceAll('AMS', 'CFS'), 'CFS: ' + before);
  }
});

test('Neutraler Name: Text bleibt unverändert', () => {
  for (const [before] of INFLECTIONS) {
    assert.equal(multicolorBend(before, MULTICOLOR_NEUTRAL), before);
    assert.equal(browser(`terms(${JSON.stringify(before)}, TERMS_NEUTRAL)`), before);
  }
});

test('Server-Meldung folgt Druckern und Einstellung (multicolorText über die eingetragene Quelle)', () => {
  assert.equal(multicolorNameNow(), MULTICOLOR_NEUTRAL); // neutral without a source
  let q = { models: ['H2C'], choice: 'auto' };
  multicolorSource(() => q);
  try {
    assert.equal(multicolorText('Rolle in die Mehrfarb-Einheit legen'), 'Rolle ins AMS legen');
    q = { models: ['H2C', 'MK4'], choice: 'auto' };
    assert.equal(multicolorText('Rolle in die Mehrfarb-Einheit legen'), 'Rolle in die Mehrfarb-Einheit legen');
    q = { models: ['H2C', 'MK4'], choice: 'ams' };
    assert.equal(multicolorText('Mehrfarb-Einheit nicht gefunden'), 'AMS nicht gefunden');
    multicolorSource(() => { throw new Error('Datenbank weg'); });
    assert.equal(multicolorText('Mehrfarb-Einheit nicht gefunden'), 'Mehrfarb-Einheit nicht gefunden'); // never an exception
  } finally { multicolorSource(/** @type {any} */ (null)); }
});

/**
 * All source files of the app (browser, server) with path.
 * @returns {string[]}
 */
const sources = () => [...files(PUBLIC), ...files(path.join(APP, 'lib')), path.join(APP, 'server.js')];

// Places with the fixed multicolor-unit wording that only pass through terms() on display or deliberately stay neutral:
// [file, text fragment of the line]
const DELIBERATE_NEUTRAL = [
  ['public/more.js', 'Defekte Drucker/Mehrfarb-Einheiten'], ['public/more.js', 'Verlauf und Kosten von Drucker und Mehrfarb-Einheit'], // tiles: moreTileText
  ['public/startpage.js', "['ams', 'Mehrfarb-Einheit']"], // Start page list: output goes through terms()
  ['public/storage.js', 'Kaufbelege (Drucker, Mehrfarb-Einheiten)'], // legend: terms(label)
  ['public/stock-tools.js', 'in der Mehrfarb-Einheit oft nur harte Sorten'], // advisor: terms(tip)
  ['public/tabbar.js', 'Rollen in der Mehrfarb-Einheit, Live-Ansicht'], // tile: toolbarTile
  ['public/settings.js', 'Name der Mehrfarb-Einheit<select'], ['public/settings.js', 'gemischt → Mehrfarb-Einheit'], // the selection itself
  ['lib/util/field-labels.js', "multicolor_name: 'Name der Mehrfarb-Einheit'"], // label of that selection in a message
  ['public/settings-printer.js', "' · keine Mehrfarb-Einheit'"], // per printer: model without a multicolor unit
];

test('Kein fester Wortlaut „Mehrfarb-Einheit“ im Programm außer über terms()/multicolorText() (sonst bliebe der Name bei Bambu neutral)', () => {
  // Term files, help and feature list pass through terms() on display
  const allowed = /(^|[\\/])(terms|help-data|help-faq-[12]|funktionen|features)\.js$/;
  const hit = [];
  for (const f of sources().filter((x) => !allowed.test(x))) {
    const rel = path.relative(APP, f).replaceAll(path.sep, '/');
    fs.readFileSync(f, 'utf8').split('\n').forEach((z, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(z)) return;
      const code = z.replace(/\s\/\/ .*$/, '').replace(/\/\*.*?\*\//g, '').replace(/(terms|multicolorText)\('[^']*'(, '[^']*')?\)/g, ''); // Calls with the word are fine
      if (code.includes('Mehrfarb-Einheit') && !DELIBERATE_NEUTRAL.some(([file, piece]) => file === rel && z.includes(piece))) hit.push(rel + ':' + (i + 1));
    });
  }
  assert.deepEqual(hit, []);
});
