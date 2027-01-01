// What each role and switch allows

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { FEATURES, isOn } from '../../layerholm/lib/core/features.js';
import { printerControl } from '../../layerholm/lib/printers/print-control.js';
import { allowed } from '../../layerholm/lib/auth/auth.js';
import { TABLES } from '../../layerholm/lib/db/tables.js';
import { source, cut, iconHtml } from './browser-source.mjs';
import { createSettingsForBrowser } from '../../layerholm/lib/core/settings.js';

// ---------- control security ----------
// Unit tests: safety of the printer control (item H, product liability): controlling functions off by default and with a warning when
// switching on, hard temperature limits, no command without a connection.
// No printer, no network: stubs in memory only.

/** Functions that send commands to printers or switch sockets – all off by default, all with a warning when switching on. */
const CONTROLLING = ['live_control', 'bambu_send', 'ams_slot_edit', 'direct_send', 'emergency_stop', 'smoke_alarm', 'dryer'];

test('steuernde Funktionen sind ab Werk aus', () => {
  for (const key of CONTROLLING) assert.equal(isOn({}, key), false, `${key} muss ab Werk aus sein`);
});

test('steuernde Funktionen haben eine Warnung mit Haftungshinweis', () => {
  for (const key of CONTROLLING) {
    const f = FEATURES.find((x) => x.key === key);
    assert.ok(f?.warning && /Verantwortung/.test(f.warning) && /Wirklich einschalten/.test(f.warning), `${key}: Warnung fehlt`);
  }
});

test('jede Funktion mit „Auf eigene Gefahr“ ist ab Werk aus und hat eine Warnung', () => {
  for (const f of FEATURES.filter((x) => /Auf eigene Gefahr/.test(x.description || ''))) {
    assert.equal(f.defaultOn, false, `${f.key}: defaultOn`);
    assert.ok(f.warning, `${f.key}: warnung`);
  }
});

/**
 * The switch handler of the settings page (featToggle from public/feature-switches.js), run with the real feature list; records questions and saves.
 * @param {string} key feature
 * @param {boolean} on state the click gives the box
 * @param {boolean} answer the answer to the question
 * @returns {Promise<{ checked: boolean, asked: string[], saved: any[] }>}
 */
async function clickSwitch(key, on, answer) {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public', 'feature-switches.js');
  const asked = [], saved = [], checkbox = { checked: on, dataset: { feat: key } };
  const handler = /^async function featToggle\(box, checkbox\) \{[\s\S]*?^\}/m.exec(fs.readFileSync(file, 'utf8'));
  // source guard: precondition only: the handler must be found to be cut out; the tests below run it
  assert.ok(handler, 'featToggle exists');
  /** The question to the user. @param {string} text @returns {boolean} */
  function confirm(text) { asked.push(text); return answer; }
  /** The save request. @param {...unknown} call @returns {Promise<object>} */
  async function api(...call) { saved.push(call); return {}; }
  /** Parts of the page that do not matter here. @returns {any[]} */
  function none() { return []; }
  /** The switch and what hangs on it (here: nothing). @param {string} k @param {boolean} v @returns {object} */
  function featWithDependent(k, v) { return { [k]: v }; }
  /** A failed save fails the test. @param {Error} e @returns {void} */
  function fail(e) { throw e; }
  const ctx = vm.createContext({ FEAT_BY_KEY: Object.fromEntries(FEATURES.map((f) => [f.key, f])), state: {}, confirm, api, fail, checkbox,
    featWithDependent, featSwitchSet: none, applyFeatures: none,
    featUpdateCounts: none, toast: none, featToggleText: none, $$: none, featPageNew: none });
  await vm.runInContext(`${handler[0]}\nfeatToggle({}, checkbox)`, ctx);
  return { checked: checkbox.checked, asked, saved: JSON.parse(JSON.stringify(saved)) };
}

