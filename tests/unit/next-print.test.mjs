// Feature "next_print": the order of the proposals (lib/printing/next-print.js on a memory database with stand-ins for the queue
// and the printer) and the buttons of the card (public/next-print.js run in a VM; every button's effect).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { createNextPrint } from '../../layerholm/lib/printing/next-print.js';
import { zonedNow } from '../../layerholm/lib/util/local-time.js';
import { iconHtml } from './browser-source.mjs';

/** Fit of a queue row for printer 1 as printerFitFor gives it @returns {Record<string, any>} */
const fit = (extra = {}) => ({ id: 1, name: 'A', fits: true, running: false, short: [], missing: [], unknown: false, locked: null, defect: false, fault: false,
  nozzle: { ok: true, need: null, have: [] }, ...extra });
/** A queue row @returns {Record<string, any>} */
const row = (id, extra = {}, p = {}) => ({ id, name: `E${id}`, qty: 1, file: `${id}.gcode`, priority: 0, duration_s: 600, filaments: [], printers: [fit(p)], ...extra });

/**
 * The part with a memory database: one printer whose last print finished.
 * @param {Record<string, any>[]} rows queue
 * @param {{ quiet?: [number, number][], features?: Record<string, boolean> }} [world]
 * @returns {Record<string, any>} core
 */
function world(rows, { quiet = [], features = {} } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, active INTEGER);
    CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, printer_id INTEGER, state TEXT, ended_at TEXT, print_id INTEGER, dismissed INTEGER);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, review INTEGER);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, due_date TEXT);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, wanted_by TEXT);
    INSERT INTO printers VALUES (1, 'A', 1);
    INSERT INTO printer_jobs VALUES (1, 1, 'FINISH', 'x', NULL, 0);`);
  const core = { db, getSettings: () => ({ ui: { features: { delivery_date: true, wish_dates: true, ...features } } }) };
  core.late = { featOn: () => true, queueFit: () => rows, runtimes: () => new Map([[1, {}]]), isBusy: () => false,
    bambuLive: () => ({ status: 'connected', silent: false, print: { state: 'FINISH' } }), quietFor: () => (quiet.length ? 'q' : ''), windowsOf: () => quiet };
  createNextPrint(core);
  return core;
}
/** The proposal for printer 1 @returns {Record<string, any>} */
const proposal = (rows, opt) => world(rows, opt).nextPrintList().printers[0].suggestion;

test('priority before queue position; a roll that does not last goes last', () => {
  assert.equal(proposal([row(1), row(2, { priority: 2 })]).id, 2);
  const s = proposal([row(1, { priority: 2 }, { short: [{}] }), row(2)]);
  assert.equal(s.id, 2);
  const only = proposal([row(1, {}, { short: [{}] })]);
  assert.deepEqual(only.warnings, ['Die Rolle reicht vielleicht nicht']);
});

test('a date within two days comes first and is named; a later date does not jump the queue', () => {
  /** Date n days from today. @param {number} n @returns {string} */
  const day = (n) => new Date(Date.parse(`${zonedNow().ymd}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  for (const [days, first] of [[1, 2], [2, 2], [3, 1]]) {
    const core = world([row(1), row(2, { project_id: 5 })]);
    core.db.prepare('INSERT INTO projects VALUES (5, ?)').run(day(days));
    assert.equal(core.nextPrintList().printers[0].suggestion.id, first, `due in ${days} days`);
  }
  const core = world([row(1), row(2, { wish: { id: 9 } })]);
  core.db.prepare('INSERT INTO wishes VALUES (9, ?)').run(day(0));
  const s = core.nextPrintList().printers[0].suggestion;
  assert.equal(s.id, 2);
  assert.match(s.why, /Wunschtermin \d\d\.\d\d\.\d{4}/);
});

test('without customer data the reason leaves out the guest\'s date; the order stays, who may see it keeps the date', () => {
  const core = world([row(1), row(2, { wish: { id: 9 } })]);
  core.db.prepare('INSERT INTO wishes VALUES (9, ?)').run(zonedNow().ymd);
  /** Proposal for a reader @returns {Record<string, any>} */
  const seen = (me) => core.nextPrintList(me).printers[0].suggestion;
  for (const me of [{ role: 'view' }, { role: 'workshop', areas: { customers: false } }]) {
    assert.equal(seen(me).id, 2);
    assert.doesNotMatch(seen(me).why, /Wunschtermin|\d{4}/);
  }
  for (const me of [{ role: 'admin' }, { role: 'workshop' }, { role: 'view', areas: { customers: true } }]) {
    assert.equal(seen(me).id, 2);
    assert.match(seen(me).why, /Wunschtermin \d\d\.\d\d\.\d{4}/);
  }
});

test('quiet time: a print that stays outside comes first, otherwise it is proposed with a warning', () => {
  const soon = Date.now() + 30 * 60000;
  const quiet = [[soon, soon + 3600000]];
  assert.equal(proposal([row(1, { duration_s: 7200 }), row(2)], { quiet }).id, 2);
  assert.deepEqual(proposal([row(1, { duration_s: 7200 })], { quiet }).warnings, ['Der Druck läuft in die Ruhezeit']);
  assert.match(proposal([row(1)], { quiet: [[Date.now() - 1000, soon]] }).warnings[0], /^Gerade Ruhezeit bis \d\d:\d\d$/);
});

