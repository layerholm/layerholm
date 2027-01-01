// Queue: schedule, cleanup, spool check and private print folders

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createSchedule, createPrinterFit } from '../../layerholm/lib/core/schedule.js';
import fs from 'node:fs';
import path from 'node:path';
import { createQueueFiles, inboxFolderMode, whyBestPrinter } from '../../layerholm/lib/printing/queue.js';
import { createMoonraker } from '../../layerholm/lib/printers/adapters/moonraker.js';
import { createAiQueue } from '../../layerholm/lib/ai/ai-queue.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { createStartCheck } from '../../layerholm/lib/printing/print-start-check.js';
import { createHelpers } from '../../layerholm/lib/core/core-basics.js';
import { hourInTimeZone } from '../../layerholm/lib/util/util.js';
import { APP_URL } from '../helpers.mjs';

// ---------- schedule ----------
// Unit tests: schedule of the queue (lib/core/schedule.js, audit run 8, J8-07) – material type fits, color loaded, order
// of the entries, remaining amount (running copy, remaining time of the printer, spool with less left first), time windows (quiet hours, PV).
// The core is built by hand: real createSchedule/createPrinterPassung, only database, live state and queue are stubs.
// "now" is fixed (mock.timers), local time Europe/Berlin (lib/util/util.js TZ).

const MIN = 60000, STD = 60 * MIN;
/** Summer time (UTC+2): 10.07.2026 12:00 local time */
const NOON = Date.parse('2026-07-10T10:00:00Z');
const ROT = '#ff0000', BLUE = '#0000ff';

/**
 * Rows of the queue like lib/printing/queue.js queueRows, but only with what the schedule reads (fit per printer real).
 * @param {Record<string, any>} core
 * @param {any[]} items open entries
 * @param {any[]} printers printers
 * @param {Map<number, any>} lives live state per printer
 * @returns {any[]}
 */
function linesOfQueue(core, items, printers, lives) {
  const qc = { items, lives, runningId: core.runningEntries(items, printers, lives), defectSet: new Set() };
  return items.map((it) => ({ id: it.id, name: it.name, qty: it.qty, duration_s: it.duration_s, printers: printers.map((p) => core.printerFitFor(it, p, qc)) }));
}

/**
 * Core with two printers; printer 1 has red PLA loaded, printer 2 blue.
 * @param {{ settings?: Record<string, any>, an?: string[], live?: Record<number, any>, items?: any[], roles?: any[] }} [o]
 * @returns {Record<string, any>}
 */
