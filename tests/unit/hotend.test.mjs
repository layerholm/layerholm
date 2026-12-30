// Hotend suggestion and the question where a hotend went

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createPrintFiles } from '../../layerholm/lib/printing/print-files.js';
import { parse3mf } from '../../layerholm/lib/util/zip3mf.js';
import { parseGcode } from '../../layerholm/lib/printing/gcode-meta.js';
import { zipFiles } from '../../layerholm/lib/util/zip.js';
import { toolPlaces, liveNozzles, hotendSuggestion, SIDE_NAMES } from '../../layerholm/lib/printers/hotend-slot.js';
import { spoolLabel } from '../../layerholm/lib/util/util.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { putAway } from '../../layerholm/lib/printers/hotend-place.js';
import { createHotendDetection, replacedHotends, reportedHotends } from '../../layerholm/lib/printers/hotend-detection.js';

// ---------- hotend page ----------
// Hotend suggestion per tool slot (lib/printers/hotend-slot.js, suggestFor in lib/printing/print-files.js):
// H2C with E3D on the left and two nozzles in the changer on the right, file with filament left/right → correct hotends;
// toolchanger with 4 tools; single-head printer without slot data as before. Database in memory, no printers, no network.

/** Columns of the hotends table the tests create (the ones the suggestion reads). */
const HOTEND_COLUMNS = 'id INTEGER PRIMARY KEY, name TEXT, size REAL, flow TEXT, status TEXT, printer_id INTEGER, tool_slot INTEGER, changer INTEGER, slot_compartment INTEGER';

test('Regression Prüflauf 3 (F3-7): Datei nutzt rechts, nur links ist ein Hotend eingetragen → kein linkes Hotend, sondern Hinweis', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE hotends (${HOTEND_COLUMNS})`);
  db.prepare("INSERT INTO hotends VALUES (1, 'L', 0.4, 'Standard', 'installed', 1, 0, 0, NULL)").run();
  const r = hotendSuggestion(db, 1, [{ tool: 1, nozzle_diameter: 0.4 }], { model: 'H2D' });
  assert.ok(!r.ids.includes(1), JSON.stringify(r));
  assert.equal(r.hints.length, 1);
  assert.match(r.hints[0], /kein Hotend eingetragen/);
  // left as before
  assert.deepEqual(hotendSuggestion(db, 1, [{ tool: 0, nozzle_diameter: 0.4 }], { model: 'H2D' }).ids, [1]);
});

/**
 * Core with an in-memory database and one printer; live = live state of the connection (null = not connected).
 * @param {string} model printer model
 * @param {Record<string, any>|null} [live]
 * @returns {Record<string, any>} 'core' after createPrintFiles
 */
function coreForTest(model, live = null) {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.prepare("INSERT INTO printers (name, model) VALUES ('P1S', ?)").run(model);
  const pid = db.prepare('SELECT id FROM printers').get().id;
  const runtimes = new Map(live ? [[pid, { conn: { live: () => live, raw: () => ({}) } }]] : []);
  const core = {
    db, HttpError, PRINTFILES_DIR: '.', storage: {}, norm: (s) => String(s || '').toLowerCase().trim(), effRemaining: (s) => s.remaining_g, spoolLabel,
    late: { functionAn: () => false, mainPrinterId: () => pid, printerConfig: () => ({ model }), runtimes: () => runtimes },
  };
  createPrintFiles(core);
  return { core, db, pid };
}

/**
 * Create an installed hotend.
 * @param {DatabaseSync} db
 * @param {Record<string, any>} h columns
 * @returns {number} id
 */
function hotend(db, h) {
  const row = { name: 'Hotend', status: 'installed', size: 0.4, flow: 'Standard', printer_id: null, tool_slot: null, changer: 0, slot_compartment: null, ...h };
  return Number(db.prepare(`INSERT INTO hotends (name, status, size, flow, printer_id, tool_slot, changer, slot_compartment) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.name, row.status, row.size, row.flow, row.printer_id, row.tool_slot, row.changer, row.slot_compartment).lastInsertRowid);
}

