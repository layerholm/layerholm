// A restart of the app during an AMS drying: the run goes on with its start and its spools; a run that ended while the app was off is entered
// only as far as it was seen, is named as such and is never booked twice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createAmsDrying } from '../../layerholm/lib/inventory/ams-occupancy.js';

const HOUR_MIN = 60, MINUTE_MS = 60000;

/** Database and everything a started app hands to the drying part; a second call with the same database is the app after a restart. */
function world() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE spools (id INTEGER PRIMARY KEY, dried_at TEXT); INSERT INTO spools (id) VALUES (7)');
  const log = [], told = [];
  /** A freshly started app. */
  const start = () => {
    const core = /** @type {any} */ ({ today: () => new Date().toISOString().slice(0, 10), db, getRow: () => ({ model: 'X1C' }), fmtDur: (s) => `${s / 60} min`,
      dryLogAdd: (id, entry) => log.push({ id, ...entry }), amsToApp: (ams) => new Map(ams.map((a) => [a.id, { name: 'AMS HT', slot_list: [{ spool: { id: 7 } }] }])),
      notify: (kind, key, message) => told.push(message), amsInserted: new Map(), spoolLabel: String, late: { dryStart: Boolean, dryEnd: () => null, kwhTxt: String } });
    createAmsDrying(core);
    const rt = { pid: 1, dryingSince: new Map() };
    /** One report of the printer with these minutes left. @param {number} left */
    return (left) => core.trackDrying({ print: { ams: { ams: [{ id: '128', dry_time: String(left), temp: '55', tray: [] }] } } }, rt);
  };
  return { start, log, told };
}

/** Run a case with a clock that only moves when told. @param {any} t @param {(pass: (minutes: number) => void, w: ReturnType<typeof world>) => void} run */
function withClock(t, run) {
  let mono = 1000;
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-20T08:00:00Z') });
  t.mock.method(performance, 'now', () => mono);
  run((minutes) => { mono += minutes * MINUTE_MS; t.mock.timers.tick(minutes * MINUTE_MS); }, world());
}

test('restart while drying: the whole run counts, once', (t) => withClock(t, (pass, w) => {
  const before = w.start();
  before(8 * HOUR_MIN);
  pass(7 * HOUR_MIN + 50);
  before(10);
  const after = w.start();
  pass(3);
  after(7);
  pass(7);
  after(0);
  after(0);
  assert.deepEqual(w.log.map((e) => [e.id, e.minutes, e.place]), [[7, 8 * HOUR_MIN, 'AMS HT']]);
  assert.equal(w.told.length, 1);
}));

test('ended while the app was off: entered as far as seen, the end named as not seen, no second time', (t) => withClock(t, (pass, w) => {
  const before = w.start();
  before(2 * HOUR_MIN);
  pass(100);
  before(20);
  pass(20 * HOUR_MIN);
  const after = w.start();
  after(0);
  w.start()(0);
  assert.deepEqual(w.log.map((e) => [e.date, e.minutes, e.wh, e.place]), [['2026-12-20', 120, null, 'AMS HT, Ende nicht gesehen']]);
  assert.equal(w.told.length, 1);
  assert.match(w.told[0].text, /Die App hat das Ende nicht gesehen\.\n1 Rolle als getrocknet eingetragen\./);
}));

test('stopped before its end while the app was off: only the time seen, „Ende unbekannt“', (t) => withClock(t, (pass, w) => {
  w.start()(8 * HOUR_MIN);
  const before = w.start();
  pass(30);
  before(8 * HOUR_MIN - 30);
  pass(5);
  w.start()(0);
  assert.deepEqual(w.log.map((e) => e.minutes), [30]);
  assert.equal(w.told[0].title, '💧 Trocknen: Ende unbekannt');
}));

test('seen only briefly before the app went off: nothing entered, the message says so', (t) => withClock(t, (pass, w) => {
  w.start()(8 * HOUR_MIN);
  pass(10 * HOUR_MIN);
  w.start()(0);
  assert.deepEqual(w.log, []);
  assert.match(w.told[0].text, /Nichts eingetragen/);
}));

test('a new run that began while the app was off does not take over the old one', (t) => withClock(t, (pass, w) => {
  const before = w.start();
  before(HOUR_MIN);
  pass(50);
  before(10);
  pass(5 * HOUR_MIN);
  const after = w.start();
  after(4 * HOUR_MIN);
  pass(4 * HOUR_MIN);
  after(0);
  assert.deepEqual(w.log.map((e) => [e.minutes, e.place]), [[60, 'AMS HT, Ende nicht gesehen'], [4 * HOUR_MIN, 'AMS HT']]);
}));