function coreBuild(o = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, model TEXT, active INTEGER DEFAULT 1);
    INSERT INTO printers (id, name) VALUES (1, 'Eins'), (2, 'Zwei');
    CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, printer_id INTEGER, name TEXT, ended_at TEXT);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, material TEXT, color_hex TEXT, status TEXT, ams_unit_id INTEGER, is_sample INTEGER, rest REAL, location TEXT)`);
  for (const r of o.roles || []) db.prepare("INSERT INTO spools (id, material, color_hex, status, rest) VALUES (?, ?, ?, 'new', ?)").run(r.id, r.material, r.color_hex, r.rest);
  /** AMS with one spool in slot 1, slot 2 empty. @type {(type: string, color: string) => any} */
  const compartment = (type, color) => ({ name: 'AMS 1', trays: [{ slot: 1, type, color, empty: false }, { slot: 2, empty: true }] });
  const live = { 1: { status: 'connected', ams: [compartment('PLA', ROT)] }, 2: { status: 'connected', ams: [compartment('PLA', BLUE)] }, ...(o.live || {}) };
  const an = new Set(o.an || []);
  const core = { db, getSettings: () => o.settings || {}, effRemaining: (s) => s.rest, spoolLabel: (s) => `Rolle ${s.id}` };
  core.late = { bambuLive: (pid) => live[pid], featOn: (k) => an.has(k), ACTIVE: () => new Set(['RUNNING']), runtimes: () => new Map([[1, {}], [2, {}]]),
    assist: () => ({ plannedList: () => ({ items: o.items || [] }), shortages: () => [] }), nozzleCheck: () => ({ ok: true }),
    matchJob: (cur, items) => items.find((i) => i.name === cur.name), printerConfig: () => ({ iface: 'bambu' }),
    queueRows: (items, printers, lives) => linesOfQueue(core, items, printers, lives), mainPrinterId: () => 1 };
  createSchedule(core);
  createPrinterFit(core);
  return core;
}
/** Queue entry. @type {(id: number, color: string, h: number, qty?: number, type?: string) => any} */
const entry = (id, color, h, qty = 1, type = 'PLA') => ({ id, name: `E${id}`, qty, duration_s: h * 3600, filaments: [{ type, color, used_g: 10 }] });
/** Plan entries in short: [printer, start in min from now]. @type {(row: any) => Array<[number, number]>} */
const short = (row) => row.plan.map((e) => [e.printer_id, (Date.parse(e.start) - NOON) / MIN]);

test('Materialtyp: leer = egal, „PLA“ passt zu „PLA+“ und „PLA Basic“, nicht zu PETG', () => {
  const { typeFits } = coreBuild();
  assert.equal(typeFits('PLA', 'PLA+'), true);
  assert.equal(typeFits('pla basic', 'PLA'), true);
  assert.equal(typeFits('', 'PETG'), true);
  assert.equal(typeFits('PLA', 'PolyTerra PLA'), true, 'brand name in front of the kind');
  assert.equal(typeFits('PLA', 'Hyper PLA-CF'), false);
  assert.equal(typeFits('PETG', 'PLA'), false);
  assert.equal(typeFits('ABS', 'ASA'), false);
});

test('Farbe geladen: RGB-Abstand unter 70 passt (Rot ↔ #e4002b), darüber fehlt das Filament', () => {
  const k = coreBuild();
  const qc = { items: [], lives: new Map([[1, k.late.bambuLive(1)]]), runningId: new Map(), defectSet: new Set() };
  /** Does an entry in this color fit on printer 1? @type {(color: string, type?: string) => any} */
  const fits = (color, type = 'PLA') => k.printerFitFor(entry(1, color, 1, 1, type), { id: 1, name: 'Eins' }, qc);
  assert.equal(fits('#e4002b').fits, true, 'Abstand 50,8');
  assert.equal(fits('#c00000').fits, true, 'Abstand 63');
  assert.equal(fits('#a00000').fits, false, 'Abstand 95');
  assert.equal(fits(ROT, 'PETG').fits, false, 'falsches Material');
  assert.deepEqual(fits('#a00000').missing, [{ type: 'PLA', color: '#a00000' }]);
});

test('a check of the rest that fails is marked: no roll is called enough', (t) => {
  t.mock.method(console, 'error', () => {});
  const k = coreBuild({ an: ['spool_enough'] });
  /** The check breaks. @returns {never} */
  const broken = () => { throw new Error('nicht lesbar'); };
  k.late.assist = () => ({ shortages: broken, unweighed: broken });
  const qc = { items: [], lives: new Map([[1, k.late.bambuLive(1)]]), runningId: new Map(), defectSet: new Set() };
  const fit = k.printerFitFor(entry(1, ROT, 1), { id: 1, name: 'Eins' }, qc);
  assert.deepEqual([fit.short, fit.unweighed, fit.rest_unchecked], [[], [], true]);
});

test('Reihenfolge: jeder Eintrag auf den Drucker mit seiner Farbe, Kopien nacheinander mit 5 min zum Abräumen', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON });
  const k = coreBuild({ items: [entry(1, ROT, 1, 2), entry(2, BLUE, 2), entry(3, ROT, 0.5)] });
  const [a, b, c] = k.queueFit();
  assert.deepEqual(short(a), [[1, 0], [1, 65]], 'Rot zweimal auf Drucker 1: 0 und 60 + 5 min');
  assert.deepEqual(short(b), [[2, 0]], 'Blau sofort auf Drucker 2');
  assert.deepEqual(short(c), [[1, 130]], 'dritter Eintrag (Rot) hinter den beiden Kopien: 2 × 65 min');
  assert.ok(a.plan.every((e) => e.change === false));
  assert.equal(Date.parse(a.plan[0].end) - NOON, STD, 'Ende = Start + Dauer');
});

test('nichts passt: frühester freier Drucker mit „Filament wechseln“; ohne Dauer kein Plan', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON });
  const k = coreBuild({ items: [entry(1, BLUE, 3), entry(2, '#00ff00', 1), { ...entry(3, ROT, 1), duration_s: 0 }] });
  const [, green, without] = k.queueFit();
  assert.deepEqual(short(green), [[1, 0]], 'Drucker 1 ist frei (Drucker 2 druckt 3 h Blau)');
  assert.equal(green.plan[0].change, true);
  assert.deepEqual(without.plan, []);
});

test('Restmenge: druckender Drucker erst nach seiner Restzeit frei, die laufende Kopie zählt nicht mehr mit', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON });
  const running = { status: 'connected', ams: [{ name: 'AMS 1', trays: [{ slot: 1, type: 'PLA', color: ROT, empty: false }] }],
    print: { state: 'RUNNING', file: 'E1', remaining_min: 40, percent: 50 } };
  const k = coreBuild({ live: { 1: running }, items: [entry(1, ROT, 1, 3)] });
  const [a] = k.queueFit();
  assert.equal(a.printers[0].running, true, 'Drucker 1 druckt gerade Eintrag 1');
  assert.deepEqual(short(a), [[1, 40], [1, 105]], 'noch 2 von 3 Kopien, ab 40 min (Restzeit), dann + 65 min');
});

/** Fit of a green entry on printer 1, with the swap suggestion. @param {Record<string, any>} k core @returns {any} */
const swapFor = (k) => k.printerFitFor(entry(1, '#00ff00', 1), { id: 1, name: 'Eins' },
  { items: [], lives: new Map([[1, k.late.bambuLive(1)]]), runningId: new Map(), defectSet: new Set() });

test('Restmenge beim Rollentausch: bei gleicher Farbe die Rolle mit weniger Rest, ins leere Fach', () => {
  const k = coreBuild({ an: ['spool_swap'], roles: [{ id: 7, material: 'PLA', color_hex: '#00ff00', rest: 800 },
    { id: 8, material: 'PLA', color_hex: '#00ff00', rest: 300 }, { id: 9, material: 'PETG', color_hex: '#00ff00', rest: 50 }] });
  const fit = swapFor(k);
  assert.equal(fit.swap.length, 1);
  assert.equal(fit.swap[0].take.id, 8, 'PLA mit 300 g statt 800 g; PETG passt nicht');
  assert.equal(fit.swap[0].into.slot, 2, 'leeres Fach zuerst');
});

test('Rollentausch: eine verliehene Rolle wird nicht vorgeschlagen (f13n-11)', () => {
  const k = coreBuild({ an: ['spool_swap', 'lent'], roles: [{ id: 7, material: 'PLA', color_hex: '#00ff00', rest: 300 },
    { id: 8, material: 'PLA', color_hex: '#00ff00', rest: 800 }] });
  k.db.exec("ALTER TABLE spools ADD COLUMN lent_to TEXT; UPDATE spools SET lent_to = 'Kim' WHERE id = 7");
  assert.equal(swapFor(k).swap[0].take.id, 8);
});

test('Empfohlener Drucker: das Düsenmaß steht mit Komma (f13n-14)', () => {
  assert.equal(whyBestPrinter({ fits: false, busy: false, missing: [], nozzle: { ok: false, need: 0.6 } }), 'Düse passt nicht (Datei 0,6 mm)');
  assert.equal(whyBestPrinter({ fits: true, busy: false, missing: [] }), 'Filament und Düse passen, Drucker ist frei');
});

test('Zeitfenster: „22:00-07:00“ über Mitternacht, mehrere Fenster sortiert, Unsinn übergangen', () => {
  const { windowsOf } = coreBuild();
  const w = windowsOf('22:00-07:00', NOON, 2);
  assert.equal(w.length, 4, 'gestern bis übermorgen');
  assert.ok(w.every(([a, b]) => b - a === 9 * STD));
  assert.equal(new Date(w[1][0]).toISOString(), '2026-07-10T20:00:00.000Z', '22:00 Ortszeit (Sommerzeit)');
  const two = windowsOf('13:00-14:00; 08:00-09:00, quatsch', NOON, 0);
  assert.equal(two.length, 4);
  assert.ok(two.every((x, i) => i === 0 || two[i - 1][0] <= x[0]), 'nach Beginn sortiert');
});

test('Ruhezeit: ein Druck, der hineinreichen würde, startet erst danach (quiet_shift)', (t) => {
  const evening = Date.parse('2026-07-10T19:30:00Z'); // 21:30 local time
  t.mock.timers.enable({ apis: ['Date'], now: evening });
  const k = coreBuild({ an: ['quiet_hours'], settings: { quiet_hours: { all: '22:00-07:00', 2: '' } }, items: [entry(1, ROT, 2), entry(2, BLUE, 0.25)] });
  const [long, shorter] = k.queueFit();
  assert.equal(long.plan[0].start, '2026-07-11T05:00:00.000Z', '2 h ab 21:30 berühren die Ruhezeit → 07:00');
  assert.equal(long.plan[0].quiet_shift, true);
  assert.equal(shorter.plan[0].start, new Date(evening).toISOString(), 'Drucker 2 ohne Ruhezeit (eigene, leere Angabe)');
  assert.equal(k.quietFor(1), '22:00-07:00');
});

test('PV-Fenster: unter 50 % in den Sonnenstunden → besserer Start vorgeschlagen', (t) => {
  const morning = Date.parse('2026-07-10T06:00:00Z'); // 08:00 local time
  t.mock.timers.enable({ apis: ['Date'], now: morning });
  const k = coreBuild({ an: ['solar_printing'], settings: { pv_window: '10:00-16:00' }, items: [entry(1, ROT, 3), entry(2, BLUE, 1)] });
  const [three, one] = k.queueFit();
  assert.equal(three.plan[0].pv_pct, 33, '08–11 Uhr: 1 von 3 Stunden in der Sonne');
  assert.equal(three.plan[0].pv_start, '2026-07-10T08:00:00.000Z', 'Vorschlag 10:00 Ortszeit');
  assert.equal(one.plan[0].pv_pct, undefined, 'kurze Drucke (< 2 h) werden nicht bewertet');
});

test('PV-Fenster: Hinweis nur auf einen Start mit mehr Sonne, nie auf den geplanten selbst', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON });
  /** Suggested start of a print of h hours. @param {number} h */
  const hintOf = (h) => coreBuild({ an: ['solar_printing'], settings: { pv_window: '10:00-16:00' }, items: [entry(1, ROT, h)] })
    .queueFit()[0].plan[0].pv_start;
  assert.equal(hintOf(9), '2026-07-11T08:00:00.000Z', '12:00 bringt 4 h Sonne, morgen 10:00 sind es 6 h');
  assert.equal(hintOf(24), undefined, '24 h haben immer 6 h Sonne: kein Start bringt mehr');
});

// ---------- queue cleanup and job delete ----------
// Two deletes that run on their own: the 3 day cleanup of the queue folder (only old files that no open entry needs) and the
// delete of an AI job that is running right now (the process is killed, its late answer is not recorded).

const DAY = 86_400_000;

/**
 * Put a queue folder with four files there; only fresh.gcode is younger than three days.
 * @param {string} dir queue folder
 */
function fillQueue(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const old = new Date(Date.now() - 4 * DAY);
  for (const name of ['open.gcode', 'finished.gcode', 'orphan.gcode', 'fresh.gcode']) {
    fs.writeFileSync(path.join(dir, name), 'G28');
    if (name !== 'fresh.gcode') fs.utimesSync(path.join(dir, name), old, old);
  }
}

test('cleanup removes only old files that no open entry uses', () => {
  const data = tempDir('lh-queue-clean-');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE planned_prints (id INTEGER PRIMARY KEY, file TEXT, done INTEGER NOT NULL DEFAULT 0)');
  db.exec("INSERT INTO planned_prints (file, done) VALUES ('open.gcode', 0), ('finished.gcode', 1)");
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    createQueueFiles(/** @type {any} */ ({ DATA_DIR: data, db, SHARE_DIR: data, storage: {}, late: {}, getSettings: () => ({ dl_secret: 'x'.repeat(64) }) }));
    const dir = path.join(data, 'queue');
    fillQueue(dir);
    mock.timers.tick(DAY);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['fresh.gcode', 'open.gcode']);
    fs.rmSync(dir, { recursive: true });
    assert.doesNotThrow(() => mock.timers.tick(DAY), 'a missing folder is nothing to clean up');
  } finally { mock.timers.reset(); db.close(); }
});

/** AI queue on an empty job table whose model run stays open until the test answers. */
function openQueue() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE ai_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, status TEXT NOT NULL, name TEXT, mail TEXT NOT NULL, source TEXT, result TEXT,
    error TEXT, stats TEXT, purchase_id INTEGER, force_llm INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT,
    no_header INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, retry_at TEXT)`);
  db.exec("INSERT INTO ai_jobs (status, mail, created_at, retry_at) VALUES ('done', 'neighbour', '2026-12-01', NULL)");
  const o = { db, killed: [], answer: (/** @type {any} */ value) => value, running: Promise.resolve(null), q: /** @type {any} */ (null) };
  /** Settles once the stand-in process has started. */
  let started = () => {};
  o.running = new Promise((resolve) => { started = () => resolve(null); });
  /** Stand-in for Python. */
  const runBridge = async (input, ms, onStart) => {
    if (input.mode === 'parse') return { ok: true, source: null, orders: [], stats: {} };
    onStart(/** @type {any} */ ({ kill: (signal) => o.killed.push(signal) }));
    started();
    return new Promise((resolve) => { o.answer = resolve; });
  };
  /** Settings of the queue under test. */
  const settings = () => ({ ai_provider: 'ollama', ai_url: 'http://127.0.0.1:9', ai_model: 'testmodell', ai_threads: 0, ai_timeout: 60 });
  /** An error with an HTTP status, as the app throws it. */
  class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
  o.q = createAiQueue({ db, HttpError, settings, mapOrder: (order) => order, runBridge });
  return o;
}

