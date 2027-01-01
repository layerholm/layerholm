// The answer to a lost print and how long the app asks: a file of several plates leaves nothing behind when nobody knows the plate, a copy given back
// lowers what was ticked off, and the question is there for 14 days.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tempDir } from '../../tools/temp-run.mjs';
import { createReprint } from '../../layerholm/lib/printing/reprint.js';

const TODAY = '2026-12-20';
/** The tables the answer reads and writes. */
const SCHEMA = `CREATE TABLE prints (id INTEGER PRIMARY KEY, name TEXT, date TEXT, project_id INTEGER, file_name TEXT, file_plate INTEGER, parts_ok INTEGER, parts_total INTEGER,
      success INTEGER, flawed INTEGER DEFAULT 0, review INTEGER DEFAULT 0, open_outcome INTEGER DEFAULT 0, created_at TEXT, mark TEXT);
    CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, print_id INTEGER, plate INTEGER, started_at TEXT, ended_at TEXT, printer_id INTEGER, state TEXT);
    CREATE TABLE queue_ticks (job_id INTEGER, planned_id INTEGER, planned_created TEXT, at TEXT);
    CREATE TABLE planned_prints (id INTEGER PRIMARY KEY, project_id INTEGER, name TEXT, filaments TEXT, qty INTEGER DEFAULT 1, ticked_qty INTEGER DEFAULT 0, created_at TEXT,
      done INTEGER DEFAULT 0, plate INTEGER, file TEXT, fetched_at TEXT, wish_id INTEGER);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, status TEXT);
    CREATE TABLE wish_parts (id INTEGER PRIMARY KEY, wish_id INTEGER, qty INTEGER, done_qty INTEGER, given_up INTEGER);
    CREATE TABLE print_reprints (print_id INTEGER, again INTEGER, planned_id INTEGER, planned_created TEXT, missing INTEGER, at TEXT, made INTEGER)`;

/** A database with one lost print and the reprint functions. @param {string} [date] day of the print */
function setup(date = TODAY) {
  const dir = tempDir('lh-reprint-'), db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  db.prepare(`INSERT INTO prints (id, name, date, file_name, parts_ok, parts_total, success, created_at)
    VALUES (1, 'Box', ?, 'box.3mf', 1, 3, 0, ?)`).run(date, `${date} 10:00:00`);
  db.prepare('INSERT INTO printer_jobs (id, print_id) VALUES (1, 1)').run();
  const core = /** @type {any} */ ({ db, today: () => TODAY, matchJob: () => null, ARCHIVE_DIR: path.join(dir, 'archive'), QUEUE_DIR: path.join(dir, 'queue'), HttpError: Error,
    transaction: (/** @type {() => any} */ run) => run(), readBody: async () => ({ again: true }),
    /** Keep the answer. @param {any} res @param {number} _s @param {any} body */
    send: (res, _s, body) => { res.body = body; } });
  for (const d of [core.ARCHIVE_DIR, core.QUEUE_DIR]) fs.mkdirSync(d);
  createReprint(core);
  /** Answer "print again". */
  const again = async () => {
    const res = /** @type {any} */ ({});
    await core.reprintRoutes({ method: 'POST' }, res, ['reprints', '1']);
    return res.body;
  };
  return { core, db, again, done: () => db.close() };
}

test('a file of several plates without a known plate: one reminder, neither entries nor the copied file stay', async () => {
  const { core, db, again, done } = setup();
  try {
    fs.writeFileSync(path.join(core.ARCHIVE_DIR, 'box.3mf'), 'x');
    /** Two entries for one file, as the queue makes them. */
    core.queueAddFile = () => {
      fs.writeFileSync(path.join(core.QUEUE_DIR, 'q.3mf'), 'x');
      return { ids: [1, 2].map((plate) => Number(db.prepare("INSERT INTO planned_prints (name, plate, file) VALUES ('Box', ?, 'q.3mf')").run(plate).lastInsertRowid)) };
    };
    const said = await again();
    assert.deepEqual(db.prepare('SELECT name, file FROM planned_prints').all().map((r) => ({ ...r })), [{ name: 'Box', file: null }]);
    assert.deepEqual(fs.readdirSync(core.QUEUE_DIR), []);
    assert.equal(said.file_missing, true, 'the page says that the file has to be added');
  } finally { done(); }
});

test('a copy given back to an open entry is open again and no longer counts as ticked off', async () => {
  const { db, again, done } = setup();
  try {
    db.prepare("INSERT INTO planned_prints (id, name, qty, ticked_qty, created_at) VALUES (5, 'Box', 2, 1, 'c')").run();
    db.prepare("INSERT INTO queue_ticks VALUES (1, 5, 'c', 'x')").run();
    assert.equal((await again()).entry_id, 5);
    assert.deepEqual({ ...db.prepare('SELECT qty, ticked_qty FROM planned_prints').get() }, { qty: 3, ticked_qty: 0 });
  } finally { done(); }
});

test('the app asks for 14 days', () => {
  for (const [date, asked] of /** @type {[string, number][]} */ ([['2026-12-07', 1], ['2026-12-05', 0]])) {
    const { core, done } = setup(date);
    try { assert.equal(core.reprintQuestions().length, asked, date); } finally { done(); }
  }
});
