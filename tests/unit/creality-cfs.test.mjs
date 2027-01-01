// Creality CFS: slots and debit per color

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cfsSlots, cfsMaterial, cfsColor } from '../../layerholm/lib/printers/adapters/creality-cfs.js';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { cfsPlan, cfsConsumption } from '../../layerholm/lib/inventory/cfs-debit.js';
import { createPrintBooking } from '../../layerholm/lib/printing/print-auto-booking.js';
import { tempDir } from '../../tools/temp-run.mjs';

// ---------- creality cfs ----------
// Unit tests: Creality CFS slots from the object "box" (lib/printers/adapters/creality-cfs.js), format from real K2 recordings
// (fixture tests/data/k2-cfs-box.json, shortened by hand, all identifiers made up).

const FIXTURE = JSON.parse(fs.readFileSync(new URL('../data/k2-cfs-box.json', import.meta.url), 'utf8')).calm;
/** Fresh copy of the box from the fixture. @returns {any} */
const box = () => structuredClone(FIXTURE.box);

test('echtes Format: vier Fächer mit Farbe und Material, aktives Fach D', () => {
  const r = cfsSlots(box());
  assert.equal(r.slots?.length, 4);
  assert.deepEqual(r.slots?.map((s) => [s.type, s.color, s.name]), [['PLA', '#72a530', ''], ['PLA', '#ffffff', ''], ['PLA', '#fff014', ''], ['PLA', '#000000', '']]);
  assert.equal(r.slot_now, 3);
  assert.ok(r.slots?.every((s) => !('remain_len' in s)), 'Restlänge 0 wird nicht gemeldet');
});

test('aktives Fach: A–D der angeschlossenen Einheit, leer beim Wechsel ist unbekannt', () => {
  for (const [f, n] of [['A', 0], ['b', 1], ['C', 2], ['D', 3]]) { const b = box(); b.T1.filament = f; assert.equal(cfsSlots(b).slot_now, n, f); }
  for (const f of ['', 'None', null, undefined, 'E', 7, ['A']]) { const b = box(); b.T1.filament = f; assert.equal(cfsSlots(b).slot_now, null, String(f)); }
});

test('unbekannter Materialcode bleibt ehrlich unbekannt, Klartext aus same_material wird gelernt', () => {
  const b = box();
  b.T1.material_type = ['001001', '009999', '008888', '-1'];
  b.same_material.push(['008888', '0123456', ['T1C'], 'PETG-CF']);
  const t = cfsSlots(b).slots?.map((s) => s.type);
  assert.deepEqual(t, ['PLA', 'Unbekannt (009999)', 'PETG-CF', '']);
  assert.equal(cfsMaterial('001001'), 'PLA');
  assert.equal(cfsMaterial('-1'), '');
});

test('Hersteller und Restlänge nur mit Aussage (RFID-Spule: ungeprüft, hier mit erfundenen Werten)', () => {
  const b = box();
  b.T1.vender = ['Beispielfilament', 'unknown', '-1', ''];
  b.T1.remain_len = ['245', '0', '-1', 'abc'];
  const s = cfsSlots(b).slots || [];
  assert.equal(s[0].name, 'Beispielfilament');
  assert.equal(s[0].remain_len, 245, 'remain_len is metres and is passed on unchanged');
  for (const i of [1, 2, 3]) { assert.equal(s[i].name, ''); assert.ok(!('remain_len' in s[i]), `Fach ${i}`); }
});

test('RFID-Datensatz statt Hersteller ist kein Name (K2 Plus, Aufzeichnung 15.12.2026)', () => {
  const b = box();
  b.T1.vender = ['CA7240276A210100100000000165000001000000', 'Beispielfilament', 'unknown', 'ABCDEF'];
  const s = cfsSlots(b).slots || [];
  assert.deepEqual(s.map((x) => x.name), ['', 'Beispielfilament', '', 'ABCDEF']);
});