test('deleting a running AI job kills its process and records nothing', async () => {
  const o = openQueue();
  const { db, q, killed } = o;
  const job = await q.createJob({ text: 'Betreff: Bestellung 4711\nVielen Dank für deine Bestellung bei einem unbekannten Shop.' });
  q.work();
  await o.running;
  assert.throws(() => q.deleteJob(999999), (e) => e.status === 404);
  assert.equal(killed.length, 0, 'an unknown id kills nothing');
  assert.deepEqual(q.deleteJob(job.id), { ok: true });
  assert.deepEqual(killed, ['SIGKILL']);
  o.answer({ ok: true, orders: [{ total: 1 }], stats: {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(db.prepare('SELECT mail, status FROM ai_jobs').all().map((r) => `${r.mail}:${r.status}`), ['neighbour:done']);
  // the queue looks for the next job afterwards, so the database stays open
});

// ---------- spool enough ----------
// Unit tests: "Does the spool last?" (lib/printing/print-start-check.js). Compares the filament a print file needs with the remaining weight
// of the assigned spool: buffer of 3 % + 5 g, one check per filament (per AMS slot), unknown remaining weight gives no warning,
// a spare spool from stock is suggested. A hint only: nothing is blocked.

/** Spools in memory; `rest` is the remaining weight the app knows (null = unknown). */
const SPOOLS = [
  { id: 1, manufacturer: 'Polymaker', material: 'PLA', color: 'Blau', color_hex: '#2244AA', status: 'opened', rest: 107 },
  { id: 2, manufacturer: 'Polymaker', material: 'PLA', color: 'Blau', color_hex: '#2244AA', status: 'new', rest: 900 },
  { id: 3, manufacturer: 'eSun', material: 'PETG', color: 'Schwarz', color_hex: '#000000', status: 'opened', rest: 110 },
  { id: 4, manufacturer: 'eSun', material: 'PLA', color: 'Weiß', color_hex: '#FFFFFF', status: 'opened', rest: null },
];

/** Does nothing (notifications are not under test). */
function noop() { /* intentionally empty */ }

/** Check built from in-memory data; `best` of a filament is the assigned spool id. */
function build() {
  const db = { prepare: () => ({ all: (excludeId) => SPOOLS.filter((s) => s.id !== excludeId && s.status !== 'empty') }) };
  const deps = { db, getRow: (_t, id) => SPOOLS.find((s) => s.id === id) || null, notify: noop, effRemaining: (s) => s.rest,
    suggestFor: ({ filaments }) => ({ filaments }), spoolLabel: (s) => `${s.manufacturer} ${s.color}`, bambuLive: () => null };
  const shared = { formatGrams: (g) => `${Math.round(g)} g`, featOn: () => true, planFor: () => null };
  return createStartCheck(deps, shared);
}

test('Rest below need + 3 % + 5 g warns, rest above does not', () => {
  const check = build();
  assert.equal(check.shortages([{ used_g: 100, best: 1 }], 1).length, 1, '107 g for 100 g: buffer is 108 g');
  assert.equal(check.shortages([{ used_g: 100, best: 3 }], 1).length, 0, '110 g for 100 g is enough');
});

test('each filament (AMS slot) is checked on its own', () => {
  const out = build().shortages([{ used_g: 100, best: 1 }, { used_g: 100, best: 3 }], 1);
  assert.deepEqual(out.map((x) => x.spool_id), [1]);
  assert.equal(out[0].need_g, 100);
  assert.equal(out[0].rem_g, 107);
});

test('unknown remaining weight, no assigned spool and tiny amounts give no warning', () => {
  const check = build();
  assert.equal(check.shortages([{ used_g: 500, best: 4 }], 1).length, 0, 'unknown rest');
  assert.equal(check.shortages([{ used_g: 500, best: null }], 1).length, 0, 'no spool assigned');
  assert.equal(check.shortages([{ used_g: 0.5, best: 1 }], 1).length, 0, 'under 1 g does not count');
});

test('a spare spool with the same colour and enough rest is suggested', () => {
  const [short] = build().shortages([{ used_g: 100, best: 1 }], 1);
  assert.ok(short.spare, 'spare found');
  assert.equal(short.spare.spool_id, 2);
  assert.equal(short.spare.same, true);
});

test('a new spool of 50, 250 or 1000 g lasts for what fits into it with the buffer', () => {
  const core = { db: {}, send: noop };
  createHelpers(/** @type {any} */ (core));
  for (const [weight, fits, tooMuch] of [[50, 43, 44], [250, 237, 238], [1000, 966, 967]]) {
    const spool = { id: 9, manufacturer: 'Unger', material: 'PLA', color: 'Rot', color_hex: '#FF0000', status: 'new', remaining_g: null, weight_g: weight };
    const db = { prepare: () => ({ all: () => [] }) };
    const deps = { db, getRow: () => spool, notify: noop, effRemaining: core.effRemaining, suggestFor: ({ filaments }) => ({ filaments }),
      spoolLabel: () => 'Unger Rot', bambuLive: () => null };
    const check = createStartCheck(deps, { formatGrams: (g) => `${g} g`, featOn: () => true, planFor: () => null });
    assert.equal(check.shortages([{ used_g: fits, best: 9 }], 1).length, 0, `${weight} g: ${fits} g fit`);
    const [short] = check.shortages([{ used_g: tooMuch, best: 9 }], 1);
    assert.equal(short?.rem_g, weight, `${weight} g: ${tooMuch} g do not fit, the spool counts with ${weight} g`);
  }
});

test('no spare when the stock has none that fits', () => {
  const [short] = build().shortages([{ used_g: 120, best: 3 }], 1);
  assert.equal(short.spare, null);
});

// ---------- print hints ----------
// Hints in a queue entry (lib/printing/print-hints.js): input check, reading stored data, which hints are due.

const { cleanHints, parseHints, dueHints, HINT_LATE_PCT } = await import(`${APP_URL}/lib/printing/print-hints.js`);

test('dueHints: reached and not too late', () => {
  const hints = [{ pct: 30, text: 'a' }, { pct: 60, text: 'b' }];
  assert.deepEqual(dueHints(hints, 29), []);
  assert.deepEqual(dueHints(hints, 30).map((h) => h.pct), [30]);
  assert.deepEqual(dueHints(hints, 30 + HINT_LATE_PCT).map((h) => h.pct), [30]);
  assert.deepEqual(dueHints(hints, 31 + HINT_LATE_PCT), [], 'one point too late: skipped');
  assert.deepEqual(dueHints(hints, 95), [], 'a print first seen at 95 %: both are too late');
  assert.deepEqual(dueHints(hints, null), []);
  assert.deepEqual(dueHints(hints, Number.NaN), []);
});

test('cleanHints: strict, sorted, empty removes', () => {
  assert.deepEqual(cleanHints([{ pct: '60', text: ' b ' }, { pct: 5, text: 'a' }]), [{ pct: 5, text: 'a' }, { pct: 60, text: 'b' }]);
  assert.deepEqual(cleanHints(null), []);
  assert.deepEqual(cleanHints([]), []);
  for (const bad of [[{ pct: 1.5, text: 'x' }], [{ pct: 0, text: 'x' }], [{ pct: 50 }], [null], 'x', [{ pct: 5, text: 'a' }, { pct: 5, text: 'b' }]]) {
    assert.throws(() => cleanHints(bad), (e) => e.status === 400, JSON.stringify(bad));
  }
});

test('parseHints: damaged data gives no hints', () => {
  assert.deepEqual(parseHints('[{"pct":30,"text":"a"},{"pct":"x","text":"b"},{"pct":4,"text":""}]'), [{ pct: 30, text: 'a' }]);
  for (const bad of [null, undefined, '', '{', '{"pct":1}', 5]) assert.deepEqual(parseHints(bad), []);
});

// ---------- print folder private ----------
// Audit run 11, pass 3, bk3-F: With druckordner_privat the app does not set the print folder back to 777 at start.

const SERVER = fs.readFileSync(new URL('../../layerholm/server.js', import.meta.url), 'utf8');

test('bk3-F: der Modus des Druckordners folgt PRINTFILES_PRIVATE (Gegenprobe: ohne den Schalter bleibt er offen)', () => {
  assert.equal(inboxFolderMode({ PRINTFILES_PRIVATE: '1' }), 0o770);
  assert.equal(inboxFolderMode({}), 0o777);
});

// source guard: the rights of a folder cannot be observed on Windows; the server must take the mode from the switch, never a fixed 0777
test('bk3-F: server.js nimmt für „Drucke“ diesen Modus statt einer festen 777', () => {
  assert.doesNotMatch(SERVER, /SHARE_MODE\s*=\s*0o777/);
  assert.match(SERVER, /SHARE_MODE\s*=\s*inboxFolderMode\(process\.env\)/);
});

// ---------- printfiles private ----------
// PRINTFILES_PRIVATE=1: the app itself must not open an inbox folder again (queue and library), otherwise the lock of the entrypoint is gone after seconds.

test('the mode of the inbox folders follows the switch', () => {
  assert.equal(inboxFolderMode({}), 0o777);
  assert.equal(inboxFolderMode({ PRINTFILES_PRIVATE: '1' }), 0o770);
});

// source guard: forbidden pattern over all server files. Any new mkdir or chmod with 0777 would undo PRINTFILES_PRIVATE
test('no file of the app sets a print folder to 777 on its own', () => {
  const root = new URL('../../layerholm/', import.meta.url);
  const own = ['server.js', ...fs.readdirSync(new URL('lib/', root), { recursive: true }).map((f) => `lib/${String(f).replaceAll('\\', '/')}`)].filter((f) => f.endsWith('.js'));
  const open = own.filter((f) => /0o777/.test(fs.readFileSync(new URL(f, root), 'utf8').split('\n').filter((l) => /mkdirSync|chmodSync|_DIR_MODE/.test(l)).join('\n')));
  assert.deepEqual(open, []);
});

// source guard: texts in two operator documents
test('the texts for the operator no longer say that without the gateway only the queue is locked', () => {
  for (const file of ['homeassistant/layerholm/DOCS.md', 'layerholm/OPERATION.md']) {
    const text = fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /sperrt die (Option|Einstellung) nur/, file);
    assert.match(text, /auch wenn der Gast-Zugang aus ist/, file);
  }
});

/** Start of the planned copy of one print of this length, with quiet times. @param {any} t test context @param {number} now @param {string} quiet @param {number} hours */
function quietPlan(t, now, quiet, hours) {
  t.mock.timers.enable({ apis: ['Date'], now });
  const k = coreBuild({ an: ['quiet_hours'], settings: { quiet_hours: { all: quiet } }, items: [entry(1, ROT, hours)] });
  return k.queueFit()[0].plan[0];
}
/** Wall time in Berlin (UTC+2) `days` after 10 July 2026, whatever zone the computer has. @param {number} days @param {number} hour @returns {string} ISO */
const july = (days, hour) => new Date(Date.UTC(2026, 6, 10 + days, hour - 2)).toISOString();

test('Ruhezeit: passt ein Druck in keine Lücke, startet er nach der nächsten Ruhezeit und läuft hinein (nicht Tage später)', (t) => {
  const p = quietPlan(t, NOON, '22:00-07:00', 16);
  assert.deepEqual([p.start, p.quiet_shift, p.quiet_run], [july(1, 7), true, true]);
});

test('Ruhezeit: eine genau passende Lücke wird genommen', (t) => {
  const p = quietPlan(t, NOON, '22:00-07:00', 15);
  assert.deepEqual([p.start, p.quiet_run], [july(1, 7), false]);
});

test('Ruhezeit: zwei je Tag, in keine Lücke passend: nach der laufenden bzw. nächsten', (t) => {
  const p = quietPlan(t, NOON, '13:00-14:00, 22:00-07:00', 10);
  assert.deepEqual([p.start, p.quiet_run], [july(0, 14), true]);
});

test('Ruhezeit den ganzen Tag: kein Sprung um Tage, der Plan sagt es', (t) => {
  const p = quietPlan(t, NOON, '00:00-00:00', 2);
  assert.deepEqual([p.start, p.quiet_shift, p.quiet_run], [july(0, 12), false, true]);
});

test('Ruhezeit über die Zeitumstellung: endet nach Uhr, nicht nach 24 Stunden', () => {
  const wins = coreBuild().windowsOf('22:00-07:00', Date.parse('2026-10-24T10:00:00Z'), 3);
  for (const [a, b] of wins) assert.deepEqual([a, b].map((ms) => hourInTimeZone('Europe/Berlin', new Date(ms))), [22, 7]);
});

// ---------- printer without a report, paused, failing (p17b) ----------
/** Core where printer 1 is off and has not reported since the start; its holder unit holds what the app knows. @returns {Record<string, any>} */
function offCore() {
  const offline = createMoonraker({ getConfig: () => ({ ip: '127.0.0.1:1', enabled: false }) }).live(); // the real state before the first report
  const core = coreBuild({ live: { 1: offline }, an: ['spool_swap'] });
  core.db.exec(`CREATE TABLE ams_units (id INTEGER PRIMARY KEY, printer_id INTEGER);
    INSERT INTO ams_units (id, printer_id) VALUES (7, 1);
    INSERT INTO spools (id, material, color_hex, status, ams_unit_id) VALUES (20, 'PLA', '${ROT}', 'opened', 7), (21, 'PLA', '${BLUE}', 'new', NULL)`);
  return core;
}
/** Fit of printer 1 for one entry. @type {(core: any, color: string) => any} */
const fitOff = (core, color) => core.printerFitFor(entry(1, color, 1), { id: 1, name: 'Eins' },
  { items: [], lives: core.lives, runningId: new Map(), defectSet: new Set() });

test('Drucker ohne Bericht: es gilt die Belegung aus der App, nichts heißt „fehlt“ und kein Wechselvorschlag', () => {
  const core = offCore();
  core.lives = new Map([[1, core.late.bambuLive(1)]]);
  const known = fitOff(core, ROT), other = fitOff(core, BLUE);
  assert.deepEqual([known.fits, known.missing, known.unknown], [true, [], false]);
  assert.deepEqual([other.fits, other.missing, other.swap, other.unknown], [false, [], [], true]);
});

test('Drucker pausiert oder meldet einen Fehler: nie „kann los“, ein Fehlerdrucker bekommt keinen Plan', () => {
  /** Live state of a connected printer with red PLA. @type {(more: Record<string, any>) => any} */
  const state = (more) => ({ status: 'connected', ams: [{ name: 'AMS 1', trays: [{ slot: 1, type: 'PLA', color: ROT, empty: false }] }], ...more });
  const core = coreBuild({ live: { 1: state({ print: { state: 'PAUSE' } }), 2: state({ error: 'Klipper: heater' }) }, items: [entry(1, ROT, 1)] });
  const [row] = core.queueFit();
  const [one, two] = row.printers;
  assert.deepEqual([one.paused, one.fault, one.fits], [true, false, true]);
  assert.deepEqual([two.fault, two.fits], [true, false]);
  assert.deepEqual(row.plan.map((e) => e.printer_id), [1]);
});

test('pausierter Drucker: geplant wird auf den anderen, auf den pausierten nur ohne Alternative', () => {
  /** Connected printer with red PLA. @type {(print: Record<string, any>) => any} */
  const state = (print) => ({ status: 'connected', print, ams: [{ name: 'AMS 1', trays: [{ slot: 1, type: 'PLA', color: ROT, empty: false }] }] });
  const both = coreBuild({ live: { 1: state({ state: 'PAUSE' }), 2: state({ state: 'IDLE' }) }, items: [entry(1, ROT, 1)] });
  assert.deepEqual(both.queueFit()[0].plan.map((e) => e.printer_id), [2]);
});

test('Zwei Drucker drucken denselben Eintrag: jeder zählt, geplant wird nur der Rest (auch in der Zeitleiste)', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON });
  /** A printer that prints the entry E1. */
  const printing = { status: 'connected', ams: [{ name: 'AMS 1', trays: [{ slot: 1, type: 'PLA', color: ROT, empty: false }] }],
    print: { state: 'RUNNING', file: 'E1', remaining_min: 40, percent: 50 } };
  for (const [qty, planned] of [[2, 0], [3, 1]]) {
    const k = coreBuild({ live: { 1: printing, 2: printing }, items: [entry(1, ROT, 1, qty)] });
    const [a] = k.queueFit();
    assert.deepEqual(a.printers.map((p) => p.running), [true, true], `${qty}: both count as running`);
    assert.equal(a.plan.length, planned, `${qty}: only the rest is planned`);
  }
});

test('a long queue with quiet hours copies the settings not once: every copy carries all settings, the logo included', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON });
  const k = coreBuild({ items: Array.from({ length: 30 }, (_, i) => entry(i + 1, ROT, 1)), an: ['quiet_hours'] });
  let copies = 0;
  const quiet = { quiet_hours: { all: '22:00-07:00' } };
  /** A copy of all settings, counted. */
  const getSettings = () => {
    copies++;
    return quiet;
  };
  /** The settings without a copy. */
  const settingsView = () => quiet;
  const core = { ...k, settingsView, getSettings };
  createSchedule(core);
  assert.ok(core.queueFit().every((q) => q.plan.length === 1), 'every entry is planned');
  assert.equal(copies, 0);
});