/** H2C file as from Bambu Studio: group 0 = left (extruder_id 1), groups 1/2 = right (extruder_id 2, changer). */
function h2cFile() {
  const slice = `<config><plate><metadata key="index" value="1"/>
    <nozzle id="0" extruder_id="1" nozzle_diameter="0.4" volume_type="E3D High Flow"/>
    <nozzle id="1" extruder_id="2" nozzle_diameter="0.4" volume_type="Standard"/>
    <nozzle id="2" extruder_id="2" nozzle_diameter="0.4" volume_type="High Flow"/>
    <filament id="1" type="PLA" color="#FF0000" used_g="10" group_id="0" nozzle_diameter="0.4" volume_type="E3D High Flow"/>
    <filament id="2" type="PETG" color="#00FF00" used_g="5" group_id="1" nozzle_diameter="0.4" volume_type="Standard"/>
    <filament id="3" type="PLA" color="#0000FF" used_g="3" group_id="2" nozzle_diameter="0.4" volume_type="High Flow"/>
  </plate></config>`;
  const project = JSON.stringify({ nozzle_diameter: ['0.4', '0.4'], physical_extruder_map: ['1', '0'], filament_map: ['1', '2', '2'] });
  return zipFiles([['Metadata/slice_info.config', slice], ['Metadata/project_settings.config', project]]);
}

test('3MF H2C: Werkzeug je Filament aus der Düsen-Tabelle (0 = links, 1 = rechts)', () => {
  const plate = parse3mf(h2cFile(), 'h2c.gcode.3mf').plates[0];
  assert.deepEqual(plate.filaments.map((f) => f.tool), [0, 1, 1]);
});

test('Einkopf-3MF: kein Werkzeug (Vorschlag wie bisher)', () => {
  const slice = '<config><plate><metadata key="index" value="1"/><filament id="1" type="PLA" used_g="4" nozzle_diameter="0.4"/></plate></config>';
  const buf = zipFiles([['Metadata/slice_info.config', slice], ['Metadata/project_settings.config', JSON.stringify({ nozzle_diameter: ['0.4'] })]]);
  assert.equal(parse3mf(buf).plates[0].filaments[0].tool, null);
});

test('G-Code: filament_map bzw. Toolchanger Filament i = Werkzeug i', () => {
  const bambu = parseGcode('; filament used [g] = 2,3\n; nozzle_diameter = 0.4,0.4\n; filament_map = 2,1\n; estimated printing time = 1h\n');
  assert.deepEqual(bambu.plates[0].filaments.map((f) => f.tool), [1, 0]);
  const xl = parseGcode('; filament used [g] = 1,0,2,3\n; nozzle_diameter = 0.4,0.4,0.4,0.4\n; estimated printing time = 1h\n');
  assert.deepEqual(xl.plates[0].filaments.map((f) => [f.id, f.tool]), [[1, 0], [3, 2], [4, 3]]);
});

test('Werkzeugplätze je Modell: H2C links/rechts mit Wechsler, H3C 9 Köpfe, unbekannt aus den Live-Daten', () => {
  assert.deepEqual(toolPlaces('H2C', null).map((w) => [w.name, w.compartments]), [[SIDE_NAMES.left, 0], [SIDE_NAMES.right, 6]]);
  assert.equal(toolPlaces('H3C', null).length, 9);
  assert.equal(toolPlaces('P3C', null)[6].name, 'Werkzeug 7');
  assert.equal(toolPlaces('XL', null).length, 5);
  assert.deepEqual(toolPlaces('VORON', { nozzles: [{ id: 0 }, { id: 1 }, { id: 2 }] }).map((w) => w.name), ['Werkzeug 1', 'Werkzeug 2', 'Werkzeug 3']);
  assert.equal(toolPlaces('P1S', null)[0].name, 'single');
  // Bambu reports extruder 0 = right, 1 = left → tool 1 and 0 respectively
  const live = liveNozzles({ model: 'H2C', live: { nozzles: [{ id: 0, diameter: 0.6 }, { id: 1, diameter: 0.4 }] } });
  assert.equal(live.get(1).diameter, 0.6);
  assert.equal(live.get(0).diameter, 0.4);
});

