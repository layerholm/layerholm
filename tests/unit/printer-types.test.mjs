// Unit tests: printer types (lib/printers/printer-types.js) against all lists that hold an entry per type (test run 8, J8-06).
// Run: node --test tests/unit/
// A new type in lib/printers/printer-types.js that is missing somewhere – or an entry somewhere without a type – gives a red test here:
//   Server: connection (printers/adapters/index.js LINKS), sending (print-send.js UPLOAD), control (print-control.js CONTROL)
//   Browser: setup (printer-drawings.js DRAWING_IFACES, DRAWING_MODELS), search dialog (settings.js
//   SETTINGS_PRINTER_PICK_MISSING), model suggestion (settings-events.js SETTINGS_EV_IFACE_DEFAULT_MODEL)
// "Cannot do that" is stated explicitly in the type list: send: null, controls: [].
// Also: if an entry is missing for a type, sending and controlling report that understandably instead of crashing with a TypeError.
// No printer, no network: all calls end before the first request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { PRINTER_TYPES, PRINTER_MODELS, printerType, sendSuffixes, suffixFits, sendTypesText } from '../../layerholm/lib/printers/printer-types.js';
import { LINKS, IFACES, ifaceOf, missingText } from '../../layerholm/lib/printers/adapters/index.js';
import { SEND_IFACES, UPLOAD, sendToPrinter } from '../../layerholm/lib/printers/print-send.js';
import { CONTROL, ACTIONS, controlCaps, printerControl } from '../../layerholm/lib/printers/print-control.js';
import { FEATURES } from '../../layerholm/lib/core/features.js';
import { iconHtml } from './browser-source.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
const TYPES = Object.keys(PRINTER_TYPES);
const SECRETS = ['ZUGANGSCODE', 'API_KEY', 'PASSWORT'];

/**
 * Load classic browser scripts into a shared vm environment (on loading they only define constants and functions).
 * @param {string[]} files file names in public/
 * @returns {(name: string) => any} reads a global constant
 */
function browserScripts(files) {
  const ctx = vm.createContext({ iconHtml });
  for (const file of files) vm.runInContext(fs.readFileSync(path.join(PUBLIC, file), 'utf8'), ctx, { filename: file });
  return (name) => vm.runInContext(name, ctx);
}
const browser = browserScripts(['terms.js', 'printer-drawings.js', 'settings.js', 'settings-events.js']);

/**
 * Sorted list for comparing sets.
 * @param {Iterable<string>} list
 * @returns {string[]}
 */
const sorted = (list) => [...list].sort();

/**
 * Waits for the rejection and checks that it is no TypeError and the message fits.
 * @param {Promise<any>} promise call
 * @param {RegExp} message expected message
 * @returns {Promise<void>}
 */
async function rejectsUnderstandableAb(promise, message) {
  await assert.rejects(promise, (e) => {
    assert.ok(!(e instanceof TypeError), `TypeError statt Meldung: ${e && e.message}`);
    assert.match(e.message, message);
    return true;
  });
}

test('Typ-Liste: jeder Typ hat alle Eigenschaften in gültiger Form', () => {
  for (const [id, t] of Object.entries(PRINTER_TYPES)) {
    assert.equal(typeof t.name, 'string', `${id}: name`);
    assert.ok(Number.isInteger(t.port) && t.port > 0, `${id}: port`);
    assert.ok(t.missing, `${id}: fehlt`);
    assert.ok(PRINTER_MODELS.includes(t.defaultModel), `${id}: standardModell ${t.defaultModel} ist kein bekanntes Modell`);
    assert.equal(typeof t.http, 'boolean', `${id}: http`);
    assert.ok(SECRETS.includes(t.secret), `${id}: geheimnis`);
    assert.deepEqual(sorted(Object.keys(t.fields)), ['code', 'serial', 'user'], `${id}: felder`);
    assert.ok(t.send === null || (t.send.name && t.send.extensions.length && t.send.extensions.every((e) => /^\.[a-z0-9.]+$/.test(e))), `${id}: senden`);
    assert.ok(Array.isArray(t.controls) && t.controls.every((a) => Object.hasOwn(ACTIONS, a)), `${id}: steuerung`);
    assert.ok(t.feature === null || FEATURES.some((f) => f.key === t.feature), `${id}: funktion ${t.feature} gibt es nicht`);
  }
});

test('Anbindung: jeder Typ hat eine, jede Anbindung hat einen Typ', () => {
  assert.deepEqual(sorted(Object.keys(LINKS)), sorted(TYPES));
  assert.deepEqual(sorted(Object.keys(IFACES)), sorted(TYPES));
  for (const id of TYPES) {
    assert.equal(typeof IFACES[id].create, 'function', `${id}: create`);
    assert.equal(typeof IFACES[id].configured, 'function', `${id}: configured`);
    assert.equal(missingText({ iface: id }), PRINTER_TYPES[id].missing);
    assert.equal(ifaceOf({ iface: id }), id);
  }
});

