// Unit test: why a job from the printer is not booked automatically (lib/printing/print-auto-booking.js bookReasons, openBookReasons,
// autoBook): no spool, spool not unambiguous, no print file, automatic booking off, over 5 kg, already finished, and the
// single "Record" tab in the Printer area. Run: node --test tests/unit/
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source as browserSource } from './browser-source.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createPrintBooking } from '../../layerholm/lib/printing/print-auto-booking.js';
import { tempDir } from '../../tools/temp-run.mjs';

const PRINTS = tempDir('lh-reason-');
fs.writeFileSync(path.join(PRINTS, 'part.gcode.3mf'), 'x');
after(() => fs.rmSync(PRINTS, { recursive: true, force: true }));

/**
 * Booking with a small database and an adjustable print file (planFor) instead of the whole core.
 * @param {{ settings?: Record<string, any>, plan?: any, job?: Record<string, any>, start?: boolean }} opts
 * @returns {{ booking: Record<string, Function>, db: DatabaseSync, bookedList: any[], jobId: number }}
 */
function layout({ settings = {}, plan = null, job = {}, start = true } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, name TEXT, state TEXT, started_at TEXT, ended_at TEXT, print_id INTEGER, dismissed INTEGER DEFAULT 0,
      file_name TEXT, file_error TEXT, start_exact INTEGER DEFAULT 1, printer_id INTEGER, plate INTEGER, book_reason TEXT, booking TEXT);
    CREATE TABLE job_events (id INTEGER PRIMARY KEY, job_id INTEGER, ts TEXT, kind TEXT, title TEXT);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, review INTEGER);`);
  const row = { name: 'Halter', state: 'RUNNING', started_at: '2026-11-28T08:00:00Z', ended_at: null, file_name: 'part.gcode.3mf', ...job };
  const jobId = Number(db.prepare('INSERT INTO printer_jobs (name, state, started_at, ended_at, file_name) VALUES (?, ?, ?, ?, ?)')
    .run(row.name, row.state, row.started_at, row.ended_at, row.file_name).lastInsertRowid);
  if (start) db.prepare("INSERT INTO job_events (job_id, ts, kind, title) VALUES (?, ?, 'start', 'started')").run(jobId, row.started_at);
  const getRow = (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  const booked = [];
  /** Remember the booking and create it as a print (like savePrint in the server, without costs). @param {any} p print */
  const savePrint = (p, alongside) => {
    booked.push(p);
    const id = Number(db.prepare('INSERT INTO prints (review) VALUES (0)').run().lastInsertRowid);
    db.prepare('UPDATE printer_jobs SET print_id = ? WHERE id = ?').run(id, p.job_id);
    alongside?.(id);
    return { id, cost: { total: 0 } };
  };
  const deps = { db, getRow, getSettings: () => settings, DATA_DIR: PRINTS, PRINTFILES_DIR: PRINTS, savePrint, updatePrint: () => {}, costsNewCompute: () => {} };
  const shared = { formatGrams: (g) => `${Math.round(g)} g`, localDay: () => '2026-11-28', photo: async () => null, planFor: (j) => (j && j.file_name ? plan : null) };
  return { booking: createPrintBooking(deps, shared), db, bookedList: booked, jobId };
}

/**
 * Print file with these filaments (as suggestFor returns them).
 * @param {object[]} filaments
 * @returns {{ plate: object, sug: object }}
 */
const file = (filaments) => ({ plate: { duration_s: 3600, filaments }, sug: { filaments, plate_id: null, hotend_ids: [] } });
const PLA_OK = { type: 'PLA', vendor: 'Bambu', used_g: 40, color: '#ffffff', best: 7, candidates: [{ spool_id: 7, label: 'PLA Weiß' }] };
const PETG_WITHOUT = { type: 'PETG', vendor: 'Bambu', used_g: 120, color: '#000000', best: null, candidates: [] };
const PETG_TWO = { ...PETG_WITHOUT, candidates: [{ spool_id: 3, label: 'Bambu PETG Schwarz', location: 'AMS 1' }, { spool_id: 4, label: 'PETG Grau' }] };

/** Remembered reasons of a job. @type {(db: DatabaseSync, id: number) => any[]} */
const remembered = (db, id) => JSON.parse(db.prepare('SELECT book_reason FROM printer_jobs WHERE id = ?').get(id).book_reason || '[]');

test('keine Rolle: nicht gebucht, Grund nennt Filament 2 und führt zum AMS', () => {
  const { booking, db, bookedList: booked, jobId } = layout({ plan: file([PLA_OK, PETG_WITHOUT]) });
  assert.equal(booking.autoBook(jobId), null);
  assert.equal(booked.length, 0);
  const [reason] = remembered(db, jobId);
  assert.equal(reason.code, 'no_spool');
  assert.match(reason.text, /^Für Filament 2 \(Bambu PETG, 120 g\) ist keine passende Rolle eingetragen$/);
  const card = booking.openBookReasons(db.prepare('SELECT * FROM printer_jobs WHERE id = ?').get(jobId));
  assert.equal(card[0].link, '#ams');
  assert.equal(card[0].button, 'Rolle zuordnen');
  assert.equal(card[0].color, '#000000');
});

test('Rolle nicht eindeutig: Zahl der möglichen Rollen und beste Wahl', () => {
  const { booking, db, bookedList: booked, jobId } = layout({ plan: file([PETG_TWO]) });
  assert.equal(booking.autoBook(jobId), null);
  assert.equal(booked.length, 0);
  const [reason] = remembered(db, jobId);
  assert.equal(reason.code, 'uncertain');
  assert.match(reason.text, /Rolle nicht eindeutig \(2 mögliche Rollen, keine passt sicher; am ehesten Bambu PETG Schwarz · AMS 1\)/);
});

test('keine Druckdatei: Grund „datei“, auf der Karte genauer (z. B. Fehler beim Holen)', () => {
  const { booking, db, jobId } = layout({ job: { file_name: null } });
  assert.equal(booking.autoBook(jobId), null);
  const job = db.prepare('SELECT * FROM printer_jobs WHERE id = ?').get(jobId);
  assert.deepEqual(booking.bookReasons(job).map((g) => g.code), ['file']);
  const card = booking.openBookReasons(job, () => ({ code: 'file', text: 'Die Druckdatei konnte nicht vom Drucker geholt werden: Zeitüberschreitung' }));
  assert.equal(card.length, 1);
  assert.match(card[0].text, /konnte nicht vom Drucker geholt werden/);
});

test('gelöschte Druckdatei und Datei ohne Filament', () => {
  const way = layout({ job: { file_name: 'does-not-exist.3mf' } });
  assert.match(way.booking.bookReasons(way.db.prepare('SELECT * FROM printer_jobs').get())[0].text, /nicht mehr da/);
  const empty = layout({ plan: file([{ ...PLA_OK, used_g: 0.2 }]) });
  assert.deepEqual(empty.booking.bookReasons(empty.db.prepare('SELECT * FROM printer_jobs').get()).map((g) => g.code), ['no_filament']);
});

test('automatisch buchen aus: erster Grund mit Sprung zur Einstellung, obwohl alles passt', () => {
  const { booking, db, bookedList: booked, jobId } = layout({ settings: { auto_book: 0 }, plan: file([PLA_OK]) });
  assert.equal(booking.autoBook(jobId), null);
  assert.equal(booked.length, 0);
  const card = booking.openBookReasons(db.prepare('SELECT * FROM printer_jobs WHERE id = ?').get(jobId));
  assert.equal(card[0].code, 'off');
  assert.equal(card[0].link, '#settings?g=printer&f=auto_book');
});

test('über 5 kg Filament: nicht gebucht, eigener Grund', () => {
  const { booking, db, bookedList: booked, jobId } = layout({ plan: file([{ ...PLA_OK, used_g: 6000 }]) });
  assert.equal(booking.autoBook(jobId), null);
  assert.equal(booked.length, 0);
  assert.deepEqual(remembered(db, jobId).map((g) => g.code), ['quantity']);
});

test('mehrere Gründe nach Wichtigkeit: aus vor Rolle vor Menge', () => {
  const { booking, db } = layout({ settings: { auto_book: '0' }, plan: file([{ ...PETG_WITHOUT, used_g: 5500 }]) });
  assert.deepEqual(booking.bookReasons(db.prepare('SELECT * FROM printer_jobs').get()).map((g) => g.code), ['off', 'no_spool', 'quantity']);
});

test('alles eindeutig: genau einmal gebucht, kein Grund gemerkt', () => {
  const { booking, db, bookedList: booked, jobId } = layout({ plan: file([PLA_OK]) });
  assert.ok(booking.autoBook(jobId));
  assert.equal(booking.autoBook(jobId), null, 'zweiter Aufruf bucht nicht noch einmal');
  assert.equal(booked.length, 1);
  assert.deepEqual(booked[0].items, [{ spool_id: 7, grams: 40 }]);
  assert.equal(remembered(db, jobId).length, 0);
});

test('Druck schon zu Ende: „ende“ bzw. „offline“ bleibt auf der Karte, auch wenn die Rollen jetzt passen', () => {
  const end = layout({ plan: file([PLA_OK]), job: { ended_at: '2026-11-28T09:00:00Z', state: 'FINISH' } });
  assert.equal(end.booking.autoBook(end.jobId), null);
  assert.equal(end.bookedList.length, 0);
  const card = end.booking.openBookReasons(end.db.prepare('SELECT * FROM printer_jobs').get());
  assert.deepEqual(card.map((g) => g.code), ['ended']);
  const offline = layout({ plan: file([PLA_OK]), job: { ended_at: '2026-11-28T09:00:00Z', state: 'FINISH' }, start: false });
  offline.booking.autoBook(offline.jobId);
  assert.match(offline.booking.openBookReasons(offline.db.prepare('SELECT * FROM printer_jobs').get())[0].text, /als die App nicht lief/);
});

test('Grund inzwischen behoben: Karte sagt „Beim Druckstart … inzwischen behoben“', () => {
  const { booking, db, jobId } = layout({ plan: file([PETG_WITHOUT]) });
  booking.autoBook(jobId);
  db.prepare('UPDATE printer_jobs SET ended_at = ? WHERE id = ?').run('2026-11-28T09:00:00Z', jobId);
  const fixed = layout({ plan: file([PLA_OK]) }).booking; // same reasons logic, now with a matching spool
  const card = fixed.openBookReasons(db.prepare('SELECT * FROM printer_jobs WHERE id = ?').get(jobId));
  assert.equal(card[0].code, 'resolved');
  assert.match(card[0].text, /^Beim Druckstart: Für Filament 1 .* inzwischen behoben/);
});

test('the number on the tab "record" counts the open jobs from the printer and says so', async () => {
  /** Stand-in for calls without an effect here. @returns {void} */
  const none = () => {};
  const badges = new Map(['record', 'history', 'queue'].map((k) => [`[data-dtb="${k}"]`, { classList: { toggle: none }, setAttribute: none }]));
  /** Answers of the server: two jobs to record and one that still runs, one print to rate, three planned. @returns {Promise<any>} */
  const api = async (/** @type {string} */ _, /** @type {string} */ p) => (p === 'printer/jobs' ? [{}, { running: true }, {}] : p === 'printreview' ? { review: 1 } : { open: 3 });
  /** Every feature is on. @returns {boolean} */
  const feat = () => true;
  /** Badge of a tab. @returns {any} */
  const $ = (/** @type {string} */ id) => badges.get(id) ?? null;
  const ctx = vm.createContext({ api, feat, $, viewerOnly: () => false });
  const printer = browserSource('printer.js');
  const hint = /^const PRINTER_BADGE_HINT = .*$/m.exec(printer)?.[0];
  const update = cut(browserSource('router.js'), 'async function routerUpdatePrintBadge');
  vm.runInContext(`let routerPrintCounts = {}; ${hint}\n${cut(printer, 'function printerNavBadges')}\n${update}`, ctx);
  await ctx.routerUpdatePrintBadge();
  const shown = [...badges.values()].map((b) => `${b.textContent} ${b.title}`);
  assert.deepEqual(shown, ['2 2 zu erfassen', '1 1 zu bewerten', '3 3 geplant']);
});

test('Bereich Drucker: ein Reiter „Erfassen“ für Aufträge vom Drucker und selbst erfassen', () => {
  const ctx = vm.createContext({ feat: () => true });
  const printer = browserSource('printer.js');
  vm.runInContext(/^const PRINTER_TABS = [^]*?^const printerTabs = .*$/m.exec(printer)[0] + '\nglobalThis.tabs = printerTabs();', ctx);
  const tab = new Map(ctx.tabs.map(([k, l]) => [k, l]));
  assert.deepEqual([...tab.keys()], ['live', 'record', 'history', 'queue']);
  assert.equal(tab.get('record'), 'Druck erfassen', 'Prüflauf 6, Lb6-3: eindeutig (nicht „Drucker erfassen“)');
  assert.equal(tab.get('history'), 'Verlauf');
});

// Tiny amounts (owner 04.12.): 0.37 g black for eyes were never booked (limit 0.5 g). If the print file reports the filament
// explicitly as used, it is booked with a certain spool; without that hint the limit stays, an unclear tiny amount holds nothing up.
const BLACK_SMALL = { type: 'PLA', vendor: 'Sunlu', used_g: 0.37, color: '#000000', best: 16, used: true, candidates: [{ spool_id: 16, label: 'PLA Schwarz' }] };

test('Kleinstmenge, ausdrücklich benutzt: wird mitgebucht (0,4 g)', () => {
  const { booking, bookedList: booked, jobId } = layout({ plan: file([PLA_OK, BLACK_SMALL]) });
  assert.ok(booking.autoBook(jobId));
  assert.deepEqual(booked[0].items, [{ spool_id: 7, grams: 40 }, { spool_id: 16, grams: 0.4 }]);
});

test('Kleinstmenge ohne Hinweis bzw. ohne sichere Rolle: nicht gebucht, Rest trotzdem', () => {
  for (const small of [{ ...BLACK_SMALL, used: false }, { ...BLACK_SMALL, best: null, candidates: [] }]) {
    const { booking, db, bookedList: booked, jobId } = layout({ plan: file([PLA_OK, small]) });
    assert.ok(booking.autoBook(jobId), 'die unklare Kleinstmenge hält das Buchen nicht auf');
    assert.deepEqual(booked[0].items, [{ spool_id: 7, grams: 40 }]);
    assert.deepEqual(remembered(db, jobId), []);
  }
});

test('Kleinstmenge bei abgebrochenem Druck anteilig; unter 0,05 g nichts', async () => {
  const { bookPositions: bookPositions } = await import('../../layerholm/lib/printing/print-auto-booking.js');
  assert.deepEqual(bookPositions([BLACK_SMALL], 50), [{ spool_id: 16, grams: 0.2 }]);
  assert.deepEqual(bookPositions([BLACK_SMALL], 10), []);
});

test('Druckdatei: „genutzt“ kommt aus directly_used / used_for_object (wie Bambu Studio 2.x)', async () => {
  const { zipBuild } = await import('../zip-build.mjs');
  const { parse3mf } = await import('../../layerholm/lib/util/zip3mf.js');
  const slice = `<?xml version="1.0" encoding="UTF-8"?><config><plate><metadata key="index" value="1"/><metadata key="prediction" value="600"/>
    <filament id="1" type="PLA" color="#FFFFFF" used_m="3.76" used_g="11.20" directly_used="true"/>
    <filament id="4" type="PLA" color="#000000" used_m="0.12" used_g="0.37" used_for_object="true" directly_used="true"/>
    <filament id="5" type="PLA" color="#FF0000" used_m="0.01" used_g="0.03"/></plate></config>`;
  const info = parse3mf(zipBuild([['Metadata/slice_info.config', slice]]), 'eyes.gcode.3mf');
  const fil = info.plates[0].filaments;
  assert.deepEqual(fil.map((f) => [f.color, f.used_g, f.used]), [['#FFFFFF', 11.2, true], ['#000000', 0.37, true], ['#FF0000', 0.03, false]]);
});
