// Unit tests: storage location rules and spot suggestion (public/locations.js: locationsRules, locationsAllowed, locationsSuggestions, locationsRuleFromForm).
// Request 30.11.2026: per storage location only new / only opened spools and specific materials; goods receipt and
// returning to stock suggest a suitable, non-full spot.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
const PLACES = [
  { id: 1, name: 'Regal neu', capacity: 10, only_status: 'new', materials: '' },
  { id: 2, name: 'Box PLA/PETG', capacity: 4, only_status: 'opened', materials: 'PLA, PETG' },
  { id: 3, name: 'Box TPU', capacity: 2, only_status: '', materials: 'TPU' },
  { id: 4, name: 'Kiste', capacity: null, only_status: '', materials: '' },
];
const state = { locations: PLACES, spools: [
  { status: 'opened', location: 'Box TPU', material: 'TPU' }, { status: 'opened', location: 'Box TPU', material: 'TPU 95A' },
  { status: 'opened', location: 'Box PLA/PETG', material: 'PLA Matte' },
] };
const BOX = PLACES[3];
let an = true, amsOn = true;
const ctx = vm.createContext({
  state, feat: (k) => (k === 'storage_rules' ? an : k !== 'ams' || amsOn), esc: (s) => String(s), sortAZ: (a, b) => String(a).localeCompare(String(b)),
  PAGES_NO_BREAK_SPACE: ' ', $$: () => [], document: { addEventListener() {} }, HTMLSelectElement: class {},
  locTree: () => PLACES.map((l) => ({ l, depth: 0 })),
  locEverything: () => [...state.locations, ...(state.accessoryLocations || [])],
  /**
   * Occupancy of a storage location from the spools in the test state.
   * @param {string} name storage location
   * @returns {{ used: number, direct: number, kids: number, cap: number, free: number|null }}
   */
  locUsage: (name) => {
    const l = PLACES.find((x) => x.name === name);
    const used = state.spools.filter((s) => s.location === name).length;
    return { used, direct: used, kids: 0, cap: l.capacity, free: l.capacity ? l.capacity - used : null };
  },
  Object, String, Set, Array, Number,
});
for (const file of ['locations.js', 'locations-unit.js']) vm.runInContext(fs.readFileSync(path.join(PUBLIC, file), 'utf8'), ctx, { filename: file });
/** Get a name from the script. @param {string} n */
const g = (n) => vm.runInContext(n, ctx);
/** Convert values from the vm environment into normal objects. @param {unknown} v */
const plain = (v) => JSON.parse(JSON.stringify(v));

test('Regeln: Status und Materialien', () => {
  const allowed = g('locationsAllowed');
  assert.equal(allowed(PLACES[0], 'PLA', 'new'), true);
  assert.equal(allowed(PLACES[0], 'PLA', 'opened'), false, 'nur neue Rollen');
  assert.equal(allowed(PLACES[1], 'PLA Matte', 'opened'), true, 'Grundmaterial PLA');
  assert.equal(allowed(PLACES[1], 'ABS', 'opened'), false, 'falsches Material');
  assert.equal(allowed(PLACES[1], 'PETG', 'new'), false, 'nur angebrochene');
  assert.equal(allowed(PLACES[3], 'ABS', 'new'), true, 'ohne Regeln alles');
  assert.equal(g('locationsRuleText')(PLACES[1]), 'nur angebrochene Rollen · nur PLA, PETG');
});

test('Vorschlag: angebrochenes PLA → Material-Box vor Kiste, nie „nur neue“', () => {
  const v = plain(g('locationsSuggestions')('PLA', 'opened'));
  assert.deepEqual(v.map((x) => x.name), ['Box PLA/PETG', 'Kiste']);
  assert.equal(v[0].free, 3);
});

test('Vorschlag: volle Box fällt raus, neue Rolle → Regal neu zuerst', () => {
  assert.deepEqual(plain(g('locationsSuggestions')('TPU', 'opened')).map((x) => x.name), ['Kiste'], 'Box TPU ist voll (2 von 2)');
  assert.deepEqual(plain(g('locationsSuggestions')('PETG', 'new')).map((x) => x.name), ['Regal neu', 'Kiste']);
});

test('Funktion aus: kein Vorschlag', () => {
  an = false;
  try { assert.deepEqual(plain(g('locationsSuggestions')('PLA', 'new')), []); } finally { an = true; }
});