test('die Oberfläche fragt vor dem Einschalten nach: Nein speichert nichts, Ja speichert, Ausschalten fragt nicht', async () => {
  for (const key of CONTROLLING) {
    const no = await clickSwitch(key, true, false);
    assert.deepEqual([no.asked.length, no.saved.length, no.checked], [1, 0, false], `${key}: nein`);
    const yes = await clickSwitch(key, true, true);
    assert.deepEqual([yes.asked.length, yes.saved, yes.checked], [1, [['PUT', 'settings', { ui: { features: { [key]: true } } }]], true], `${key}: ja`);
    const off = await clickSwitch(key, false, false);
    assert.deepEqual([off.asked.length, off.saved.length], [0, 1], `${key}: aus`);
  }
});

const KLIPPER = { id: 1, iface: 'moonraker', ip: '127.0.0.1:1' };
test('Temperaturgrenzen: zu heiß, negativ und Unsinn werden abgelehnt, bevor etwas gesendet wird', async () => {
  for (const [action, value] of [['nozzle', 321], ['nozzle', 400], ['bed', 121], ['nozzle', -1], ['bed', 'abc'], ['nozzle', '300; M112'], ['nozzle', 1e9]]) {
    await assert.rejects(() => printerControl(KLIPPER, null, action, value), /Temperatur 0 bis/, `${action} ${value}`);
  }
});

test('Bambu ohne Verbindung: kein Befehl', async () => {
  const bambu = { id: 2, iface: 'bambu', ip: '127.0.0.1', serial: 'X' };
  await assert.rejects(() => printerControl(bambu, null, 'stop'), /nicht verbunden/);
  await assert.rejects(() => printerControl(bambu, null, 'nozzle', 200), /nicht verbunden/);
  const separate = {
    /**
     * Dummy of a disconnected printer.
     * @returns {boolean} never – always throws
     */
    async commandAnswered() {
      throw new Error('Drucker ist nicht verbunden');
    },
  };
  await assert.rejects(() => printerControl(bambu, separate, 'bed', 60), /nicht verbunden/);
});

test('Bambu: Heizen geht nur als M104/M140 mit Zahl', async () => {
  const sent = [];
  const conn = {
    /**
     * Stub: remembers the command.
     * @param {any} p command
     * @returns {Promise<void>} sent
     */
    async commandAnswered(p) {
      sent.push(p);
    },
  };
  await printerControl({ id: 2, iface: 'bambu', ip: 'x' }, conn, 'nozzle', '215,4');
  await printerControl({ id: 2, iface: 'bambu', ip: 'x' }, conn, 'bed', 60);
  assert.deepEqual(sent.map((p) => p.print.param), ['M104 S215\n', 'M140 S60\n']);
  await assert.rejects(() => printerControl({ id: 2, iface: 'bambu', ip: 'x' }, conn, 'gcode', 1), /Unbekannte Aktion/);
  assert.equal(sent.length, 2);
});

// ---------- rights rating ----------
// Unit test: every API area has an explicit permission rating (audit run 9, J9-06). The permissions are a block list
// (lib/auth/auth.js allowed): workshop may do everything except ADMIN_ONLY/ADMIN_ALWAYS, an API key everything except API_NEVER. A new
// area would thus be silently open for workshop and API keys. This test reads all areas from
// lib/http/routes-table.js (simpleRoutes, areaHandler) and TABLES and demands an entry below for each – a new
// area without an entry is red; the rating must match allowed().

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'lib');

/**
 * Rating per area (writing, POST):
 *   workshop  – workshop may write, API key too
 *   admin     – admin only (ADMIN_ONLY/ADMIN_ALWAYS), API key of an admin may
 *   workshop-no-api / admin-no-api – additionally never with an API key (API_NEVER: switch, control, devices)
 */