test('nothing to propose: the reason of the first entry, or of the printer', () => {
  /** Reason shown for a queue. @param {Record<string, any>[]} rows @returns {string} */
  const none = (rows) => world(rows).nextPrintList().printers[0].none;
  assert.equal(none([row(1, {}, { fits: false, nozzle: { ok: false, need: 0.6, have: [0.4] } })]), '„E1“: Die Düse passt nicht (Datei 0,6 mm)');
  assert.equal(none([row(1, {}, { fits: false, unknown: true })]), '„E1“: Für diesen Drucker ist keine passende Rolle eingetragen');
  assert.equal(none([row(1, { file: null })]), '„E1“ hat keine Druckdatei');
  assert.equal(none([row(1, {}, { fits: false, defect: true })]), 'Der Drucker ist als defekt gemeldet');
  assert.equal(none([row(1, {}, { fits: false, fault: true })]), 'Der Drucker meldet einen Fehler');
  assert.equal(none([row(1, {}, { running: true })]), 'Alle Einträge laufen schon oder sind gerade gestartet');
});

test('a finished print that is still to be rated does not block, a failed one does until it is rated', () => {
  const core = world([row(1)]);
  core.db.exec("INSERT INTO prints VALUES (3, 1); UPDATE printer_jobs SET state = 'FINISH', print_id = 3");
  assert.ok(core.nextPrintList().printers[0].suggestion);
  core.db.exec("UPDATE printer_jobs SET state = 'FAILED'");
  assert.match(core.nextPrintList().printers[0].none, /Bewerte oder verwirf ihn erst/);
  core.db.exec('UPDATE prints SET review = 0');
  assert.ok(core.nextPrintList().printers[0].suggestion);
});

/** A button as far as the page needs it @returns {Record<string, any>} */
const button = (key) => ({ dataset: { [key]: '1' }, listeners: [], addEventListener(type, fn) { this.listeners.push(fn); } });

/**
 * The browser file with stand-ins that note what is called.
 * @param {{ viewer?: boolean, canSend?: boolean }} [who]
 * @returns {Record<string, any>} VM context, `calls` = what happened
 */
function page({ viewer = false, canSend = true } = {}) {
  const calls = [];
  const buttons = { npStart: button('npStart'), npOpen: button('npOpen'), npOther: button('npOther'), npToday: button('npToday') };
  const box = vm.createContext({ iconHtml, calls, buttons, viewerOnly: () => viewer, queueCanSend: () => canSend, esc: String, pagesFmtDur: () => '10 min',
    $$: (sel) => [buttons[sel.replace(/\[data-|\]/g, '').replace(/-(\w)/g, (m, c) => c.toUpperCase())]], lockedClick: (fn) => fn,
    /** An error of the page. @param {Error} e */
    fail: (e) => { throw e; },
    /** A request of the page. */
    api: async (...a) => { calls.push(a); return {}; },
    queueSendDialog: (...a) => calls.push(['dialog', ...a]), queueOpenInSlicer: (id) => calls.push(['slicer', id]) });
  vm.runInContext(fs.readFileSync(new URL('../../layerholm/public/next-print.js', import.meta.url), 'utf8'), box);
  return box;
}
const entry = { printer_id: 1, printer: 'A', suggestion: { id: 4, name: 'Clip', why: 'Filament geladen', warnings: ['Achtung'], others: true, job: 8,
  printer: { id: 1 }, file: '4.gcode', duration_s: 600 } };

test('card: start through the send dialog only, without a direct way the slicer; "view only" has no button', () => {
  const html = page().nextPrintHtml([entry], {});
  assert.match(html, /data-np-start="1">Starten …/);
  assert.match(html, /Anderen vorschlagen.*[\s\S]*Heute nicht mehr/);
  assert.match(html, /⚠ Achtung/);
  const slicer = page({ canSend: false }).nextPrintHtml([entry], {});
  assert.match(slicer, /data-np-open="1"><svg[^>]*><\/svg> Im Slicer öffnen/);
  assert.doesNotMatch(slicer, /data-np-start/);
  assert.match(slicer, /href="#queue">Warteschlange</);
  assert.doesNotMatch(page({ canSend: false }).nextPrintHtml([entry], { onQueue: true }), /href="#queue"/, 'on the queue page the button would do nothing');
  assert.match(fs.readFileSync(new URL('../../layerholm/public/queue.js', import.meta.url), 'utf8'), /nextPrintMount\([^\n]*onQueue: isPage/); // source guard: the page says so
  assert.doesNotMatch(page({ viewer: true }).nextPrintHtml([entry], {}), /<button/);
  assert.match(page().nextPrintHtml([{ printer_id: 1, printer: 'A', none: 'Grund' }], {}), /Kein Vorschlag\. Grund/);
  assert.match(page().nextPrintHtml([], { tile: true }), /nichts vorzuschlagen/);
  assert.equal(page().nextPrintHtml([], {}), '');
});

test('every button does its thing and none of them starts a print', async () => {
  const box = page();
  let again = 0;
  /** Redraw of the box. */
  const redraw = async () => { again++; };
  box.nextPrintWire({}, [entry], { again: redraw });
  /** Click a button. @param {string} key */
  const press = (key) => box.buttons[key].listeners[0]();
  press('npStart');
  assert.equal(box.calls[0][0], 'dialog');
  assert.equal(box.calls[0][3].job, 8, 'the job of the proposal goes with the start');
  press('npOpen');
  assert.deepEqual(box.calls[1], ['slicer', 4]);
  await press('npOther');
  await press('npToday');
  assert.deepEqual(JSON.parse(JSON.stringify(box.calls.slice(2))), [['POST', 'queue/next', { printer_id: 1, action: 'other' }],
    ['POST', 'queue/next', { printer_id: 1, action: 'today' }]]);
  assert.equal(again, 2);
});