test('Formular: Haken und Status werden zur Regel', () => {
  const r = plain(g('locationsRuleFromForm')({ only_status: 'opened', rulemat_0: 'PLA', rulemat_3: 'PETG', name: 'x' }));
  assert.deepEqual(r, { only_status: 'opened', materials: 'PLA, PETG' });
  assert.deepEqual(plain(g('locationsRuleFromForm')({ only_status: 'nonsense' })), { only_status: '', materials: '' });
});

test('Regel „nur neue Refills“: nur neue Refills, mit Material kombinierbar, vor „nur neue Rollen“', () => {
  PLACES.push({ id: 5, name: 'Refill-Regal', capacity: 6, only_status: 'refill_new', materials: 'PLA' });
  try {
    const allowed = g('locationsAllowed');
    assert.equal(allowed(PLACES[4], 'PLA Basic', 'new', true), true, 'neues PLA-Refill');
    assert.equal(allowed(PLACES[4], 'PLA', 'new', false), false, 'neue Rolle mit Spule');
    assert.equal(allowed(PLACES[4], 'PLA', 'opened', true), false, 'angebrochenes Refill');
    assert.equal(allowed(PLACES[4], 'PETG', 'new', true), false, 'falsches Material');
    assert.equal(allowed(PLACES[0], 'PLA', 'new', true), true, '„nur neue Rollen“ nimmt Refills weiter');
    assert.equal(g('locationsRuleText')(PLACES[4]), 'nur neue Refills · nur PLA');
    assert.deepEqual(plain(g('locationsSuggestions')('PLA', 'new', true)).map((x) => x.name), ['Refill-Regal', 'Regal neu', 'Kiste']);
    assert.deepEqual(plain(g('locationsSuggestions')('PLA', 'new')).map((x) => x.name), ['Regal neu', 'Kiste'], 'ohne Refill nie ins Refill-Regal');
    assert.deepEqual(plain(g('locationsRuleFromForm')({ only_status: 'refill_new', rulemat_0: 'PLA' })), { only_status: 'refill_new', materials: 'PLA' });
    assert.equal(g('locationsRules')({ only_status: '__proto__' }).status, '', 'unbekannter Wert = keine Regel');
  } finally { PLACES.pop(); }
});

test('Regel „nur Proben“: nur Proben dürfen hinein, Proben dürfen auch in andere Orte', () => {
  const drawer = { id: 6, name: 'Schublade', capacity: 20, only_status: 'sample', materials: '' };
  PLACES.push(drawer);
  try {
    const allowed = g('locationsAllowed');
    assert.equal(allowed(drawer, 'PLA', 'new', false, true), true);
    assert.equal(allowed(drawer, 'PLA', 'new', false, false), false, 'gewöhnliche Rolle nicht in die Schublade');
    assert.equal(allowed(PLACES[0], 'PLA', 'new', false, true), true, 'Probe in ein Regal ohne Probenregel bleibt erlaubt');
    assert.equal(g('locationsRuleText')(drawer), 'nur Proben');
    assert.deepEqual(plain(g('locationsRuleFromForm')({ only_status: 'sample' })), { only_status: 'sample', materials: '' });
    assert.equal(plain(g('locationsSuggestions')('PLA', 'new', false, { probe: true }))[0].name, 'Schublade', 'Proben zuerst in die Schublade');
    assert.ok(!plain(g('locationsSuggestions')('PLA', 'new', false)).some((v) => v.name === 'Schublade'), 'normale Rollen nie');
  } finally { PLACES.pop(); }
});