const RATING = {
  workshop: ['alerts', 'ams', 'ams_units', 'archive', 'bot', 'caps', 'codes', 'costrates', 'costs', 'customers', 'printplus', 'dryadvice',
    'drylog', 'emptyspools', 'expenses', 'export', 'failreasons', 'color-table', 'filamentdb', 'forecast', 'hotends', 'hueforge', 'insights', 'stocktaking',
    'comfort', 'labels', 'stockplus', 'library', 'locations', 'mail', 'maintenance', 'nfc', 'order', 'planned', 'plates', 'printfiles', 'printreview',
    'prints', 'profiles', 'projectquote', 'projects', 'projectsummary', 'queue', 'invoices', 'repairs', 'review', 'monthreview', 'badges', 'traceback', 'scale', 'scale-kit',
    'shelfwarmers', 'license-hints', 'shipping', 'shop_groups', 'shopping', 'sorts', 'spool_tare', 'spools', 'spooltag', 'spoolusage', 'partial-spools', 'timefactor', 'ui',
    'usagestats', 'sales', 'what-costs', 'layers', 'timelapse', 'accessories', 'extra-fields', 'mixer', 'quotephoto', 'spoolphoto', 'products', 'own_kinds',
    'stock-summary',
    'slips'], // slips/defaults is for the admin only (auth.js ADMIN_ONLY, checked in tests/job-slip-test.mjs)
  admin: ['vat-prices', 'backups', 'receipt-archive', 'invitations', 'homeassistant', 'import', 'purchase-receipts', 'log', 'notify', 'offsite', 'printers', 'pv', 'settings',
    'backup-plan', 'spoolmanapi', 'status', 'storage', 'overhead_contributions', 'statuslight'],
  'admin-no-api': ['diagnosis', 'idle', 'power', 'update'],
  'workshop-no-api': ['glance', 'label-printers', 'pickup', 'printer', 'reprints', 'safety', 'waiting'],
};

/**
 * All areas the server knows: keys of the route tables (indented four spaces) and TABLES.
 * @returns {string[]}
 */
