// AMS units of a printer: a model without the large AMS shows none of it, units get more slots when the printer reports them
// (never fewer), and the large AMS is drawn with the odd slot numbers in front.

import vm from 'node:vm';
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { checkLargeAms } from '../../layerholm/lib/db/slot-place.js';
import { summarize } from '../../layerholm/lib/printers/printer-state.js';
import { createBambu } from '../../layerholm/lib/printers/bambu.js';
import { createAmsDetection } from '../../layerholm/lib/inventory/ams-detection.js';
import { createAmsDrying } from '../../layerholm/lib/inventory/ams-occupancy.js';
import { createOrderHistory } from '../../layerholm/lib/printing/order-history.js';
import { mqttStub } from '../mqtt-stub.mjs';
import { waitUntil } from '../helpers.mjs';

/** Slots as the printer reports them. @param {number} n */
const trays = (n) => Array.from({ length: n }, (_, i) => ({ id: String(i), tray_type: 'PLA', tray_color: 'FF8800FF' }));
/** One AMS of a report. @param {number} id @param {number} n number of slots */
const unit = (id, n) => ({ id: String(id), tray: trays(n) });
/** External slots of a report. @param {number} n */
const external = (n) => Array.from({ length: n }, (_, i) => ({ id: String(254 + i) }));
/** Report with a large AMS (number 33), an AMS and an HT; the right nozzle feeds from slot 2 of the large one. */
const foreign = () => ({ print: { ams: { ams: [unit(33, 7), unit(0, 4), unit(128, 1)] },
  device: { extruder: { state: 0, info: [{ id: 0, snow: (33 << 8) | 1 }, { id: 1, snow: 0xffff }] } } } });

test('a model without the large AMS shows none of it, others and unknown ones keep it', () => {
  for (const model of ['H2D', 'P1S', 'H2C', 'h2d']) {
    const s = summarize(foreign(), model);
    assert.deepEqual(s.ams.map((a) => a.id), [0, 128], model);
    assert.equal(s.nozzles[0].loaded, null, `${model}: nothing loaded from a unit that is not there`);
  }
  for (const model of ['P3C', 'H3C', 'VORON', '', undefined]) {
    const s = summarize(foreign(), model);
    assert.deepEqual(s.ams.map((a) => a.id), [0, 33, 128], String(model));
    assert.deepEqual(s.nozzles[0].loaded, { ams: 33, slot: 2, ext: false }, String(model));
  }
});

test('without a chosen model nothing is left out, even though the drawing default is the H2C', () => {
  assert.deepEqual(summarize(foreign(), 'H2C', '').ams.map((a) => a.id), [0, 33, 128]);
});

test('live state of an H2D leaves the large AMS out; a printer without a chosen model keeps it', async () => {
  const stub = await mqttStub('SER', () => foreign(), 50);
  const before = process.env.BAMBU_PLAIN;
  process.env.BAMBU_PLAIN = String(stub.port);
  const cfg = { id: 1, enabled: true, ip: '127.0.0.1', serial: 'SER', code: 'c0ffee12', model: 'H2D', own_model: 'H2D' };
  const conn = createBambu({ getConfig: () => cfg, log: console });
  try {
    conn.start();
    assert.ok(await waitUntil(async () => conn.live().last_msg_at, 10000, 50));
    assert.deepEqual(conn.live().ams.map((a) => a.id), [0, 128]);
    Object.assign(cfg, { model: 'H2C', own_model: '' });
    assert.deepEqual(conn.live().ams.map((a) => a.id), [0, 33, 128]);
  } finally {
    if (before === undefined) delete process.env.BAMBU_PLAIN; else process.env.BAMBU_PLAIN = before;
    conn.stop();
    await stub.stop();
  }
});

