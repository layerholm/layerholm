// The reprint question of a lost print ends only with its reprint: not with a good print of another plate, not with another copy that was queued before
// the loss or ran beside it. Each test is red when any later good print of the file name ends the question.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createReprint } from '../../layerholm/lib/printing/reprint.js';

/** The tables the questions read. */
const SCHEMA = `CREATE TABLE prints (id INTEGER PRIMARY KEY, name TEXT, date TEXT, project_id INTEGER, file_name TEXT, file_plate INTEGER, parts_ok INTEGER,
    parts_total INTEGER, success INTEGER, flawed INTEGER DEFAULT 0, review INTEGER DEFAULT 0, open_outcome INTEGER DEFAULT 0, created_at TEXT, mark TEXT);
  CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, print_id INTEGER, plate INTEGER, started_at TEXT, ended_at TEXT, printer_id INTEGER, state TEXT);
  CREATE TABLE queue_ticks (job_id INTEGER, planned_id INTEGER, planned_created TEXT, at TEXT);
  CREATE TABLE planned_prints (id INTEGER PRIMARY KEY, name TEXT, created_at TEXT, done INTEGER DEFAULT 0, plate INTEGER, file TEXT, wish_id INTEGER);
  CREATE TABLE wishes (id INTEGER PRIMARY KEY, status TEXT);
  CREATE TABLE wish_parts (id INTEGER PRIMARY KEY, wish_id INTEGER, qty INTEGER, done_qty INTEGER, given_up INTEGER);
  CREATE TABLE print_reprints (print_id INTEGER, again INTEGER, planned_id INTEGER, planned_created TEXT, missing INTEGER, at TEXT, made INTEGER);`;

/** A database and the reprint functions on it. */
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  const core = /** @type {any} */ ({ db, today: () => '2026-12-10', matchJob: () => null });
  createReprint(core);
  /**
   * A print with its job; entry = queue entry the job ticked off.
   * @param {number} id
   * @param {{ good?: boolean, file?: string, plate?: number, from?: string, to?: string, entry?: number, printer?: number }} [o]
   */
  const print = (id, { good = true, file = 'box.3mf', plate = 1, from = '10:00', to = '11:00', entry, printer = 1 } = {}) => {
    db.prepare('INSERT INTO prints (id, name, date, file_name, file_plate, parts_ok, parts_total, success, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, 'Box', '2026-12-10', file, plate, good ? null : 5, good ? null : 8, good ? 1 : 0, `2026-12-10 ${to}:00`);
    db.prepare('INSERT INTO printer_jobs (id, print_id, plate, started_at, ended_at, printer_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, id, plate, `2026-12-10T${from}:00Z`, `2026-12-10T${to}:00Z`, printer);
    if (entry) db.prepare('INSERT INTO queue_ticks SELECT ?, id, created_at, ? FROM planned_prints WHERE id = ?').run(id, 'x', entry);
  };
  /** Queue entry. @param {number} id @param {string} at time it was queued */
  const queued = (id, at) => db.prepare('INSERT INTO planned_prints (id, name, created_at) VALUES (?, ?, ?)').run(id, 'Box', `2026-12-10T${at}:00Z`);
  /** Prints that ask. */
  const asked = () => core.reprintQuestions().map((/** @type {any} */ q) => q.print_id);
  return { db, print, queued, asked };
}

test('A good print of another plate does not end the question, one of the same plate does', () => {
  const s = setup();
  s.print(1, { good: false });
  s.print(2, { plate: 2, from: '12:00', to: '13:00' });
  assert.deepEqual(s.asked(), [1]);
  s.print(3, { plate: 1, from: '14:00', to: '15:00' });
  assert.deepEqual(s.asked(), []);
});

test('Another copy from the queue does not end the question: it was queued before the loss', () => {
  for (const second of [1, 2]) {
    const s = setup();
    s.queued(1, '09:00');
    if (second === 2) s.queued(2, '09:00');
    s.print(1, { good: false, file: 'box.gcode', entry: 1 });
    s.print(2, { file: 'box.gcode', from: '12:00', to: '13:00', entry: second });
    assert.deepEqual(s.asked(), [1], `entry ${second}`);
  }
});

test('A copy that ran beside the lost one is not its reprint', () => {
  const s = setup();
  s.print(1, { good: false, from: '10:00', to: '11:00' });
  s.print(2, { from: '10:05', to: '11:30', printer: 2 });
  assert.deepEqual(s.asked(), [1]);
});

test('The real reprint ends the question: without the queue, queued after the loss, or the open entry of a failed job', () => {
  const free = setup();
  free.queued(1, '09:00');
  free.print(1, { good: false, entry: 1 });
  free.print(2, { from: '12:00', to: '13:00' });
  assert.deepEqual(free.asked(), [], 'printed without the queue');
  const fresh = setup();
  fresh.queued(1, '09:00');
  fresh.print(1, { good: false, entry: 1 });
  fresh.queued(2, '11:30');
  fresh.print(2, { from: '12:00', to: '13:00', entry: 2 });
  assert.deepEqual(fresh.asked(), [], 'queued again after the loss');
  const failed = setup();
  failed.queued(1, '09:00');
  failed.print(1, { good: false });
  failed.print(2, { from: '12:00', to: '13:00', entry: 1 });
  assert.deepEqual(failed.asked(), [], 'the entry the failed job left open');
});

test('A wish that was picked up complete asks no more, one with an open piece does', () => {
  const s = setup();
  s.queued(1, '09:00');
  s.db.exec("INSERT INTO wishes VALUES (7, 'printed'); INSERT INTO wish_parts VALUES (1, 7, 8, 8, 0); UPDATE planned_prints SET wish_id = 7");
  s.print(1, { good: false, entry: 1 });
  assert.deepEqual(s.asked(), [1], 'not picked up yet');
  s.db.exec("UPDATE wishes SET status = 'collected'");
  assert.deepEqual(s.asked(), []);
  s.db.exec('UPDATE wish_parts SET done_qty = 6');
  assert.deepEqual(s.asked(), [1], 'two pieces still open');
});
