// Checks a backup file in a separate thread (create a copy, open read-only, integrity_check, count tables).
// With large databases this takes seconds – in the main thread the web UI and printer connections would stand still that long.
import { parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { plainError } from '../util/plain-error.js';

/** Take at most this many of the integrity check messages into the text */
const MAX_INTEGRITY_MESSAGES = 3;

const { src, tables } = workerData;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'layerholm-backup-check-'));
const copy = path.join(tmpDir, 'check.db');
const problems = [];
const counts = {};
try {
  fs.copyFileSync(src, copy);
  const testDb = new DatabaseSync(copy, { readOnly: true });
  try {
    const integrity = testDb.prepare('PRAGMA integrity_check').all().map((r) => Object.values(r)[0]);
    if (!(integrity.length === 1 && integrity[0] === 'ok')) problems.push(`Datei beschädigt: ${integrity.slice(0, MAX_INTEGRITY_MESSAGES).join('; ')}`);
    const existing = new Set(testDb.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
    for (const table of tables) {
      if (!existing.has(table)) { problems.push(`Tabelle ${table} fehlt`); continue; }
      counts[table] = testDb.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
    }
  } finally { testDb.close(); }
} catch (e) { problems.push(`Lässt sich nicht öffnen: ${plainError(e.message)}`); }
finally { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* cleanup failed – temporary folder, does no harm */ } }
parentPort.postMessage({ problems, counts });