function areas() {
  const src = fs.readFileSync(path.join(LIB, 'http', 'routes-table.js'), 'utf8');
  const found = new Set(Object.keys(TABLES));
  for (const fn of ['simpleRoutes', 'areaHandler']) {
    const ab = src.indexOf(`function ${fn}`);
    // source guard: the route table is read on purpose, to list every API area so a new one cannot stay unrated; the ratings are checked by calling allowed()
    assert.ok(ab >= 0, `${fn} in routes-table.js`);
    const body = src.slice(ab, src.indexOf('\n}\n', ab));
    for (const m of body.matchAll(/^ {4}('[a-z0-9_-]+'|[a-z_][a-z0-9_]*):/gm)) found.add(m[1].replace(/'/g, ''));
  }
  return [...found].sort();
}

/** Rating of an area according to the table. @param {string} area @returns {string|undefined} */
const ratingFrom = (area) => Object.keys(RATING).find((k) => RATING[k].includes(area));

test('J9-06: jeder Bereich ist eingestuft', () => {
  const all = areas();
  assert.ok(all.length > 60, `Bereiche gefunden (${all.length})`);
  const without = all.filter((b) => !ratingFrom(b));
  assert.deepEqual(without, [], 'neuer Bereich: in EINSTUFUNG eintragen und in lib/auth/auth.js (ADMIN_ONLY/ADMIN_ALWAYS/API_NEVER) entscheiden');
});

test('J9-06: Einstufung passt zu den Rechten in lib/auth/auth.js', () => {
  for (const b of areas()) {
    const kind = ratingFrom(b) || '';
    assert.equal(allowed({ role: 'workshop' }, 'POST', [b]), kind.startsWith('workshop'), `${b}: Werkstatt schreiben (${kind})`);
    assert.equal(allowed({ role: 'admin', api: true }, 'POST', [b]), !kind.endsWith('no-api'), `${b}: API-Schlüssel schreiben (${kind})`);
    assert.equal(allowed({ role: 'view' }, 'POST', [b]), false, `${b}: Nur ansehen schreibt nie`);
  }
});

test('the preview of the bot answers with amounts: neither "view only" nor a reading key gets it', () => {
  for (const api of [false, true]) assert.equal(allowed({ role: 'view', api }, 'GET', ['bot', 'preview']), false, `key: ${api}`);
  assert.equal(allowed({ role: 'admin' }, 'GET', ['bot', 'preview']), true);
});

test('Vorschlag „Nächster Druck“ beantwortet nur ein Mensch, Rechnungsfragen zu fertigen Teilen sieht „Nur ansehen“ nicht', () => {
  assert.equal(allowed({ role: 'admin', api: true }, 'POST', ['queue', 'next']), false, 'key answers the proposal');
  assert.equal(allowed({ role: 'admin', api: true }, 'GET', ['queue', 'next']), true, 'key reads the proposal');
  assert.equal(allowed({ role: 'workshop' }, 'POST', ['queue', 'next']), true, 'workshop answers the proposal');
  for (const part of ['invoice', 'returns']) {
    assert.equal(allowed({ role: 'view' }, 'GET', ['products', part, '1']), false, `view: products/${part}`);
    assert.equal(allowed({ role: 'workshop' }, 'GET', ['products', part, '1']), true, `workshop: products/${part}`);
  }
  assert.equal(allowed({ role: 'view' }, 'GET', ['products', '1', 'moves']), true, 'view: bookings of a product');
});

test('A9b-03: gemeinsame Bilder (Hintergrund, eigene Druck-Grafik) ändert nur ein Admin, ansehen dürfen alle', () => {
  for (const part of ['background', 'image']) {
    for (const m of ['PUT', 'DELETE']) assert.equal(allowed({ role: 'workshop' }, m, ['ui', part]), false, `Werkstatt ${m} ui/${part}`);
    assert.equal(allowed({ role: 'workshop' }, 'GET', ['ui', part]), true, `Werkstatt GET ui/${part}`);
    assert.equal(allowed({ role: 'admin' }, 'PUT', ['ui', part]), true, `Admin PUT ui/${part}`);
  }
});

// ---------- function out status ----------
// Function switched off – which status? (concept 01.12., F4, owner decision; rule at the top of lib/core/feature-lock.js)
// If a whole area (first path part) belongs to the function → 404, as if it did not exist. If only one action in an otherwise
// visible area is off → 403 with a hint. New check point? Enter it here with its status.

/** Function check with the error directly after it */
const CHECK = /(?:featOn|featureOn|isOn)\(([^)]*)\)\)? ?throw new HttpError\((40[34])/g;

/** File|function → status (custom area 404, action in a visible area 403) */
const EXPECTED = {
  'receipt-archive.js|receipt_archive': 404, 'data-export.js|export': 404, 'print-wishes.js|wishes': 404, 'purchase-receipt.js|purchase_receipts': 404,
  'repair.js|repairs': 404, 'routes-stock.js|part_traceback': 404, 'routes-filament-data.js|hueforge': 404, 'what-costs.js|what_costs': 404,
  'label-printer.js|label_printer': 404, 'interface.js|': 404, 'routes-stock.js|merge_partial': 404,
  'notifications.js|tg_group': 403, 'custom-view.js|bottom_bar': 403, 'label-photo.js|label_photo': 403,
  'label-number.js|label_number': 403, 'monthly-report.js|monthly_report': 403,
  'gateway-pickup-routes.js|guest_gateway_pickup': 404,
  'gateway-guests.js|guest_gateway': 404,
  'gateway-catalog.js|guest_gateway_catalog': 404,
  'print-wishes.js|guest_gateway_photos': 404,
  'gateway-rebuild.js|guest_gateway': 404,
  'gateway-emergency.js|guest_gateway': 404,
  'gateway-guest-reset.js|guest_gateway_reset': 404,
  'gateway-wish-for-guest.js|guest_gateway': 404, 'gateway-wish-for-guest.js|guest_gateway_wish_for': 404, 'gateway-wish-for-guest.js|wishes': 404,
  'routes-printer.js|hotend_detect': 403, 'routes-mail.js|dunning': 403, 'routes-sales.js|feature': 403, 'own-clips.js|custom_clip': 403,
  'routes-printer.js|live_control': 403, 'routes-printer.js|ams_slot_edit': 403, 'routes-mail.js|email': 403, 'security.js|dryer': 403,
  'security.js|emergency_stop': 403, 'queue.js|direct_send': 403, 'queue-order.js|queue_order': 403, 'print-hints.js|print_hints': 403,
  'printer-memo.js|printer_memo': 403, 'printer-relocate.js|printer_relocate': 403, 'printer-sensors.js|printer_sensors': 403,
};

test('jede Prüfstelle „Funktion aus“ antwortet nach der Regel 404 (eigener Bereich) bzw. 403 (Aktion)', () => {
  const actual = {};
  for (const file of fs.readdirSync(LIB, { recursive: true }).map(String).filter((f) => f.endsWith('.js')).map((f) => f.replace(/\\/g, '/'))) {
    for (const m of fs.readFileSync(path.join(LIB, file), 'utf8').matchAll(CHECK)) {
      actual[`${path.posix.basename(file)}|${m[1].replace(/['"]/g, '').replace(/^.*,\s*/, '')}`] = Number(m[2]);
    }
  }
  assert.deepEqual(actual, EXPECTED);
});

// ---------- device view roles ----------
// "Ansicht für dieses Gerät" (phone, tablet, PC) lives in this browser only, so accounts without admin right reach it under
// "Mein Konto" too: the buttons are there and a click changes the view. Control: without the section no button exists.

const appearance = source('appearance.js'), device = source('device.js'), settings = source('settings.js');

/** Stands in for the functions of the page that play no part here. */
function nothing() {}
/** Render the settings page of an account without admin right and wire it. @returns {{ html: string, buttons: any[], chosen: string[] }} */
function ownAccount() {
  const chosen = [], view = { innerHTML: '' }, /** @type {any[]} */ buttons = [];
  /** Buttons with data-dev in the rendered page, each collecting its click listener. */
  const devButtons = () => [...view.innerHTML.matchAll(/data-dev="(\w+)"/g)].map(([, dev]) => ({
    dataset: { dev }, classList: { toggle: nothing },
    /** Label of the button. */
    querySelector: () => ({ textContent: dev }), click: null,
    /** Keep the click listener. @param {string} _t @param {Function} fn */
    addEventListener(_t, fn) { this.click = fn; },
  }));
  /** Group head of the settings page. @param {string} key */
  const grpOpen = (key) => `<details data-grp="${key}">`;
  /** Remember the chosen device view. @param {string} d */
  const deviceSet = (d) => chosen.push(d);
  /** Buttons for the device view, nothing else. @param {string} sel */
  const $$ = (sel) => { if (sel !== '[data-dev]') return []; if (!buttons.length) buttons.push(...devButtons()); return buttons; };
  const ctx = vm.createContext({ iconHtml, view, grpOpen, deviceSet, $$, grpClose: '</details>', grpWire: nothing, authAccountSettingsHtml: String,
    authWireAccountSettings: nothing, toast: nothing, deviceMode: String, $: Object, displayColorsHtml: () => '', stylesWire: nothing });
  const list = device.slice(device.indexOf('const DEVICE_DEVICES'), device.indexOf('];', device.indexOf('const DEVICE_DEVICES')) + 2);
  vm.runInContext([list, cut(device, 'function deviceChoiceHtml'), cut(appearance, 'function displayDeviceHtml'), 
    cut(appearance, 'function displayOwnGroupHtml'), cut(appearance, 'function displayWireChoice'),
    cut(appearance, 'function displayWireDevice'), cut(appearance, 'function displayWireLookChoices'),
    cut(settings, 'function settingsRenderOwnAccount'), 'settingsRenderOwnAccount();'].join('\n'), ctx);
  return { html: view.innerHTML, buttons, chosen };
}

test('without admin right: all three views are offered and a click sets them', () => {
  const { html, buttons, chosen } = ownAccount();
  assert.match(html, /data-grp="display"/);
  assert.match(html, /id="set-display"/, 'the jump target of the help (#settings?g=display&f=set-display) exists here too');
  assert.deepEqual(buttons.map((b) => b.dataset.dev), ['phone', 'tablet', 'pc']);
  for (const b of buttons) b.click();
  assert.deepEqual(chosen, ['phone', 'tablet', 'pc']);
});

// ---------- view paths ----------
// a11c-x2: "Nur ansehen" (view only) does not get to see the storage location of the library (setting lib_dir), the admin does.

test('publicSettings: lib_dir nur für den Admin, nicht für „Nur ansehen“', () => {
  /** @type {any} */
  const core = {};
  createSettingsForBrowser(core);
  const all = { lib_dir: '/srv/models', time_zone: 'UTC' };
  assert.equal(core.publicSettings(all, { id: 1, role: 'view' }).lib_dir, undefined);
  assert.equal(core.publicSettings(all, { id: 1, role: 'view' }).time_zone, 'UTC');
  assert.equal(core.publicSettings(all, { id: 2, role: 'admin' }).lib_dir, '/srv/models', 'Gegenprobe: Admin');
});