test('Senden: jeder Typ mit „senden“ hat einen Weg zum Hochladen, sonst keinen', () => {
  const withSend = TYPES.filter((id) => PRINTER_TYPES[id].send);
  assert.deepEqual(sorted(Object.keys(UPLOAD)), sorted(withSend), 'UPLOAD in lib/printers/print-send.js passt nicht zur Typ-Liste');
  assert.deepEqual(sorted(Object.keys(SEND_IFACES)), sorted(withSend));
  for (const id of withSend) assert.equal(SEND_IFACES[id].port, PRINTER_TYPES[id].port);
});

test('Steuerung: jeder Typ mit Aktionen hat einen Steuerweg, sonst keinen; controlCaps folgt der Liste', () => {
  const withControl = TYPES.filter((id) => PRINTER_TYPES[id].controls.length);
  assert.deepEqual(sorted(Object.keys(CONTROL)), sorted(withControl), 'CONTROL in lib/printers/print-control.js passt nicht zur Typ-Liste');
  for (const id of TYPES) assert.deepEqual(controlCaps(id), [...PRINTER_TYPES[id].controls]);
  assert.deepEqual(controlCaps('no-such'), []);
  assert.deepEqual(controlCaps('constructor'), []);
});

test('Browser: Einrichtung (DRAWING_IFACES) hat genau die Typen, mit denselben Feldern und Funktionsschaltern', () => {
  const ifaces = browser('DRAWING_IFACES');
  assert.deepEqual(Array.from(ifaces, (x) => x.id), TYPES, 'DRAWING_IFACES in public/printer-drawings.js passt nicht zur Typ-Liste (auch Reihenfolge)');
  for (const x of ifaces) {
    const t = PRINTER_TYPES[x.id];
    assert.equal(!!x.serial, t.fields.serial, `${x.id}: Seriennummer`);
    assert.equal(!!x.login, t.fields.user, `${x.id}: Benutzer`);
    assert.equal(!x.nocode, t.fields.code, `${x.id}: Code`);
    assert.equal(x.feat || null, t.feature, `${x.id}: Funktionsschalter`);
    assert.ok(x.name && x.addr && x.hint, `${x.id}: Beschriftungen`);
  }
});

test('Browser: Modelle (DRAWING_MODELS) = Server-Liste; Standardmodell passt zum Hersteller', () => {
  const models = browser('DRAWING_MODELS');
  assert.deepEqual(sorted(models.map((m) => m.id)), sorted(PRINTER_MODELS), 'DRAWING_MODELS und PRINTER_MODELS weichen ab');
  for (const id of TYPES) {
    const m = models.find((x) => x.id === PRINTER_TYPES[id].defaultModel);
    // Settings: Bambu gets Bambu models, all other types the generic designs (brand: 'other')
    assert.equal(m.brand === 'other', id !== 'bambu', `${id}: Standardmodell ${m.id}`);
  }
});

test('Browser: Suchdialog und Modellvorschlag kennen nur bekannte Typen (und der Suchdialog alle)', () => {
  assert.deepEqual(sorted(Object.keys(browser('SETTINGS_PRINTER_PICK_MISSING'))), sorted(TYPES),
    'SETTINGS_PRINTER_PICK_MISSING in public/settings.js passt nicht zur Typ-Liste');
  const suggestion = browser('SETTINGS_EV_IFACE_DEFAULT_MODEL');
  for (const [id, model] of Object.entries(suggestion)) {
    assert.ok(printerType(id), `SETTINGS_EV_IFACE_DEFAULT_MODEL: unbekannter Typ ${id}`);
    assert.ok(PRINTER_MODELS.includes(model), `SETTINGS_EV_IFACE_DEFAULT_MODEL: unbekanntes Modell ${model}`);
  }
});

test('Dateiendungen: wie vorher (Klipper/OctoPrint .gcode, PrusaLink auch .bgcode, ohne Groß/klein)', () => {
  assert.ok(suffixFits('moonraker', 'a.GCODE') && suffixFits('octoprint', 'a.gcode') && suffixFits('prusalink', 'a.bgcode'));
  assert.ok(!suffixFits('moonraker', 'a.bgcode') && !suffixFits('bambu', 'a.gcode') && !suffixFits('no-such', 'a.gcode'));
  assert.ok(!suffixFits('prusalink', 'a.gcode.3mf'));
  assert.deepEqual(sendSuffixes('creality'), []);
  assert.equal(sendTypesText(), 'Klipper, OctoPrint und PrusaLink');
  assert.equal(printerType('__proto__'), null);
});

