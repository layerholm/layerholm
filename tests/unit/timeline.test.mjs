// Feature "printer_timeline": the lines per printer (lib/printing/timeline.js on a memory database with stand-ins for the queue and the printers),
// read by the browser file (public/timeline.js run in a VM), and the two rules of the plan it shows (lib/core/schedule.js).
process.env.TZ = 'Europe/Berlin';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { createTimeline } from '../../layerholm/lib/printing/timeline.js';
import { createSchedule } from '../../layerholm/lib/core/schedule.js';
import { zonedNow } from '../../layerholm/lib/util/local-time.js';
import { addDays } from '../../layerholm/lib/util/time-units.js';
import { iconHtml } from './browser-source.mjs';

const HOUR = 3600000;
/** ISO time some hours from now @returns {string} */
const inHours = (h) => new Date(Date.now() + h * HOUR).toISOString();
/** A planned copy @returns {Record<string, any>} */
const copy = (pid, from, to, extra = {}) => ({ printer_id: pid, start: inHours(from), end: inHours(to), change: false, quiet_shift: false, quiet_run: false, ...extra });
/** A queue row with its plan @returns {Record<string, any>} */
const row = (id, plan, extra = {}) => ({ id, name: `E${id}`, qty: 1, duration_s: 3600, plan, printers: [], ...extra });
const IDLE = { status: 'connected', silent: false, print: { state: 'FINISH', remaining_min: null } };
const PRINTING = { status: 'connected', silent: false, print: { state: 'RUNNING', file: 'x.gcode', percent: 40, remaining_min: 120 } };

/**
 * The part with a memory database.
 * @param {Record<string, any>[]} rows queue
 * @param {{ lives?: Record<number, any>, off?: string[], defects?: number[], tasks?: any[] }} [at]
 * @returns {Record<string, any>} core
 */
