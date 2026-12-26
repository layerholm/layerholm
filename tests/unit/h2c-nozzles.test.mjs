// H2C: hotends and nozzle changer from device.nozzle (lib/printers/bambu-nozzles.js, summarize in lib/printers/printer-state.js), merging of the
// partial messages, interpretation of the type codes, assignment by serial number (lib/printers/hotend-detection.js) and the selectable duration of the
// diagnosis recording (lib/core/diagnosis.js). In-memory database, no printer, no network. All serial numbers are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createBambu } from '../../layerholm/lib/printers/bambu.js';
import { summarize } from '../../layerholm/lib/printers/printer-state.js';
import { hotendTypeMeaning, bitSet, usedHotends, changerCompartments, changeRunning } from '../../layerholm/lib/printers/bambu-nozzles.js';
import { createHotendDetection, reportedHotends, hotendChange } from '../../layerholm/lib/printers/hotend-detection.js';
import { liveNozzles } from '../../layerholm/lib/printers/hotend-slot.js';
import { secondsOut, diagnosisLimits, DIAGNOSIS_LAST } from '../../layerholm/lib/core/diagnosis.js';

/** Bit mask from a list of ids. @type {(ids: number[]) => number} */
const mask = (ids) => ids.reduce((s, id) => s + 2 ** id, 0);
/** Made-up serial number per id. @type {(id: number) => string} */
const sn = (id) => `TESTSN${String(id).padStart(4, '0')}X`;
// Test data as from a recording (values changed): compartment 2 (id 17) empty, its hotend sits as id 0 on the right of the head
const USED = [[0, 0.4, 'HS01'], [1, 0.4, 'HH01'], [16, 0.4, 'HS01'], [18, 0.4, 'HH01'], [19, 0.6, 'HS01'], [20, 0.2, 'HS00'], [21, 0.2, 'HS00']];
/** device.nozzle as from the H2C; extra = further (outdated) entries. @type {(extra?: object[]) => Record<string, any>} */
const nozzleH2c = (extra = []) => ({
  exist: mask(USED.map(([id]) => id)), src_id: 255, tar_id: 255,
  info: [...USED.map(([id, diameter, type]) => ({ id, diameter, type, sn: sn(id), wear: 0, p_t: id === 0 ? 2125273 : 3600 * id, tm: 350, fila_id: '', color_m: '00000000' })),
    ...extra],
});
/** Raw data of an H2C (extruder.info without diameter, as the H2C sends it). @type {(nozzle: Record<string, any>) => Record<string, any>} */
const rawH2c = (nozzle) => ({ print: { device: { extruder: { state: 0x00, info: [{ id: 0, snow: 0xffff, temp: 30 }, { id: 1, snow: 0xffff, temp: 31 }] }, nozzle } } });

test('Typ-Codes: S = Standard, H = High Flow, 00 = Edelstahl, 01 = gehärtet; unbekannt roh', () => {
  assert.deepEqual(hotendTypeMeaning('HS01'), { code: 'HS01', flow: 'Standard', material: 'gehärteter Stahl' });
  assert.deepEqual(hotendTypeMeaning('HH01'), { code: 'HH01', flow: 'High Flow', material: 'gehärteter Stahl' });
  assert.deepEqual(hotendTypeMeaning('hs00'), { code: 'HS00', flow: 'Standard', material: 'Edelstahl' });
  assert.deepEqual(hotendTypeMeaning('QX7'), { code: 'QX7', flow: null, material: null });
  assert.deepEqual(hotendTypeMeaning(undefined), { code: '', flow: null, material: null });
});

test('exist: nur Einträge mit gesetztem Bit zählen (auch ids über 16); ohne exist alles', () => {
  const n = nozzleH2c([{ id: 17, diameter: 0.4, type: 'HS01', sn: sn(0) }]); // outdated entry: same serial number as id 0
  assert.equal(bitSet(n.exist, 17), false);
  assert.equal(bitSet(n.exist, 21), true);
  assert.deepEqual([...usedHotends(n).keys()], [0, 1, 16, 18, 19, 20, 21]);
  assert.deepEqual([...usedHotends({ info: [{ id: 0 }, { id: 3 }] }).keys()], [0, 3]);
});