test('Senden: unbekannter Typ, Typ ohne Senden, Typ ohne Hochladeweg → Meldung statt TypeError', async () => {
  await rejectsUnderstandableAb(sendToPrinter({ iface: 'no-such', ip: '' }, '-', 'a.gcode'), /Direkt senden geht nur bei Klipper, OctoPrint und PrusaLink/);
  await rejectsUnderstandableAb(sendToPrinter({ iface: 'bambu', ip: '' }, '-', 'a.gcode'), /Im Slicer öffnen/);
  await rejectsUnderstandableAb(sendToPrinter({ iface: 'prusalink', ip: '' }, '-', 'a.3mf'), /PrusaLink braucht eine \.gcode- oder \.bgcode-Datei/);
  const way = UPLOAD.octoprint;
  delete UPLOAD.octoprint;
  try {
    await rejectsUnderstandableAb(sendToPrinter({ iface: 'octoprint', ip: '' }, '-', 'a.gcode'), /Senden ist für OctoPrint noch nicht möglich/);
  } finally { UPLOAD.octoprint = way; }
});

test('Steuern: Typ ohne Steuerweg oder ohne Sende-Eintrag (J8-06) → Meldung statt TypeError', async () => {
  await rejectsUnderstandableAb(printerControl({ iface: 'no-such', ip: '' }, null, 'pause'), /Pausieren geht bei dieser Anbindung nicht/);
  await rejectsUnderstandableAb(printerControl({ iface: 'creality', ip: '' }, null, 'stop'), /Abbrechen geht bei dieser Anbindung nicht/);
  const control = CONTROL.moonraker;
  delete CONTROL.moonraker;
  try {
    await rejectsUnderstandableAb(printerControl({ iface: 'moonraker', ip: '' }, null, 'pause'), /Pausieren geht bei dieser Anbindung nicht/);
  } finally { CONTROL.moonraker = control; }
  // formerly: SEND_IFACES[cfg.iface].port – if the type was missing there, it gave "Cannot read properties of undefined"
  const send = SEND_IFACES.moonraker;
  delete SEND_IFACES.moonraker;
  try {
    await rejectsUnderstandableAb(printerControl({ iface: 'moonraker', ip: '' }, null, 'pause'), /Beim Drucker fehlt die Adresse/);
  } finally { SEND_IFACES.moonraker = send; }
});

test('Browser: the introduction of the printer settings names every type', () => {
  const list = browser('drawingIfaceList')();
  const words = ['Bambu Lab', 'Klipper', 'OctoPrint', 'PrusaLink', 'Creality', 'Raise3D', 'Elegoo', 'Flashforge'];
  for (const word of words) assert.ok(list.includes(word), `${word} missing in: ${list}`);
  assert.match(list, /, .* oder [^,]+$/);
  // the group of the settings page with its cards and forms left out
  const stubs = 'prnSetCardsHtml = prnSetAddUnitHtml = settingsPrinterGlobalFormHtml = settingsTimelapseFormHtml = () => "", feat = () => false';
  const group = browser(`${stubs}, settingsPrinterGroupHtml({}, [], [])`);
  assert.ok(group.includes(list), group);
});

test('Browser: "fetch the print file" shows only for types that can; the box keeps its stored value', async () => {
  for (const id of TYPES) {
    const nodes = new Map(), box = { checked: true };
    const form = { iface: { value: id }, ip: {}, code: { dataset: {}, closest: () => ({}) }, fetch: box, querySelectorAll: () => [],
      querySelector: (/** @type {string} */ selector) => nodes.get(selector) || nodes.set(selector, {}).get(selector) };
    browser('settingsEvApplyPrinterIface')(form, false);
    const can = ['bambu', 'moonraker', 'octoprint', 'prusalink'].includes(id);
    assert.equal(nodes.get('[data-ifonly="fetch"]').hidden, !can, id);
    assert.equal(box.checked, true, `${id}: the value stays`);
  }
  // the four others really cannot: their connection refuses
  for (const id of TYPES.filter((type) => ['creality', 'raise3d', 'elegoo', 'flashforge'].includes(type))) {
    const connection = LINKS[id].create({ getConfig: () => ({}), feat: () => false });
    await assert.rejects(() => connection.fetchFile({ name: 'x' }), /nicht abrufbar/, id);
  }
});

test('Browser: the filament switch shows only for Bambu models with two nozzles, or where an answer is stored', () => {
  /** Is the field hidden for this card? @param {string} model @param {string} [stored] @param {string} [iface] @returns {boolean} */
  const hidden = (model, stored = '', iface = 'bambu') => {
    const field = { hidden: false };
    browser('settingsEvShowTrackSwitch')({ iface: { value: iface }, model: { value: model }, track_switch: { value: stored }, querySelector: () => field });
    return field.hidden;
  };
  assert.deepEqual([hidden('P1S'), hidden(''), hidden('H2D'), hidden('P1S', 'no'), hidden('H2D', '', 'moonraker')], [true, true, false, false, true]);
});