test('H2C: links immer das E3D, rechts die passende Düse aus dem Wechsler', () => {
  const { core, db, pid } = coreForTest('H2C');
  const e3d = hotend(db, { name: 'E3D Revo', flow: 'E3D High Flow', printer_id: pid, tool_slot: 0 });
  const normal = hotend(db, { name: 'Bambu HF', flow: 'High Flow', printer_id: pid, tool_slot: 1, changer: 1, slot_compartment: 1 });
  const std = hotend(db, { name: 'Bambu Standard', printer_id: pid, tool_slot: 1, changer: 1, slot_compartment: 2 });
  hotend(db, { name: 'Fremd', flow: 'High Flow', printer_id: pid + 99 }); // different printer: never suggest
  const plate = parse3mf(h2cFile()).plates[0];
  const sug = core.suggestFor(plate, pid);
  assert.deepEqual(sug.hotend_ids, [e3d, std, normal]);
  assert.deepEqual(sug.filaments.map((f) => f.tool_name), [SIDE_NAMES.left, SIDE_NAMES.right, SIDE_NAMES.right]);
  assert.deepEqual(sug.hotend_hints, []);
});

test('H2C: passt rechts nichts zur Datei, trotzdem die eingesetzte Düse rechts – mit Hinweis', () => {
  const { core, db, pid } = coreForTest('H2C', { nozzles: [{ id: 0, diameter: 0.6 }, { id: 1, diameter: 0.4 }] });
  hotend(db, { name: 'E3D Revo', flow: 'E3D High Flow', printer_id: pid, tool_slot: 0 });
  hotend(db, { name: 'Bambu 0.8', size: 0.8, printer_id: pid, tool_slot: 1, changer: 1 });
  const inserted = hotend(db, { name: 'Bambu 0.6', size: 0.6, printer_id: pid, tool_slot: 1, changer: 1 });
  hotend(db, { name: 'Links-Standard', printer_id: pid, tool_slot: 0 }); // fits size/flow, but sits on the left
  const filament = { id: 2, type: 'PETG', used_g: 5, nozzle_diameter: 0.4, volume_type: 'Standard', tool: 1 };
  const sug = core.suggestFor({ filaments: [filament] }, pid);
  assert.deepEqual(sug.hotend_ids, [inserted]);
  assert.equal(sug.hotend_hints.length, 1);
  assert.match(sug.hotend_hints[0], /rechts/);
});

test('Toolchanger mit 4 Werkzeugen: je Filament das Hotend seines Werkzeugs', () => {
  const { core, db, pid } = coreForTest('VORON');
  const ids = [0, 1, 2, 3].map((place) => hotend(db, { name: `Kopf ${place + 1}`, printer_id: pid, tool_slot: place }));
  const gcode = parseGcode('; filament used [g] = 1,2,3,4\n; nozzle_diameter = 0.4,0.4,0.4,0.4\n; estimated printing time = 2h\n').plates[0];
  const sug = core.suggestFor({ filaments: [...gcode.filaments].reverse() }, pid);
  assert.deepEqual(sug.hotend_ids, [ids[3], ids[2], ids[1], ids[0]]);
  assert.deepEqual(sug.filaments.map((f) => f.tool_name), ['Werkzeug 4', 'Werkzeug 3', 'Werkzeug 2', 'Werkzeug 1']);
});