test('mehrere Einheiten: Fächer zählen durch, nicht angeschlossene Einheiten fallen weg, Lücken bleiben leer', () => {
  const b = box();
  b.T3 = { ...structuredClone(b.T1), filament: 'None', color_value: ['0ff0000', '-1', '-1', '-1'], material_type: ['001001', '-1', '-1', '-1'] };
  const r = cfsSlots(b);
  assert.equal(r.slots?.length, 12, 'Einheit 3 endet bei Fach 12; die abgetrennte Einheit 2 bleibt als leere Fächer dazwischen');
  assert.equal(r.slots?.[8].color, '#ff0000');
  assert.ok(r.slots?.slice(4, 8).every((s) => !s.type));
  assert.equal(r.slot_now, 3, 'nur Einheit 1 nennt ein Fach');
  b.T3.filament = 'B';
  assert.equal(cfsSlots(b).slot_now, null, 'zwei Einheiten mit Buchstaben: nicht sicher, welche liefert');
  const only = box(); delete only.T1;
  assert.deepEqual(cfsSlots(only), {}, 'keine angeschlossene Einheit');
});

test('kaputte und fehlende Felder werfen nicht', () => {
  for (const broken of [undefined, null, 5, 'x', [], {}, { T1: null }, { T1: 'x' }, { T1: {} }, { T1: { state: 'connect' } },
    { T1: { state: 'connect', material_type: 'PLA', color_value: { a: 1 }, vender: 5, remain_len: [{}], filament: {} } },
    { T1: { type: 'CFS', material_type: [null, undefined, {}, []], color_value: [null, 7] } }, { T9: { state: 'connect' } }, { same_material: 5, T1: { state: 'connect' } }]) {
    assert.doesNotThrow(() => cfsSlots(/** @type {any} */ (broken)));
  }
  assert.equal(cfsSlots({ T1: { state: 'connect' } }).slots?.every((s) => !s.type), true);
  assert.equal(cfsColor('zzz'), '');
  assert.equal(cfsColor('0ff0000'), '#ff0000');
});

// ---------- cfs debit ----------
// Unit test: debit per color on the Creality K2 with CFS (lib/inventory/cfs-debit.js) – color n belongs in CFS slot n, the spool in the slot is
// booked automatically; empty slot, wrong variety or color, switched off or no consumption reported = not booked ("To record").

const EMPTY = tempDir('lh-cfs-');

/** Raw state as the Moonraker adapter delivers it. @param {number[]} g grams per color @param {string[]} colors @returns {object} */
const raw = (g, colors) => ({ print: { filament_used_g: g, filament_colors: colors } });
/** Four slots of a CFS unit according to the printer. @param {Array<[string, string]>} compartment [variety, color] per slot @returns {object} */
const unitOf = (compartment) => ({ id: 0, trays: compartment.map(([type], i) => ({ slot: i + 1, type, empty: !type })) });

/** App unit 10 for every unit of the printer (like amsToApp). @param {Array<{ id: number }>} ams @returns {Map<number, { id: number }>} */
function unitsToApp(ams) {
  return new Map(ams.map((a) => [a.id, { id: 10 }]));
}
/**
 * Suggestion like suggestFor: candidates exist, but the score choice (spool 3) must not decide – so the test checks best.
 * @param {{ filaments: object[] }} plate plate
 * @returns {object}
 */
function suggestion(plate) {
  const candidate = [{ spool_id: 3, label: 'PLA grün' }];
  return { ...plate, filaments: plate.filaments.map((f) => ({ ...f, best: 3, candidates: candidate })), plate_id: null, hotend_ids: [] };
}

/**
 * Small world: app unit 1 with spools in slot 1 (PLA red) and slot 2 (PETG blue); printer reports four slots.
 * @param {{ settings?: object, rawStock?: object|null, compartment?: Array<[string, string]> }} [opt]
 * @returns {{ db: DatabaseSync, deps: Record<string, any>, job: Record<string, any> }}
 */
