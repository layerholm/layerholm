// A job whose end nobody saw: "closed" and "booking shared between the spools" become visible together, and so does opening it again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createTablesAccess } from '../../layerholm/lib/db/tables.js';
import { createJobResume } from '../../layerholm/lib/printing/job-resume.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** Database with one running job of print 7 and a second connection that reads. @param {import('node:test').TestContext} t */
function world(t) {
  const dir = tempDir('unseen-');
  const db = new DatabaseSync(path.join(dir, 'a.db')), other = new DatabaseSync(path.join(dir, 'a.db'));
  /** Close and remove the database. */
  const tidy = () => { db.close(); other.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  t.after(tidy);
  db.exec(`PRAGMA journal_mode = WAL; CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, printer_id INTEGER, name TEXT, state TEXT, started_at TEXT, seen_at TEXT,
    ended_at TEXT, end_unseen INTEGER, energy_start_wh REAL, print_id INTEGER, dismissed INTEGER);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, review INTEGER, notes TEXT);
    INSERT INTO prints VALUES (7, 2, NULL);
    INSERT INTO printer_jobs (id, printer_id, name, state, started_at, print_id) VALUES (1, 1, 'Vase', 'RUNNING', '2026-01-01T00:00:00.000Z', 7)`);
  return { db, other };
}

test('another reader sees the unseen job as closed only once its booking is shared', (t) => {
  const { db, other } = world(t);
  const seen = [];
  /** Nothing to do. */
  const idle = () => {};
  /** No message to send. */
  const nothing = async () => {};
  /** What the other connection reads while the spools are being shared. */
  const applyBackupSplit = () => seen.push(other.prepare('SELECT state FROM printer_jobs').get().state);
  const jobs = createJobResume({ db, transaction: createTablesAccess({ db }).transaction, ACTIVE: new Set(['RUNNING']), jobEvent: idle, applyBackupSplit,
    undoSplit: idle, sendUnseen: nothing, withdrawMessage: idle });
  jobs.closeOthers(1, null, false);
  assert.deepEqual(seen, ['RUNNING']);
  assert.equal(other.prepare('SELECT state FROM printer_jobs').get().state, 'UNKNOWN');
});

test('a job that runs after all is open again only together with its booking taken back', (t) => {
  const { db, other } = world(t), seen = [];
  db.exec("UPDATE printer_jobs SET state = 'UNKNOWN', ended_at = '2026-01-01T01:00:00.000Z'; UPDATE prints SET review = 1");
  /** Nothing to do. */
  const idle = () => {};
  /** What the other connection reads while the split is taken back. */
  const undoSplit = () => seen.push(other.prepare('SELECT state FROM printer_jobs').get().state);
  /** No message to send. */
  const nothing = async () => {};
  const jobs = createJobResume({ db, transaction: createTablesAccess({ db }).transaction, ACTIVE: new Set(['RUNNING']), jobEvent: idle, applyBackupSplit: idle,
    undoSplit, sendUnseen: nothing, withdrawMessage: idle });
  jobs.revive({ id: 1, print_id: 7 }, 'RUNNING');
  assert.deepEqual(seen, ['UNKNOWN']);
  assert.deepEqual({ ...other.prepare('SELECT state, review FROM printer_jobs, prints').get() }, { state: 'RUNNING', review: 2 });
});
