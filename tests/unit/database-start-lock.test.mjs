// The app starts while another program (backup, database viewer) has the database locked for a moment: it waits instead of ending with "database is locked".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { databaseOpen, databaseSet } from '../../layerholm/lib/db/database-start.js';
import { tempDir } from '../helpers.mjs';

/** How long the other program holds the lock */
const HOLD_MS = 700;

/**
 * Another process locks the file for HOLD_MS.
 * @param {string} file database
 * @param {string} begin SQL that takes the lock
 * @returns {Promise<Promise<void>>} once the lock is held; the inner promise settles when the process is gone
 */
function locked(file, begin) {
  const code = `const { DatabaseSync } = require('node:sqlite'); const d = new DatabaseSync(process.argv[1]); d.exec(process.argv[2]);
    d.prepare('SELECT COUNT(*) FROM t').get(); console.log('locked'); setTimeout(() => { d.exec('COMMIT'); d.close(); }, ${HOLD_MS});`;
  const child = spawn(process.execPath, ['-e', code, file, begin], { stdio: ['ignore', 'pipe', 'inherit'] });
  const gone = /** @type {Promise<void>} */ (new Promise((done) => { child.once('exit', () => done()); }));
  return new Promise((done, fail) => { child.stdout.once('data', () => done(/** @type {any} */ ({ gone }))); child.once('error', fail); });
}

for (const [what, begin] of [['reads', 'BEGIN'], ['writes', 'BEGIN EXCLUSIVE']]) {
  test(`start while another program ${what} the database: waits, then runs with WAL and the short wait`, async () => {
    const folder = tempDir('lh-dbstart-'), file = path.join(folder, 'layerholm.db');
    try {
      const first = new DatabaseSync(file);
      first.exec('PRAGMA journal_mode = DELETE; CREATE TABLE t (x)');
      first.close();
      const { gone } = /** @type {any} */ (await locked(file, begin));
      const db = new DatabaseSync(file);
      try {
        db.exec('PRAGMA busy_timeout = 0'); // the wait must come from databaseSet itself, not from the test helper
        assert.doesNotThrow(() => databaseSet(/** @type {any} */ (db)));
        assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
        assert.equal(db.prepare('PRAGMA busy_timeout').get().timeout, 1000);
      } finally { db.close(); await gone; }
    } finally { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); }
  });
}

test('the check at the opening waits too', () => {
  const folder = tempDir('lh-dbstart-');
  const { db, aside } = databaseOpen(path.join(folder, 'layerholm.db'));
  try {
    assert.equal(aside, null);
    assert.equal(db.prepare('PRAGMA busy_timeout').get().timeout, 10000);
  } finally { db.close(); fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); }
});
