// Guards of a data folder before a start: one running instance per folder, and a database that can be written.
// Entry: lockOrExit(dir, options) and writableOrExit(file). Used by server.js and gateway/server.js.
// The lock is a small SQLite file of its own on which the process holds a write lock for its whole life. The operating system drops it when
// the process ends, also after a crash, a kill or a power cut, so there is no PID file to clean up (in a container the PID is always the same).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Name of the lock file (dot file: not part of any package, not counted as data) */
export const LOCK_FILE = '.layerholm-lock.db';
/** So long a start waits for an instance that is still ending (restart, update) */
export const LOCK_WAIT_MS = 10000;
/** SQLite result codes "busy" and "locked" (low byte of the extended code) */
const BUSY_CODES = [5, 6];

/** Held connections; kept so that the garbage collector never closes one and drops its lock. @type {DatabaseSync[]} */
const held = [];

/**
 * Take the lock of a data folder.
 * @param {string} dir data folder
 * @param {{ waitMs?: number }} [options]
 * @returns {{ state: 'held' } | { state: 'busy' } | { state: 'unsupported', reason: string }} busy = another process holds it;
 *   unsupported = the drive cannot lock (some network drives) or the file cannot be written
 */
export function lockFolder(dir, { waitMs = LOCK_WAIT_MS } = {}) {
  let db = null;
  try {
    db = new DatabaseSync(path.join(dir, LOCK_FILE));
    db.exec(`PRAGMA busy_timeout = ${Math.round(waitMs)}`);
    db.exec('BEGIN EXCLUSIVE');
    held.push(db);
    return { state: 'held' };
  } catch (e) {
    const error = /** @type {Error & { errcode?: number }} */ (e);
    try { db?.close(); } catch { /* never opened properly */ }
    if (BUSY_CODES.includes(Number(error.errcode) & 0xff)) return { state: 'busy' };
    return { state: 'unsupported', reason: error.message };
  }
}

/**
 * Take the lock or end the start: a second instance says so and exits with 1; a drive without locks only gets a log line.
 * @param {string} dir data folder
 * @param {{ name: string, waitMs?: number }} options name of the program in the sentences
 * @returns {void}
 */
export function lockOrExit(dir, { name, waitMs }) {
  const lock = lockFolder(dir, { waitMs });
  if (lock.state === 'busy') {
    console.error(`FEHLER: ${name} läuft schon mit dem Datenordner „${dir}“. Benutze das laufende Programm oder beende es, bevor du neu startest.`);
    process.exit(1);
  }
  if (lock.state === 'unsupported') {
    console.log(`Hinweis: Im Datenordner „${dir}“ lässt sich keine Sperre setzen (${lock.reason}). ${name} startet trotzdem. Starte das Programm nicht zweimal.`);
  }
}

/**
 * The first of the database, its companion files and the folder that may not be written (copied back as root, read-only attribute or drive).
 * @param {string} file database file
 * @returns {string|null} null = all writable
 */
export function blockedPath(file) {
  return [path.dirname(file), file, `${file}-wal`, `${file}-shm`].find((p) => {
    if (!fs.existsSync(p)) return false;
    try { fs.accessSync(p, fs.constants.W_OK); return false; } catch { return true; /* not writable */ }
  }) ?? null;
}

/**
 * Say why the database cannot be written and end the start with 1.
 * @param {string} file database file
 * @param {{ name: string, undo?: () => void }} options name of the program; undo: what the start has already changed and has to take back
 * @returns {void}
 */
export function writableOrExit(file, { name, undo }) {
  const blocked = blockedPath(file);
  if (!blocked) return;
  console.error(`FEHLER: ${name} startet nicht, weil „${blocked}“ nicht beschreibbar ist. Gib dem Benutzer, unter dem das Programm läuft, das Schreibrecht `
    + `(Linux: chown -R für den Ordner „${path.dirname(file)}“, Windows: Schreibschutz in den Eigenschaften entfernen) und starte neu.`);
  if (undo) undo();
  process.exit(1);
}