/** A database with one printer of this model and nothing else. @param {string} model */
function workbench(model) {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.exec('DELETE FROM ams_units; DELETE FROM printers');
  const pid = Number(db.prepare('INSERT INTO printers (name, model) VALUES (?, ?)').run('Test', model).lastInsertRowid);
  /** @type {(table: string, id: number) => any} */
  const getRow = (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  /** Units of the printer now. @returns {any[]} */
  const units = () => db.prepare('SELECT * FROM ams_units WHERE printer_id = ? ORDER BY id').all(pid);
  /** A unit by hand. @returns {number} */
  const add = (name, type, slots) => Number(db.prepare('INSERT INTO ams_units (name, type, slots, printer_id) VALUES (?, ?, ?, ?)')
    .run(name, type, slots, pid).lastInsertRowid);
  /** A spool in a slot. @returns {number} */
  const spool = (unitId, slot, place) => Number(db.prepare(`INSERT INTO spools (manufacturer, material, color, weight_g, status, ams_unit_id, ams_slot, location)
    VALUES ('x', 'PLA', 'rot', 1000, 'new', ?, ?, ?)`).run(unitId, slot, place).lastInsertRowid);
  /** Sync one report, the detection switched as given. */
  const sync = (report, on = true) => createAmsDetection({ db, getRow, notify: Boolean, prTag: () => '', unitsOf: units },
    { printerState: () => ({}), featOn: () => on }).amsSync(summarize(report, model), pid);
  return { db, pid, getRow, units, add, spool, sync };
}
/** Place of a spool. */
const place = (w, id) => w.db.prepare('SELECT location FROM spools WHERE id = ?').get(id).location;
/** Name and slots of every unit. */
const sizes = (w) => w.units().map((u) => [u.name, u.slots]);

test('two external spools on a printer: a unit with one slot gets a second one, the place of the spool follows', () => {
  for (const [name, type] of [['Externe Spule', 'Extern'], ['Spule am Drucker', 'Extern']]) {
    const w = workbench('H2D');
    const own = w.spool(w.add(name, type, 1), 1, name);
    w.sync({ print: { vir_slot: external(2) } });
    assert.deepEqual(sizes(w), [[name, 2]]);
    assert.equal(place(w, own), `${name} · Fach 1`);
    w.sync({ print: { vir_slot: external(1) } });
    assert.deepEqual(sizes(w), [[name, 2]], 'never fewer');
    w.db.close();
  }
});

test('external unit: nothing changes when the detection is off, the slots suffice or two holders exist; a typed place stays', () => {
  const off = workbench('H2D');
  off.add('Externe Spule', 'Extern', 1);
  off.sync({ print: { vir_slot: external(2) } }, false);
  assert.deepEqual(sizes(off), [['Externe Spule', 1]]);
  const two = workbench('H2D');
  two.add('Extern links', 'Extern', 1);
  two.add('Extern rechts', 'Extern', 1);
  two.sync({ print: { vir_slot: external(2) } });
  assert.deepEqual(sizes(two), [['Extern links', 1], ['Extern rechts', 1]]);
  const typed = workbench('H2D');
  const own = typed.spool(typed.add('Externe Spule', 'Extern', 1), 1, 'Werkbank');
  typed.sync({ print: { vir_slot: external(2) } });
  assert.equal(place(typed, own), 'Werkbank');
});

test('AMS 3H: created with 9 slots, one with 8 gets the ninth, a 3P keeps its 7', () => {
  const fresh = workbench('H3C');
  fresh.sync({ print: { ams: { ams: [unit(33, 9)] } } });
  assert.deepEqual(sizes(fresh), [['AMS 3H', 9]]);
  const old = workbench('H3C');
  const own = old.spool(old.add('AMS 3H', 'AMS 3H', 8), 8, 'AMS 3H · Fach 8');
  old.sync({ print: { ams: { ams: [unit(33, 9)] } } });
  assert.deepEqual(sizes(old), [['AMS 3H', 9]]);
  assert.equal(place(old, own), 'AMS 3H · Fach 8');
  const small = workbench('P3C');
  small.add('AMS 3P', 'AMS 3P', 8);
  small.sync({ print: { ams: { ams: [unit(33, 7)] } } });
  assert.deepEqual(sizes(small), [['AMS 3P', 8]]);
});

/** An AMS 2 Pro as reported: with a drying time. */
const pro = () => ({ ...unit(0, 4), dry_time: '0' });

test('H3C and P3C: large AMS, AMS 2 Pro and AMS HT all appear; the large one is named by the model', () => {
  for (const [model, reported, name, slots] of /** @type {[string, number, string, number][]} */ ([['H3C', 7, 'AMS 3H', 9], ['H3C', 8, 'AMS 3H', 9],
    ['H3C', 9, 'AMS 3H', 9], ['P3C', 7, 'AMS 3P', 7], ['P3C', 9, 'AMS 3P', 9]])) {
    const report = { print: { ams: { ams: [unit(33, reported), pro(), unit(128, 1)] } } };
    const large = summarize(report, model).ams.find((a) => a.id === 33);
    assert.deepEqual([large.name, large.trays.length], [name, slots], `${model} reports ${reported}`);
    assert.equal(large.trays.filter((t) => !t.empty).length, reported, 'no reported slot is lost');
    const w = workbench(model);
    w.sync(report);
    assert.deepEqual(w.units().map((u) => [u.type, u.slots]).sort(), [[name, slots], ['AMS 2 Pro', 4], ['AMS HT', 1]].sort(), `${model} ${reported}`);
    w.db.close();
  }
});

test('an H2D with a reported AMS 3P or 3H shows and creates neither', () => {
  for (const n of [7, 9]) {
    const report = { print: { ams: { ams: [unit(33, n), pro()] } } };
    assert.deepEqual(summarize(report, 'H2D').ams.map((a) => a.id), [0]);
    const w = workbench('H2D');
    w.sync(report);
    assert.deepEqual(w.units().map((u) => u.type), ['AMS 2 Pro']);
    w.db.close();
  }
});

test('by hand: a large AMS only on its model, one per printer; stored units stay editable', () => {
  const w = workbench('H3C');
  /** The check as a call for assert. */
  const check = (rec, existing) => () => checkLargeAms(w.db, { printer_id: w.pid, ...rec }, existing);
  assert.throws(check({ type: 'AMS 3P' }), /AMS 3P passt nur zum P3C/);
  assert.doesNotThrow(check({ type: 'AMS 3H' }));
  assert.doesNotThrow(check({ type: 'AMS 2 Pro' }));
  const wrong = w.getRow('ams_units', w.add('Alt', 'AMS 3P', 7));
  assert.doesNotThrow(check({ name: 'Neu' }, wrong), 'only the name');
  assert.doesNotThrow(check({ type: 'AMS 3P', printer_id: w.pid }, wrong), 'sent again, unchanged');
  assert.doesNotThrow(check({ type: 'AMS 3H' }, wrong), 'the one unit changes to the fitting type');
  assert.throws(check({ type: 'AMS 3H' }), /schon ein großes AMS/);
  w.db.prepare("UPDATE printers SET model = ''").run();
  w.db.prepare('DELETE FROM ams_units').run();
  for (const type of ['AMS 3H', 'AMS 3P']) assert.doesNotThrow(check({ type }), 'unknown model');
  w.db.close();
});

test('a print of an H2D fed from a large AMS it cannot carry: no slot is noted, nothing is booked from that unit', () => {
  for (const [model, noted] of /** @type {[string, boolean][]} */ ([['H2D', false], ['P3C', true]])) {
    const w = workbench(model);
    const big = w.add('AMS 3P', 'AMS 3P', 7);
    w.spool(big, 2, 'AMS 3P · Fach 2');
    const job = Number(w.db.prepare("INSERT INTO printer_jobs (task_key, name, state, printer_id, started_at) VALUES ('t', 't', 'RUNNING', ?, '2026-12-27')")
      .run(w.pid).lastInsertRowid);
    const history = createOrderHistory({ db: w.db, unitsOf: w.units, amsToApp: (/** @type {any[]} */ ams) => new Map(ams.map((a) => [a.id, w.units()[0]])),
      getRow: w.getRow, spoolLabel: String, jobEvent: Boolean, transaction: (/** @type {() => any} */ fn) => fn() });
    /** The job now. */
    const row = () => w.getRow('printer_jobs', job);
    history.logJobTray(row(), foreign(), 10, w.pid);
    history.logJobColor(row(), foreign(), 10);
    assert.equal(!!row().tray_log, noted, `${model}: slot history`);
    assert.equal(!!row().color_log, noted, `${model}: color history`);
    w.db.close();
  }
});

test('drying of a large AMS an H2D cannot carry marks no spool as dried', (t) => {
  t.after(() => delete process.env.DRY_MIN_MINUTES);
  process.env.DRY_MIN_MINUTES = '0';
  for (const [model, entries] of /** @type {[string, number][]} */ ([['H2D', 0], ['P3C', 1]])) {
    const log = [];
    const core = /** @type {any} */ ({ today: () => '2026-12-27', db: { prepare: () => ({ run: Boolean, get: () => undefined }) }, getRow: () => ({ model }), fmtDur: String,
      dryLogAdd: (id) => log.push(id), amsToApp: (/** @type {any[]} */ ams) => new Map(ams.map((a) => [a.id, { name: 'AMS 3P', slot_list: [{ spool: { id: 7 } }] }])),
      notify: Boolean, amsInserted: new Map(), spoolLabel: String, late: { dryStart: Boolean, dryEnd: Boolean, kwhTxt: String } });
    createAmsDrying(core);
    const rt = { pid: 1, dryingSince: new Map() };
    for (const left of [100, 0]) core.trackDrying({ print: { ams: { ams: [{ ...unit(33, 7), dry_time: String(left), temp: '50' }] } } }, rt);
    assert.equal(log.length, entries, model);
  }
});

/** A script of the interface in a sandbox. @param {string} name @param {Record<string, any>} stubs */
function script(name, stubs) {
  const ctx = vm.createContext({ ...stubs });
  vm.runInContext(fs.readFileSync(fileURLToPath(new URL(`../../layerholm/public/${name}`, import.meta.url)), 'utf8'), ctx);
  return (/** @type {string} */ expression) => vm.runInContext(expression, ctx);
}
/** Slot numbers from left to right by row (front, back), read from the tap areas of the live drawing. @param {number} n */
function tapRows(n) {
  const draw = { parts: /** @type {string[]} */ ([]) };
  const ts = Array.from({ length: n }, (_, i) => ({ i, t: { empty: true, slot: i + 1 } }));
  const layout = { step: 10, xF: (k) => 100 + k * 10, xB: (k) => 105 + k * 10, cyB: 0, cyF: 100, RB: 0, RF: 0 };
  script('gfx.js', { esc: String, spoolSvgPaint: () => null })('gfxAmsBigLabels')(draw, { b: { appU: { id: 1 }, trays: ts }, ts }, layout, 0);
  const hits = [...draw.parts.join('').matchAll(/<rect x="([\d.]+)" y="(\d+)"[^>]*data-ls="(\d+)"/g)].map((m) => m.slice(1).map(Number));
  return [14, 0].map((y) => hits.filter((h) => h[1] === y).sort((a, b) => a[0] - b[0]).map((h) => h[2]).join('-'));
}

test('large AMS live drawing: odd slot numbers in front, even ones behind (3P and 3H)', () => {
  assert.deepEqual(tapRows(7), ['1-3-5-7', '2-4-6']);
  assert.deepEqual(tapRows(9), ['1-3-5-7-9', '2-4-6-8']);
});

test('large AMS on the printer drawing: the same rows', () => {
  const drawing = script('printer-drawings.js', { cssCol: String, spoolSvgPaint: () => null, TERMS_UNCHECKED: '', TERMS_NEUTRAL: '' })('drawingH3Ams');
  for (const n of [7, 9]) {
    const svg = drawing('x', {}, Array.from({ length: n }, (_, i) => ({ color: `slot${i + 1};` })));
    const order = [...svg.matchAll(/fill="slot(\d+);"/g)].map((m) => Number(m[1]));
    const odd = Array.from({ length: n }, (_, i) => i + 1).filter((s) => s % 2), even = Array.from({ length: n }, (_, i) => i + 1).filter((s) => !(s % 2));
    assert.deepEqual(order, [...even, ...odd], `${n}: the back row is drawn first`);
  }
});