function world({ settings = {}, rawStock = raw([12.5, 30], ['#ff0000', '#0000ff']), compartment = [['PLA', ''], ['PETG', ''], ['', ''], ['', '']] } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE spools (id INTEGER PRIMARY KEY, material TEXT, color_hex TEXT, status TEXT, ams_unit_id INTEGER, ams_slot INTEGER);
    CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, name TEXT, state TEXT, started_at TEXT, ended_at TEXT, print_id INTEGER, dismissed INTEGER DEFAULT 0,
      file_name TEXT, file_error TEXT, start_exact INTEGER DEFAULT 1, printer_id INTEGER, plate INTEGER, book_reason TEXT, booking TEXT);
    CREATE TABLE job_events (id INTEGER PRIMARY KEY, job_id INTEGER, ts TEXT, kind TEXT, title TEXT);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, review INTEGER);`);
  db.exec("INSERT INTO spools VALUES (1, 'PLA', '#ee1111', 'opened', 10, 1), (2, 'PETG', '#1111ee', 'new', 10, 2), (3, 'PLA', '#00ff00', 'new', NULL, NULL)");
  db.exec("INSERT INTO printer_jobs (id, name, state, started_at, printer_id) VALUES (1, 'Colorful', 'RUNNING', '2026-12-07T08:00:00Z', 1)");
  db.exec("INSERT INTO job_events (job_id, ts, kind, title) VALUES (1, '2026-12-07T08:00:00Z', 'start', 'Start')");
  const unit = unitOf(compartment);
  const deps = {
    db, getSettings: () => settings, runtimes: new Map([[1, { conn: { raw: () => rawStock } }]]), bambuLive: () => ({ ams: rawStock ? [unit] : [] }),
    amsToApp: unitsToApp, suggestFor: suggestion,
  };
  return { db, deps, job: db.prepare('SELECT * FROM printer_jobs WHERE id = 1').get() };
}

test('Verbrauch je Farbe: Farbe n = Fach n, Farben ohne Gramm fallen weg, Unsinn wird übergangen', () => {
  assert.deepEqual(cfsConsumption(raw([0, 5, 'x', 7.5], ['#111111', '#222222'])).map((f) => [f.index, f.used_g, f.color]), [[1, 5, '#222222'], [3, 7.5, null]]);
  assert.deepEqual(cfsConsumption({ print: {} }), []);
  assert.deepEqual(cfsConsumption(null), []);
});

test('Rollen aus den Fächern: Fach 1 und 2 passen, die Punktzahl-Wahl (Rolle 3) zählt nicht', () => {
  const { deps, job } = world();
  const plan = cfsPlan(deps, job);
  assert.deepEqual(plan.sug.filaments.map((f) => [f.used_g, f.best]), [[12.5, 1], [30, 2]]);
  assert.equal(plan.sug.filaments[0].type, 'PLA');
});

test('leeres Fach: keine sichere Rolle', () => {
  const { deps, job } = world({ rawStock: raw([5, 5, 8], ['#ff0000', '#0000ff', '#00ff00']) });
  assert.deepEqual(cfsPlan(deps, job).sug.filaments.map((f) => f.best), [1, 2, null]);
});

test('Rolle passt nicht zur Sorte im Fach: Rückfrage statt Buchung', () => {
  const { deps, job } = world({ compartment: [['ABS', ''], ['PETG', ''], ['', ''], ['', '']] });
  assert.deepEqual(cfsPlan(deps, job).sug.filaments.map((f) => f.best), [null, 2]);
});

test('a spool with the brand in front of the kind („Hyper PLA“) is the PLA of the slot', () => {
  const { db, deps, job } = world();
  db.exec("UPDATE spools SET material = 'Hyper PLA' WHERE id = 1");
  assert.deepEqual(cfsPlan(deps, job).sug.filaments.map((f) => f.best), [1, 2]);
});

test('Farbe weicht stark ab: Rückfrage statt Buchung', () => {
  const { deps, job } = world({ rawStock: raw([10, 10], ['#00ff00', '#0000ff']) });
  assert.deepEqual(cfsPlan(deps, job).sug.filaments.map((f) => f.best), [null, 2]);
});

test('color limit: just below the similar distance is booked, just above it asks', () => {
  /** Spool booked for the first colour of a print that reports this colour. @param {string} color @returns {number|null} */
  const best = (color) => { const { deps, job } = world({ rawStock: raw([10, 10], [color, '#0000ff']) }); return cfsPlan(deps, job).sug.filaments[0].best; };
  assert.equal(best('#ad1111'), 1, 'distance 109 from the spool in slot 1 (#ee1111)');
  assert.equal(best('#ab1111'), null, 'distance 112');
});

test('abgeschaltet oder kein Verbrauch gemeldet: kein Plan', () => {
  assert.equal(cfsPlan(world({ settings: { ui: { features: { cfs_debit: false } } } }).deps, world().job), null);
  const without = world({ rawStock: raw([], []) });
  assert.equal(cfsPlan(without.deps, without.job), null);
  const noRaw = world({ rawStock: null });
  assert.equal(cfsPlan(noRaw.deps, noRaw.job), null);
});

/** Book with the plan from cfsPlan instead of a print file. @param {ReturnType<typeof world>} w @returns {{ booking: Record<string, Function>, bookedList: any[] }} */
function book(w) {
  const booked = [];
  /** Remember the booking and create it as a print. @param {any} p print @returns {{ id: number, cost: { total: number } }} */
  const savePrint = (p, alongside) => {
    booked.push(p);
    const id = Number(w.db.prepare('INSERT INTO prints (review) VALUES (0)').run().lastInsertRowid);
    w.db.prepare('UPDATE printer_jobs SET print_id = ? WHERE id = ?').run(id, p.job_id);
    alongside?.(id);
    return { id, cost: { total: 0 } };
  };
  /** Row of a table. @param {string} t @param {number} id @returns {any} */
  const getRow = (t, id) => w.db.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(id);
  const deps = { db: w.db, getRow, getSettings: () => ({}), DATA_DIR: EMPTY, PRINTFILES_DIR: EMPTY, savePrint,
    updatePrint: Function.prototype, costsNewCompute: Function.prototype };
  const shared = { formatGrams: (g) => `${Math.round(g)} g`, localDay: () => '2026-12-07', photo: async () => null, planFor: (j) => cfsPlan(w.deps, j) };
  return { booking: createPrintBooking(deps, shared), bookedList: booked };
}

test('automatisch buchen: je Farbe die Rolle im Fach, Gramm vom Drucker', () => {
  const w = world();
  const { booking, bookedList: booked } = book(w);
  assert.ok(booking.autoBook(1));
  assert.deepEqual(booked[0].items, [{ spool_id: 1, grams: 12.5 }, { spool_id: 2, grams: 30 }]);
});

test('automatisch buchen: unklares Fach = nichts gebucht, Grund „Rolle zuordnen“', () => {
  const w = world({ rawStock: raw([5, 5, 8], ['#ff0000', '#0000ff', '#00ff00']) });
  const { booking, bookedList: booked } = book(w);
  assert.equal(booking.autoBook(1), null);
  assert.equal(booked.length, 0);
  const [reason] = booking.openBookReasons(w.job);
  assert.equal(reason.code, 'uncertain');
  assert.equal(reason.link, '#ams');
});

test('zwei CFS-Einheiten: Farbe 8 gehört in Einheit 2, Fach 4 (je Einheit vier Fächer, Lauf 10 Mutant M7)', () => {
  const w = world();
  const two = [{ id: 0, trays: [1, 2, 3, 4].map((slot) => ({ slot, type: 'PLA', empty: false })) },
    { id: 1, trays: [1, 2, 3, 4].map((slot) => ({ slot, type: 'PLA', empty: false })) }];
  w.db.exec("INSERT INTO spools VALUES (4, 'PLA', '#ee1111', 'new', 11, 4), (5, 'PLA', '#ee1111', 'new', 10, 4)");
  const gramList = [0, 0, 0, 0, 0, 0, 0, 9];
  const colors = gramList.map(() => '#ff0000');
  const deps = { ...w.deps, runtimes: new Map([[1, { conn: { raw: () => raw(gramList, colors) } }]]), bambuLive: () => ({ ams: two }),
    amsToApp: () => new Map([[0, { id: 10 }], [1, { id: 11 }]]) };
  assert.deepEqual(cfsPlan(deps, w.job).sug.filaments.map((f) => f.best), [4], 'Farbe 8 = Einheit 2 (App 11), Fach 4');
  const three = { ...deps, runtimes: new Map([[1, { conn: { raw: () => raw([0, 0, 0, 7], ['#ff0000', '#ff0000', '#ff0000', '#ff0000']) } }]]) };
  assert.deepEqual(cfsPlan(three, w.job).sug.filaments.map((f) => f.best), [5], 'Farbe 4 = Einheit 1 (App 10), Fach 4');
});