test('summarize H2C: Durchmesser je Extruder aus nozzle.info, eingesetztes Hotend, Wechsler mit Fach 2 am Kopf', () => {
  const s = summarize(rawH2c(nozzleH2c([{ id: 17, diameter: 0.4, type: 'HS01', sn: sn(0) }])));
  const right = s.nozzles.find((z) => z.id === 0), links = s.nozzles.find((z) => z.id === 1);
  assert.equal(right.diameter, 0.4);
  assert.deepEqual(right.hotend, { diameter: 0.4, type: 'HS01', flow: 'Standard', material: 'gehärteter Stahl', sn: sn(0), runtime_h: 590 });
  assert.equal(links.hotend.type, 'HH01');
  assert.equal(s.changer.length, 6);
  assert.deepEqual(s.changer.map((f) => [f.compartment, f.occupied, f.at_head, f.diameter ?? null, f.type ?? null]),
    [[1, true, false, 0.4, 'HS01'], [2, false, true, null, null], [3, true, false, 0.4, 'HH01'], [4, true, false, 0.6, 'HS01'],
      [5, true, false, 0.2, 'HS00'], [6, true, false, 0.2, 'HS00']]);
  assert.equal(s.change_running, false);
});

test('summarize: Drucker ohne device.nozzle unverändert (kein Wechsler, kein Hotend-Feld), extruder.info[].diameter (H2D) zählt zuerst', () => {
  const old = summarize({ print: { nozzle_diameter: '0.4', nozzle_temper: 200 } });
  assert.deepEqual(old.changer, []);
  assert.equal(old.nozzles[0].diameter, 0.4);
  assert.equal('hotend' in old.nozzles[0], false);
  const h2d = summarize({ print: { device: { extruder: { info: [{ id: 0, diameter: 0.6 }, { id: 1, diameter: 0.4 }] }, nozzle: { info: [{ id: 0, diameter: 0.4 }] } } } });
  assert.equal(h2d.nozzles.find((z) => z.id === 0).diameter, 0.6);
});

test('Wechsler: zwei Fächer leer → nicht eindeutig (at_head null); kein Hotend am Kopf → leer; Wechsel läuft', () => {
  const n = nozzleH2c();
  n.exist -= 2 ** 18;
  assert.deepEqual(changerCompartments(n).filter((f) => !f.occupied).map((f) => [f.compartment, f.at_head]), [[2, null], [3, null]]);
  const withoutHead = nozzleH2c();
  withoutHead.exist -= 1;
  assert.deepEqual(changerCompartments(withoutHead).filter((f) => !f.occupied).map((f) => f.at_head), [false]);
  assert.equal(changeRunning({ src_id: 17, tar_id: 0 }), true);
  assert.equal(changeRunning({ src_id: 255, tar_id: 255 }), false);
  assert.equal(changeRunning({ src_id: 17, tar_id: 17 }), false, 'Ruhe nach dem Einlesen: Quelle = Ziel');
  assert.equal(changeRunning({ src_id: 17, tar_id: 17 }, { job: 0 }), false, 'Wechsler ohne Auftrag');
  assert.equal(changeRunning({ src_id: 255, tar_id: 17 }, { job: 4 }), true, 'Wechsler arbeitet');
});

test('Zusammenführen: nozzle.info wird je Meldung ganz ersetzt (ausgebaute Hotends bleiben nicht stehen)', () => {
  const conn = createBambu({ getConfig: () => ({ enabled: false }) });
  const state = {};
  const all = nozzleH2c([{ id: 17, diameter: 0.4, type: 'HS01', sn: sn(17) }]);
  all.exist += 2 ** 17;
  conn._merge(state, rawH2c(all));
  conn._merge(state, { print: { device: { nozzle: nozzleH2c() } } });
  assert.deepEqual(state.print.device.nozzle.info.map((x) => x.id), [0, 1, 16, 18, 19, 20, 21]);
  // other lists with id (AMS, extruder) are still merged entry by entry
  conn._merge(state, { print: { device: { extruder: { info: [{ id: 1, temp: 99 }] } } } });
  assert.deepEqual(state.print.device.extruder.info.map((x) => [x.id, x.temp]), [[0, 30], [1, 99]]);
});