function world(rows, { lives = { 1: IDLE }, off = [], defects = [], tasks = [] } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, active INTEGER, lock_reason TEXT, locked_by TEXT, locked_at TEXT);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, due_date TEXT); CREATE TABLE wishes (id INTEGER PRIMARY KEY, wanted_by TEXT)`);
  for (const id of Object.keys(lives)) db.prepare('INSERT INTO printers (id, name, active) VALUES (?, ?, 1)').run(Number(id), `P${id}`);
  const core = { db, getSettings: () => ({ ui: { features: { delivery_date: true, wish_dates: true } } }), maintenance: { list: () => tasks } };
  core.late = { featOn: (k) => !off.includes(k), queueFit: () => rows, runtimes: () => new Map(Object.keys(lives).map((k) => [Number(k), {}])),
    bambuLive: (pid) => lives[pid], isBusy: (l) => ['RUNNING', 'PAUSE'].includes(l?.print?.state), repair: () => ({ defectPrinters: () => new Set(defects) }) };
  createTimeline(core);
  return core;
}

/** The browser file @returns {Record<string, any>} VM context */
function page() {
  const box = vm.createContext({ iconHtml, esc: (s) => String(s), feat: () => true, pagesFmtDur: (s) => `${Math.round(s / 60)} min`, Date,
    foldBarHtml: (id, title, html) => title + html, plural: (n, one, many) => (n === 1 ? one : many) });
  const word = /^const printerLinkWord = .*$/m.exec(fs.readFileSync(new URL('../../layerholm/public/printer-help.js', import.meta.url), 'utf8'))[0];
  vm.runInContext(word, box);
  vm.runInContext(fs.readFileSync(new URL('../../layerholm/public/timeline.js', import.meta.url), 'utf8'), box);
  return box;
}
/** What the browser draws for this world, as text of the page. @returns {string} */
const drawn = (core, me) => page().timelineHtml(JSON.parse(JSON.stringify(core.timelineView(me))));

test('running print, planned copies in the order of their start and the time the printer is free', () => {
  const running = row(7, [], { printers: [{ id: 1, running: true }] });
  const core = world([row(2, [copy(1, 6, 7)]), row(1, [copy(1, 2, 5, { change: true })]), running], { lives: { 1: PRINTING } });
  const [lane] = core.timelineView().printers;
  assert.deepEqual(lane.items.map((i) => i.entry_id), [1, 2]);
  assert.equal(lane.running.entry_id, 7);
  assert.ok(Math.abs(Date.parse(lane.running.end) - Date.parse(inHours(2))) < 5000);
  assert.equal(lane.free_at, lane.items[1].end);
  const html = drawn(core);
  assert.match(html, /laut Plan frei ab/);
  assert.match(html, /data-tl-open="7" data-tl-key="1-run"><b>▶\sE7<\/b>/);
  assert.match(html, /1\.\sE1[\s\S]*vorgeschlagen · Filament wechseln[\s\S]*2\.\sE2/);
  assert.equal((html.match(/class="tl-seg /g) || []).length, 3);
});

test('an idle printer without a plan is free now; a paused print and a print without remaining time say so', () => {
  assert.match(drawn(world([])), /jetzt frei[\s\S]*Nichts geplant/);
  const paused = { ...PRINTING, print: { ...PRINTING.print, state: 'PAUSE' } };
  assert.match(drawn(world([], { lives: { 1: paused } })), /frühestens, Druck pausiert[\s\S]*Der Druck ist pausiert[\s\S]*pausiert, 40 %/);
  const unknown = world([], { lives: { 1: { ...PRINTING, print: { ...PRINTING.print, remaining_min: null } } } });
  assert.equal(unknown.timelineView().printers[0].free_at, null);
  const html = drawn(unknown);
  assert.match(html, /frei: Ende unbekannt[\s\S]*keine Restzeit[\s\S]*Ende unbekannt/);
  assert.doesNotMatch(html, /class="tl-seg run/);
});

test('a printer that cannot be reached shows its last state with its age and gets no free time', () => {
  const seen = new Date(Date.now() - 12 * 60000).toISOString();
  const gone = { status: 'error', last_msg_at: seen, print: { state: 'RUNNING', file: 'x.gcode', percent: 40, remaining_min: 90 } };
  const core = world([], { lives: { 1: gone } });
  assert.equal(core.timelineView().printers[0].free_at, null);
  assert.equal(core.timelineView().printers[0].running, null);
  assert.match(drawn(core), /nicht verbunden\. Letzter Stand vor 12 min: Er druckte „x\.gcode“, 40 %, damals noch 90 min\./);
  assert.match(drawn(world([], { lives: { 1: { ...IDLE, silent: true, last_msg_at: seen } } })), /sendet keine Daten[\s\S]*Er druckte nicht/);
  assert.match(drawn(world([], { lives: { 1: { status: 'off', last_msg_at: null } } })), /noch keinen Stand/);
});

test('lock, defect, error and due maintenance are named', () => {
  const core = world([]);
  core.db.exec("UPDATE printers SET lock_reason = 'Umbau'");
  assert.match(drawn(core), /nimmt nichts an[\s\S]*Gesperrt: Umbau/);
  assert.match(drawn(world([], { defects: [1] })), /Als defekt gemeldet/);
  assert.match(drawn(world([], { lives: { 1: { ...IDLE, error: 'x' } } })), /meldet einen Fehler/);
  const tasks = [{ printer: { id: 1 }, tasks: [{ due: true }, { due: false }] }];
  assert.match(drawn(world([], { tasks })), /Wartung fällig: 1\./);
  assert.doesNotMatch(drawn(world([], { tasks, off: ['maintenance'] })), /Wartung fällig/);
});

test('entries the plan leaves out are listed with the reason and get no bar', () => {
  const rows = [row(1, [], { duration_s: null }), row(2, [], { qty: 3 }), row(3, [copy(1, 0, 1)], { qty: 25 }), row(4, [], { printers: [{ id: 1, running: true }] })];
  const list = world(rows).timelineView().unplanned;
  assert.deepEqual(list.map((u) => [u.entry_id, u.count, u.reason]),
    [[1, 1, 'Ohne Druckzeit'], [2, 3, 'Kein Drucker dafür verfügbar'], [3, 24, 'Die App plant nur die ersten Stücke ein']]);
  assert.match(drawn(world(rows)), /Nicht eingeplant[\s\S]*E2[\s\S]*3 Stück · Kein Drucker dafür verfügbar/);
});

test('dates: fits, does not fit any more, cannot be judged; "view only" gets no date of a guest', () => {
  const today = zonedNow().ymd;
  const rows = [row(1, [copy(1, 0, 1)], { project_id: 1 }), row(2, [copy(1, 1, 100)], { project_id: 2 }), row(3, [], { duration_s: null, project_id: 3 }),
    row(4, [copy(1, 0, 1)], { wish: { id: 9 } }), row(5, [], { duration_s: null, project_id: 4 })];
  const core = world(rows);
  for (const [id, days] of [[1, 3], [2, 1], [3, 3], [4, -1]]) core.db.prepare('INSERT INTO projects VALUES (?, ?)').run(id, addDays(today, days));
  core.db.prepare('INSERT INTO wishes VALUES (9, ?)').run(addDays(today, 3));
  const view = core.timelineView();
  const states = Object.fromEntries([...view.printers[0].items, ...view.unplanned].map((x) => [x.entry_id, x.due.state]));
  assert.deepEqual(states, { 1: 'ok', 2: 'late', 3: 'open', 4: 'ok', 5: 'late' });
  const html = drawn(core);
  assert.match(html, /Der Termin passt nicht mehr/);
  assert.match(html, /noch nicht alles eingeplant/);
  assert.match(html, /tl-seg plan late/);
  assert.match(html, /Wunschtermin/);
  assert.doesNotMatch(drawn(core, { role: 'view' }), /Wunschtermin/);
});

test('switched off (itself, queue or schedule): nothing is read and nothing drawn', () => {
  for (const key of ['printer_timeline', 'queue', 'queue_schedule']) {
    const core = world([row(1, [])], { off: [key] });
    assert.deepEqual(core.timelineView(), { enabled: false });
    assert.equal(drawn(core), '');
  }
});

test('the axis keeps the clock of the device across midnight and both clock changes', () => {
  const box = page();
  /** Labels of the axis between two local times. @returns {string[]} */
  const labels = (from, to) => [...box.timelineAxisHtml({ from: Date.parse(from), to: Date.parse(to) }).matchAll(/%">([^<]*)</g)].map((m) => m[1]);
  assert.deepEqual(labels('2027-03-27T21:00:00+01:00', '2027-03-28T07:00:00+02:00'), ['21:00', 'So., 28.03.', '03:00', '06:00']);
  assert.deepEqual(labels('2027-10-30T21:00:00+02:00', '2027-10-31T07:00:00+01:00'), ['21:00', 'So., 31.10.', '03:00', '06:00']);
  const scale = box.timelineScale([{ running: null, items: [{ end: inHours(100) }] }], Date.now());
  assert.ok(scale.to - scale.from >= 100 * HOUR, 'several days fit on the axis');
});

test('plan: a silent and a defective printer get no planned copy', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, model TEXT, active INTEGER); INSERT INTO printers VALUES (1, 'A', '', 1), (2, 'B', '', 1)");
  /** Fit of a queue row for a printer. @returns {Record<string, any>} */
  const fit = (id, extra) => ({ id, name: `P${id}`, fits: true, locked: null, fault: false, defect: false, running: false, ...extra });
  /** The printers the plan uses. @returns {number[]} */
  const planned = (first, silent) => {
    const core = { db, getSettings: () => ({}) };
    core.late = { featOn: () => false, ACTIVE: () => new Set(), runtimes: () => new Map([[1, {}], [2, {}]]),
      assist: () => ({ plannedList: () => ({ items: [{}] }) }), bambuLive: (pid) => ({ status: 'connected', silent: silent && pid === 1 }),
      queueRows: () => [{ qty: 2, duration_s: 60, printers: [fit(1, first), fit(2, {})] }] };
    createSchedule(core);
    return core.queueFit()[0].plan.map((p) => p.printer_id);
  };
  assert.deepEqual(planned({}, false), [1, 2]);
  assert.deepEqual(planned({}, true), [2, 2]);
  assert.deepEqual(planned({ defect: true, fits: false }, false), [2, 2]);
});

test('one entry of two copies running on two printers: both lanes show it and no copy is left to plan', () => {
  const both = row(1, [], { qty: 2, printers: [{ id: 1, running: true }, { id: 2, running: true }] });
  const view = world([both], { lives: { 1: PRINTING, 2: PRINTING } }).timelineView();
  assert.deepEqual(view.printers.map((l) => l.running?.entry_id), [1, 1]);
  assert.deepEqual(view.unplanned, []);
});

test('a blocked printer has no time it is free; a date counts until the end of its day', () => {
  const dated = row(1, [copy(1, 2, 3)], { project_id: 1 });
  const core = world([dated], { defects: [1] }), day = addDays(zonedNow().ymd, 3);
  core.db.prepare('INSERT INTO projects (id, due_date) VALUES (1, ?)').run(day);
  const [lane] = core.timelineView().printers;
  assert.ok(lane.block);
  assert.equal(lane.free_at, null);
  assert.equal(zonedNow(new Date(lane.items[0].due.at)).ymd, addDays(day, 1), 'midnight after the day');
});