test('Fehler 05.12.: Eingang mit 5 Rollen, Platz mit Kapazität 4 schon belegt → nicht alle auf denselben Platz', () => {
  const allPlaces = PLACES.slice(), old = state.spools;
  const full = { id: 7, name: 'Voll', capacity: 4, only_status: '', materials: '' };
  const beside = { id: 8, name: 'Beside', capacity: 3, only_status: '', materials: '' };
  PLACES.splice(0, PLACES.length, full, beside);
  state.spools = [1, 2, 3, 4].map(() => ({ status: 'new', location: 'Voll', material: 'ABS' }));
  try {
    /** Spot suggestion for ABS with these options. @param {object} opts @returns {any[]} */
    const stock = (opts) => plain(g('locationsSuggestions')('ABS', 'new', false, opts));
    assert.deepEqual(stock({ quantity: 5 }).map((v) => v.name), ['Beside'], 'voller Platz fällt raus');
    assert.equal(stock({ quantity: 5 })[0].fits, false, 'aber 3 freie reichen nicht für 5');
    assert.deepEqual(stock({ occupied: { Beside: 3 } }), [], 'im selben Eingang schon vergebene Rollen zählen mit');
    assert.deepEqual(plain(g('locationsDistribute')('ABS', 'new', false, { quantity: 5 })), [{ name: 'Beside', n: 3 }, { name: '', n: 2 }],
      'Rest ohne Platz bleibt ohne Lagerort, nichts landet still auf dem vollen');
    PLACES.push(BOX);
    assert.deepEqual(plain(g('locationsDistribute')('ABS', 'new', false, { quantity: 5 })), [{ name: 'Kiste', n: 5 }], 'ein Platz ohne Grenze nimmt alle');
  } finally { PLACES.splice(0, PLACES.length, ...allPlaces); state.spools = old; }
});
test('Regal: Fächer getrennt von der Proben-Schublade („Proben 2/20“), nicht „23 von 21“', () => {
  const places = [{ id: 1, name: 'Regal', capacity: 21 }, { id: 2, name: 'Fach 1', parent_id: 1, parent_slots: 1 },
    { id: 3, name: 'Schublade', parent_id: 1, parent_slots: 1, only_status: 'sample', capacity: 20 }];
  const spools = [{ status: 'new', location: 'Regal' }, { status: 'new', location: 'Schublade' }, { status: 'new', location: 'Schublade' }];
  const source = fs.readFileSync(path.join(PUBLIC, 'stock-basics.js'), 'utf8');
  const excerpt = [/const locDirect = [\s\S]*?\.length\);/, /const locSampleDrawer = [\s\S]*?;\n/, /function locUsage\([\s\S]*?\n\}/].map((re) => source.match(re)[0]).join('\n');
  const own = vm.createContext({ state: { locations: places, spools }, Map, Set, Object });
  vm.runInContext(`const locByName = (n) => state.locations.find((l) => l.name === n) || null;\n${excerpt}\nglobalThis.locUsage = locUsage;`, own);
  const u = plain(vm.runInContext('locUsage("Regal")', own));
  assert.equal(u.kids, 1, 'nur Fach 1 belegt einen Platz, die Schublade nicht');
  assert.equal(u.used, 2);
  assert.deepEqual(u.samples, [{ name: 'Schublade', used: 2, cap: 20 }]);
  assert.equal(g('locationsSamplesText')(u), 'Proben (Schublade) 2/20');
  assert.equal(g('locationsSamplesText')({}), '', 'ohne Probenfach nichts');
});

test('Funktion aus: kein Vorschlag, Verteilen gibt alles ohne Lagerort zurück', () => {
  an = false;
  try {
    assert.deepEqual(plain(g('locationsSuggestions')('PLA', 'new', false, { quantity: 3 })), []);
    assert.deepEqual(plain(g('locationsDistribute')('PLA', 'new', false, { quantity: 3 })), [{ name: '', n: 3 }]);
  } finally { an = true; }
});
test('„Nur für“ mit mehreren Haken: ein Treffer reicht, alte Einzelwerte wie bisher', () => {
  const allowed = g('locationsAllowed');
  const shelf = { id: 9, name: 'Neu und Refill', only_status: 'new,refill_new', materials: '' };
  assert.equal(allowed(shelf, 'PLA', 'new', false), true, 'neue Rolle');
  assert.equal(allowed(shelf, 'PLA', 'new', true), true, 'neuer Refill');
  assert.equal(allowed(shelf, 'PLA', 'opened', false), false, 'angebrochen nicht');
  assert.equal(allowed({ only_status: 'opened,refill_new' }, 'PLA', 'new', true), true);
  assert.equal(allowed({ only_status: 'opened,refill_new' }, 'PLA', 'new', false), false);
  assert.equal(allowed({ only_status: 'new' }, 'PLA', 'new', true), true, '„neue Rollen“ nimmt wie bisher auch neue Refills');
  assert.equal(allowed({ only_status: 'opened,sample' }, 'PLA', '', false, true), true, 'Probe');
  assert.equal(allowed({ only_status: 'sample' }, 'PLA', 'new', false), false, 'nur Proben');
  assert.equal(g('locationsRuleText')(shelf), 'nur neue Rollen und neue Refills');
  assert.equal(g('locationsRuleText')({ only_status: 'new' }), 'nur neue Rollen');
});