test('liveNozzles: Flow der eingesetzten Düse aus dem Hotend laut summarize (H2C: Werkzeug 1 = rechts = id 0)', () => {
  const raw = rawH2c(nozzleH2c());
  const live = liveNozzles({ model: 'H2C', live: summarize(raw), raw });
  assert.deepEqual(live.get(1), { diameter: 0.4, high: false });
  assert.deepEqual(live.get(0), { diameter: 0.4, high: true });
});

test('gemeldete Hotends: Platz je Seriennummer (Kopf rechts behält Fach 2, links ohne Wechsler, Fächer 1/3–6)', () => {
  const list = reportedHotends('H2C', nozzleH2c());
  const from = (id) => list.find((h) => h.sn === sn(id));
  assert.deepEqual([from(0).tool_slot, from(0).changer, from(0).compartment, from(0).at_head], [1, 1, 2, true]);
  assert.deepEqual([from(1).tool_slot, from(1).changer, from(1).compartment], [0, 0, null]);
  assert.deepEqual([from(16).tool_slot, from(16).changer, from(16).compartment, from(16).at_head], [1, 1, 1, false]);
  assert.deepEqual([from(19).compartment, from(19).diameter, from(21).compartment], [4, 0.6, 6]);
});

test('hotendChange: nur geänderte Spalten; Kopf ohne eindeutiges Fach behält das eingetragene', () => {
  const expected = {
    sn: 'X', tool_slot: 1, changer: /** @type {1} */ (1), compartment: null, at_head: true, diameter: 0.4, type: 'HS01', flow: null, material: null, runtime_h: 1,
  };
  assert.deepEqual(hotendChange({ status: 'installed', printer_id: 1, tool_slot: 1, changer: 1, slot_compartment: 3 }, expected, 1), null);
  assert.deepEqual(hotendChange({ status: 'stock', printer_id: null, tool_slot: null, changer: 0, slot_compartment: 3 }, expected, 1),
    { printer_id: 1, tool_slot: 1, changer: 1, status: 'installed' });
});

/**
 * Database with schema, an H2C and hotends (serial numbers made up).
 * @returns {{ db: DatabaseSync, pid: number, id: (s: string) => number }}
 */
function dbWithHotends() {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.prepare("UPDATE printers SET model = 'H2C'").run();
  const pid = db.prepare('SELECT id FROM printers').get().id;
  const ins = db.prepare("INSERT INTO hotends (name, size, status, serial, tool_slot, changer, slot_compartment) VALUES ('Hotend', 0.4, ?, ?, NULL, 0, NULL)");
  for (const [s, status] of [[sn(0), 'stock'], [sn(1), 'installed'], [sn(19), 'stock'], [sn(20), 'defective']]) ins.run(status, s);
  return { db, pid, id: (s) => db.prepare('SELECT id FROM hotends WHERE serial = ?').get(s).id };
}

test('Zuordnung per Seriennummer: Drucker/Platz/Wechsler/Fach gesetzt, nur bei Änderung geschrieben, Funktion aus = nichts', () => {
  const { db, pid } = dbWithHotends();
  let an = true;
  const detection = createHotendDetection({ db, functionAn: () => an });
  const raw = rawH2c(nozzleH2c());
  assert.equal(detection.report(pid, 'H2C', raw), 4);
  const line = (s) => db.prepare('SELECT printer_id, tool_slot, changer, slot_compartment, status FROM hotends WHERE serial = ?').get(s);
  assert.deepEqual({ ...line(sn(0)) }, { printer_id: pid, tool_slot: 1, changer: 1, slot_compartment: 2, status: 'installed' });
  assert.deepEqual({ ...line(sn(1)) }, { printer_id: pid, tool_slot: 0, changer: 0, slot_compartment: null, status: 'installed' });
  assert.deepEqual({ ...line(sn(19)) }, { printer_id: pid, tool_slot: 1, changer: 1, slot_compartment: 4, status: 'installed' });
  assert.equal(line(sn(20)).status, 'defective', 'defekt bleibt defekt');
  // same message once more: no reconciliation, nothing written
  assert.equal(detection.report(pid, 'H2C', raw), 0);
  // changed data, but already everything right: reconciled, nothing to write
  const raw2 = rawH2c(nozzleH2c());
  raw2.print.device.nozzle.info[0].p_t += 60;
  assert.equal(detection.report(pid, 'H2C', raw2), 0);
  an = false;
  db.prepare('UPDATE hotends SET tool_slot = NULL').run();
  raw2.print.device.nozzle.info[0].p_t += 60;
  assert.equal(detection.report(pid, 'H2C', raw2), 0, 'Funktion aus');
  assert.equal(line(sn(0)).tool_slot, null);
});