test('Einkopfdrucker ohne Platz-Angaben: wie bisher (Durchmesser und Flow, keins doppelt)', () => {
  const { core, db } = coreForTest('P1S');
  const a = hotend(db, { name: 'A', size: 0.4 });
  hotend(db, { name: 'B', size: 0.6 });
  const c = hotend(db, { name: 'C', size: 0.4, flow: 'High Flow' });
  const filaments = [{ id: 1, type: 'PLA', used_g: 1, nozzle_diameter: 0.4, volume_type: 'Standard' },
    { id: 2, type: 'PLA', used_g: 1, nozzle_diameter: 0.4, volume_type: 'High Flow' }];
  assert.deepEqual(core.suggestFor({ filaments }).hotend_ids, [a, c]);
  assert.deepEqual(core.suggestFor({ filaments }, 1).hotend_ids, [a, c]); // printer chosen, stock without printer assignment
});

test('Vorschlag nach Seriennummer vom Drucker: mehrere gleiche 0,4-mm-Hotends rechts → das gemeldete; unbekannt → Hinweis', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE hotends (${HOTEND_COLUMNS}, serial TEXT)`);
  const fresh = db.prepare('INSERT INTO hotends VALUES (?, ?, 0.4, ?, \'installed\', 1, ?, ?, ?, ?)');
  fresh.run(1, 'E3D links', 'High Flow', 0, 0, null, 'LINKS01');
  fresh.run(2, 'Rechts Fach 1', 'Standard Flow', 1, 1, 1, 'RECHTS01');
  fresh.run(3, 'Rechts Fach 2', 'Standard Flow', 1, 1, 2, 'RECHTS02');
  /** Printer state with two nozzles, on the right with the given serial number. @param {string} snRight @returns {object} */
  const state = (snRight) => ({ model: 'H2C', live: { nozzles: [{ id: 1, hotend: { sn: 'LINKS01', diameter: 0.4 } },
    { id: 0, hotend: { sn: snRight, diameter: 0.4, material: 'gehärtet' } }] } });
  const file = [{ tool: 0, nozzle_diameter: 0.4, volume_type: 'High Flow' }, { tool: 1, nozzle_diameter: 0.4 }];
  assert.deepEqual(hotendSuggestion(db, 1, file, state('RECHTS02')).ids, [1, 3], 'rechts das Hotend aus Fach 2, nicht das erste passende');
  const r = hotendSuggestion(db, 1, file, state('UNBEKANNT9'));
  assert.deepEqual(r.ids, [1]);
  assert.match(r.hints.join(' '), /rechts: Laut Drucker saß dort 0,4 mm · gehärtet/);
});

// ---------- hotend whereabouts ----------
// Question "hotend … is no longer in the printer, where to put it?" (lib/printers/hotend-detection.js): replacement on the head and in the compartment detected,
// change between compartment and head, printer off and empty position trigger no question, every answer sets the status correctly.
// Database in memory, no printer, no network. All serial numbers are made up.

/** Made-up serial number. @type {(n: number) => string} */
const sn = (n) => `VERBLEIB${String(n).padStart(4, '0')}`;
/**
 * device.nozzle with the named entries [id, serial number] (all occupied); p_t changes the signature so that it is reconciled again.
 * @param {Array<[number, string]>} entries
 * @param {number} [p_t]
 * @returns {Record<string, any>}
 */
const nozzle = (entries, p_t = 1) => ({ exist: entries.reduce((m, [id]) => m + 2 ** id, 0),
  info: entries.map(([id, s]) => ({ id, diameter: 0.4, type: 'HS01', sn: s, p_t })) });
/** Raw data with device.nozzle. @type {(n: Record<string, any>) => Record<string, any>} */
const raw = (n) => ({ print: { device: { nozzle: n } } });
// Base state H2C: left id 1, right on the head id 0 (from compartment 2, compartment 2 empty), compartments 1, 3, 4, 5, 6 occupied
const REASON = [[0, sn(100)], [1, sn(101)], [16, sn(116)], [18, sn(118)], [19, sn(119)], [20, sn(120)], [21, sn(121)]];

/**
 * Database with H2C and one registered hotend at one position.
 * @param {{ serial: string, tool_slot: number, changer: number, compartment: number|null }} h
 * @returns {{ db: DatabaseSync, pid: number, id: number, detector: ReturnType<typeof createHotendDetection>, lineText: () => Record<string, any> }}
 */
function layout(h) {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.prepare("INSERT INTO printers (name, model) VALUES ('H2C', 'H2C')").run();
  const pid = db.prepare('SELECT id FROM printers').get().id;
  const id = Number(db.prepare("INSERT INTO hotends (name, size, status, serial, printer_id, tool_slot, changer, slot_compartment) VALUES ('Alt', 0.4, 'installed', ?, ?, ?, ?, ?)")
    .run(h.serial, pid, h.tool_slot, h.changer, h.compartment).lastInsertRowid);
  const detection = createHotendDetection({ db, functionAn: () => true });
  return { db, pid, id, detector: detection, lineText: () => ({ ...db.prepare('SELECT * FROM hotends WHERE id = ?').get(id) }) };
}

test('Ersatz links am Kopf: anderes Hotend an Platz 0 → Frage, nur einmal', () => {
  const t = layout({ serial: sn(1), tool_slot: 0, changer: 0, compartment: null });
  t.detector.report(t.pid, 'H2C', raw(nozzle(REASON)));
  assert.equal(t.lineText().missing, 'open');
  assert.deepEqual(t.detector.questions(t.pid).map((h) => h.id), [t.id]);
  t.detector.report(t.pid, 'H2C', raw(nozzle(REASON, 2)));
  assert.equal(t.detector.questions(t.pid).length, 1, 'nicht doppelt');
  assert.equal(t.lineText().status, 'installed', 'nichts automatisch geändert');
  assert.equal(t.lineText().tool_slot, 0);
});

test('Ersatz im Wechsler-Fach 3: anderes Hotend in Fach 3 → Frage; auch ein unbekanntes am Kopf aus „seinem“ Fach', () => {
  const t = layout({ serial: sn(3), tool_slot: 1, changer: 1, compartment: 3 });
  t.detector.report(t.pid, 'H2C', raw(nozzle(REASON)));
  assert.equal(t.lineText().missing, 'open');
  const k = layout({ serial: sn(2), tool_slot: 1, changer: 1, compartment: 2 }); // compartment 2 is empty, another hotend from it sits on the head
  k.detector.report(k.pid, 'H2C', raw(nozzle(REASON)));
  assert.equal(k.lineText().missing, 'open');
});

test('Wechsel zwischen Fach und Kopf ist kein Ersatz (das Hotend wird weiter gemeldet)', () => {
  // registered: compartment 1; now it sits on the head (id 0), compartment 1 is empty, another hotend is in compartment 2
  const t = layout({ serial: sn(116), tool_slot: 1, changer: 1, compartment: 1 });
  const swapped = [[0, sn(116)], [1, sn(101)], [17, sn(100)], [18, sn(118)], [19, sn(119)], [20, sn(120)], [21, sn(121)]];
  t.detector.report(t.pid, 'H2C', raw(nozzle(swapped)));
  assert.equal(t.lineText().missing, null);
  assert.equal(t.lineText().slot_compartment, 1, 'am Kopf behält es sein Fach');
  assert.deepEqual(replacedHotends([t.lineText()], reportedHotends('H2C', nozzle(REASON))), [], 'und zurück ins Fach ebenso');
});

test('Drucker aus, keine Düsen-Daten oder Platz leer: keine Frage', () => {
  const t = layout({ serial: sn(1), tool_slot: 0, changer: 0, compartment: null });
  t.detector.report(t.pid, 'H2C', { print: { gcode_state: 'IDLE' } });
  t.detector.report(t.pid, 'H2C', raw({ exist: 0, info: [] }));
  assert.equal(t.lineText().missing, null);
  t.detector.report(t.pid, 'H2C', raw(nozzle(REASON.filter(([id]) => id !== 1)))); // nothing reported on the left
  assert.equal(t.lineText().missing, null);
  assert.deepEqual(t.detector.questions(t.pid), []);
});

test('Wieder gemeldet → Frage verschwindet', () => {
  const t = layout({ serial: sn(1), tool_slot: 0, changer: 0, compartment: null });
  t.detector.report(t.pid, 'H2C', raw(nozzle(REASON)));
  assert.equal(t.lineText().missing, 'open');
  t.detector.report(t.pid, 'H2C', raw(nozzle([[0, sn(100)], [1, sn(1)]], 3)));
  assert.equal(t.lineText().missing, null);
});

/**
 * Installed hotend disappears from the message, the question is answered right away.
 * @param {string} answer stock / defective / discarded / later
 * @returns {any} test setup
 */
function fall(answer) {
  const t = layout({ serial: sn(1), tool_slot: 0, changer: 0, compartment: null });
  t.detector.report(t.pid, 'H2C', raw(nozzle(REASON)));
  t.detector.answer(t.id, answer);
  return t;
}

test('a nozzle without printer taken out of the only printer is stored with it; with two printers it stays without', () => {
  for (const second of [false, true]) {
    const t = layout({ serial: sn(1), tool_slot: 0, changer: 0, compartment: null });
    if (second) t.db.prepare("INSERT INTO printers (name, active) VALUES ('Two', 1)").run();
    t.db.prepare('UPDATE hotends SET printer_id = NULL').run();
    putAway(t.db, t.lineText(), 'stock');
    assert.deepEqual([t.lineText().status, t.lineText().printer_id], ['stock', second ? null : t.pid]);
    t.db.close();
  }
});

test('Antworten: Ins Lager / Defekt / Entsorgt setzen Status und leeren den Platz; Später verschiebt ohne neue Frage', () => {
  const stored = fall('stock'), stock = stored.lineText();
  assert.deepEqual([stock.status, stock.printer_id, stock.tool_slot, stock.changer, stock.slot_compartment, stock.missing, stock.retired_at],
    ['stock', stored.pid, null, 0, null, null, null], 'the nozzle stays with its printer');
  const broken = fall('defective');
  const d = broken.lineText();
  assert.deepEqual([d.status, d.printer_id, d.tool_slot, d.missing], ['defective', broken.pid, null, null]);
  assert.match(d.retired_at, /^\d{4}-\d{2}-\d{2}$/);
  const e = fall('discarded').lineText();
  assert.deepEqual([e.status, e.tool_slot, e.missing], ['retired', null, null]);
  assert.ok(e.retired_at);
  const t = fall('later');
  assert.equal(t.lineText().missing, 'later');
  assert.equal(t.lineText().status, 'installed');
  assert.deepEqual(t.detector.questions(t.pid), [], 'nicht mehr in der Live-Ansicht');
  assert.equal(t.detector.questions(t.pid, true).length, 1, 'aber in der Hotend-Liste');
  t.detector.report(t.pid, 'H2C', raw(nozzle(REASON, 5)));
  assert.equal(t.lineText().missing, 'later', 'nicht erneut gefragt');
  t.detector.answer(t.id, 'stock');
  assert.equal(t.lineText().status, 'stock');
});

test('Antworten: unbekannte Antwort → 400, ohne Frage → 404', () => {
  const t = layout({ serial: sn(1), tool_slot: 0, changer: 0, compartment: null });
  assert.throws(() => t.detector.answer(t.id, 'invalid'), (e) => e.status === 400);
  assert.throws(() => t.detector.answer(t.id, 'stock'), (e) => e.status === 404);
});