test('„Nur für“: aus den Haken wird eine Kommaliste in fester Reihenfolge, Vorschlag und Punkte lesen sie', () => {
  const rule = g('locationsRuleFromForm');
  assert.equal(rule({ only_status_refill_new: 'refill_new', only_status_new: 'new' }).only_status, 'new,refill_new');
  assert.equal(rule({ name: 'x' }).only_status, '', 'nichts angehakt = alle Rollen');
  const form = g('locationsStatusChecks')('new,refill_new');
  assert.equal((form.match(/ checked/g) || []).length, 2, 'beide Haken gesetzt');
  assert.match(form, /neue Rollen, auch Refills/);
  /** Points of a place for a new ABS spool. */
  const points = (only, refill) => g('locationsSuggestionPoints')({ name: 'P', only_status: only }, 'ABS', 'new', refill);
  assert.ok(points('new,refill_new', true) > points('new', true), 'ein Platz für neue Refills geht vor');
  assert.equal(points('new,refill_new', false), points('new', false));
});

test('Regeln: der Server speichert genau die Werte, die das Fenster kennt', async () => {
  const { STATUS_RULES } = await import('../../layerholm/lib/inventory/storage-location-kind.js');
  assert.deepEqual(plain(g('LOCATIONS_STATUS_VALUES')), STATUS_RULES);
});

test('Vorlage: alles außer Name und Etiketten, Name mit der nächsten freien Zahl', () => {
  Object.assign(state, { accessoryLocations: [{ id: 30, name: 'Box 3' }] });
  PLACES.push({ id: 20, name: 'Box 1', capacity: 4, parent_id: 3, parent_slots: 2, is_dry: 1, only_status: 'new,refill_new', materials: 'PLA', only_accessories: 0, sort: 70 },
    { id: 21, name: 'box 2' });
  try {
    assert.equal(g('locationsNextName')('Box 1'), 'Box 4', 'Box 2 und Box 3 gibt es schon');
    assert.equal(g('locationsNextName')('Fach 09'), 'Fach 10');
    assert.equal(g('locationsNextName')('Kiste'), '');
    assert.equal(g('locationsNextName')('AMS A · Fach 1'), '', 'solche Namen lehnt der Server ab');
    assert.deepEqual(plain(g('locationsCopyOf')(PLACES.at(-2))), { only_accessories: 0, parent_id: 3, parent_slots: 2, capacity: 4, is_dry: 1,
      only_status: 'new,refill_new', materials: 'PLA', name: 'Box 4', from_id: 20 });
  } finally { PLACES.splice(-2); delete state.accessoryLocations; }
});

test('Name mit Mehrfarb-Einheit: Wörter und vorhandene Einheiten, nicht mitten im Wort', () => {
  Object.assign(state, { amsUnits: [{ id: 1, name: 'Box (links)', slots: 4 }, { id: 2, name: 'Filamentturm', slots: 4 }] });
  try {
    const hit = g('locationsNamesUnit');
    for (const name of ['AMS 2 Pro A', 'H2D, AMS: C-4', 'ams1', 'CFS-1', 'Regal neben dem Ams', 'MMU', 'ACE Pro', 'AMS_2', 'Box (links) 3', 'Regal am filamentturm']) {
      assert.equal(hit(name), true, name);
    }
    for (const name of ['Amsterdam', 'Damsel', 'Space', 'Face', 'CFSX', 'Regal 1', 'Box (rechts)', 'Filamentturmbau', 'Box links', '']) assert.equal(hit(name), false, name);
    state.amsUnits = [{ id: 3, name: 'Box 1', slots: 4 }];
    assert.equal(hit('Box 12'), false, 'eine andere Zahl ist nicht diese Einheit');
    amsOn = false;
    assert.equal(hit('AMS 2 Pro A'), false, 'ohne Funktion „ams“ kein Hinweis');
  } finally { amsOn = true; delete state.amsUnits; }
});