test('Unbekannte Seriennummern werden nie angelegt; bekannte/gemeldet für Live-Ansicht und Hotend-Liste', () => {
  const { db, pid, id } = dbWithHotends();
  const before = db.prepare('SELECT COUNT(*) AS n FROM hotends').get().n;
  const detection = createHotendDetection({ db, functionAn: () => true });
  detection.report(pid, 'H2C', rawH2c(nozzleH2c()));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hotends').get().n, before);
  const known = detection.known([sn(0), sn(16), sn(0).toLowerCase()]);
  assert.deepEqual(Object.keys(known), [sn(0), sn(0).toLowerCase()]);
  assert.equal(known[sn(0)].id, id(sn(0)));
  const reported = detection.reported();
  assert.equal(reported.length, 7);
  assert.equal(reported.find((h) => h.sn === sn(0)).runtime_h, 590);
  assert.ok(reported.every((h) => h.printer_id === pid));
});

test('Diagnose: Dauer nur 60/120/300 (leer = 60), kurze Testdauer nur mit Schalter; Grenzen wachsen mit, gedeckelt', () => {
  assert.deepEqual(DIAGNOSIS_LAST, [60, 120, 300]);
  assert.equal(secondsOut(undefined, false), 60);
  assert.equal(secondsOut('', false), 60);
  assert.equal(secondsOut(120, false), 120);
  assert.equal(secondsOut('300', false), 300);
  for (const v of [90, 600, 59, 5, 'abc', -60]) assert.equal(secondsOut(v, false), null, String(v));
  assert.equal(secondsOut(5, true), 5);
  assert.equal(secondsOut(11, true), null);
  const MB = 1024 * 1024;
  assert.deepEqual(diagnosisLimits(60), { entries: 3000, bytes: 5 * MB, app_values: 14 });
  assert.deepEqual(diagnosisLimits(120), { entries: 6000, bytes: 10 * MB, app_values: 26 });
  assert.deepEqual(diagnosisLimits(300), { entries: 12000, bytes: 16 * MB, app_values: 62 });
  assert.equal(diagnosisLimits(5).entries, 3000);
});

test('Seriennummer eines Hotends nur einmal (Erkennung muss eindeutig sein)', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { checkHotendSerialNumber: checkHotendSerialNumber } = await import('../../layerholm/lib/printers/hotend-slot.js');
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE hotends (id INTEGER PRIMARY KEY, name TEXT, serial TEXT); INSERT INTO hotends VALUES (1, 'Right 0,4', 'TESTSN0001')");
  assert.throws(() => checkHotendSerialNumber(db, { serial: 'TESTSN0001' }), /schon beim Hotend/);
  assert.doesNotThrow(() => checkHotendSerialNumber(db, { serial: 'TESTSN0001' }, 1), 'eigenes Hotend darf die Nummer behalten');
  assert.doesNotThrow(() => checkHotendSerialNumber(db, { serial: 'TESTSN0002' }));
  assert.doesNotThrow(() => checkHotendSerialNumber(db, { name: 'ohne Nummer' }));
});

test('Filamentweiche: H2C meldet in Ruhe info 0 mit Ausgängen → erkannt; ohne fila_switch → unbekannt', () => {
  const withValue = (fs) => summarize({ print: { device: { fila_switch: fs } } }).track_switch;
  assert.equal(withValue({ in: [-1, -1], info: 0, out: [1, 0], stat: 0 }), true, 'Aufzeichnung des Inhabers (28.11.2026)');
  assert.equal(withValue({ info: 1 }), true);
  assert.equal(withValue({ info: 0, out: [-1, -1] }), false);
  assert.equal(summarize({ print: { device: {} } }).track_switch, null);
});
