// Database of the gateway (gateway.db, node:sqlite): open it and bring the schema up to date.
// Entry: openDb(file), ':memory:' for tests. Content: event queue, nonces of the signature check, heartbeat of the app, settings, accounts, invitations,
// sessions, seen commands, wishes and messages, files and daily counters, photos of the finished print, appointments, the catalog.
// English names since schema 6; a file with the German names (schema 5) is converted at the start (db-names.js), `--names-back` converts it back.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BASE_SCHEMA, SCHEMA, SCHEMA_VERSION } from './db-schema.js';
import { STEPS, stepsForward } from './db-steps.js';
import { valuesForward } from '../legacy/db-values.js';
import { namesForward } from '../legacy/db-names.js';
import { RESET_SCHEMA } from './reset-links.js';
import { ENTERED_MARKS_SCHEMA } from './wish-for-guest.js';

const WAIT_TIME_MS = 5000;
const STAMP_CHARS = 15;
/** How many set-aside (defective) databases are kept */
const BROKEN_KEEP = 3;
/** SQLite error texts that mean an unusable file (not: locked, no space, no permission). */
const BROKEN_PATTERN = /not a database|malformed|corrupt|disk image|encrypted/i;


/** Error "file comes from a newer gateway": the file is intact and is never set aside. */
class SchemaTooNew extends Error {}

/**
 * Open the database and bring it to the current schema. If the file is unusable (not SQLite, damaged), it is not
 * deleted but set aside as "gateway.db.broken-<time>" (with -wal/-shm) and a new, empty one is created: this way the gateway does not
 * end up in a crash loop. The guests then have to be invited again; the message is in the log.
 * @param {string} file Path of the database file or ':memory:'
 * @param {{ aside?: boolean, nowMs?: () => number, steps?: typeof STEPS }} [opt] aside=false: abort on a broken file instead of setting it aside;
 *   steps: other schema steps than db-steps.js (tests)
 * @returns {DatabaseSync}
 * @throws {Error} if the file comes from a newer gateway (no downgrade) or (with aside=false) is damaged
 */
export function openDb(file, opt = {}) {
  try { return openRaw(file, opt.steps); } catch (e) {
    if (e instanceof SchemaTooNew || file === ':memory:' || opt.aside === false || !BROKEN_PATTERN.test(String(e && e.message))) throw e;
    const stamp = `${new Date((opt.nowMs || Date.now)()).toISOString().replace(/[-:]/g, '').slice(0, STAMP_CHARS)}Z`;
    for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(file + suffix)) fs.renameSync(file + suffix, `${file}.broken-${stamp}${suffix}`);
    const time = new Date((opt.nowMs || Date.now)()).toISOString();
    console.error(`${time} gateway database_broken file=${file}.broken-${stamp} (neue, leere Datenbank angelegt; Gäste neu einladen)`);
    roomsDefectsOn(file);
    return openRaw(file, opt.steps);
  }
}

/**
 * Limit the files set aside (bt3d3-09): guest data (names, check values, addresses) should not stay on the disk without limit.
 * The newest BROKEN_KEEP copies stay (with -wal/-shm), older ones are deleted; message in the log.
 * @param {string} file path of the database file
 * @returns {void}
 */
export function roomsDefectsOn(file) {
  const folder = path.dirname(file);
  const prefix = `${path.basename(file)}.broken-`;
  const states = [...new Set(fs.readdirSync(folder).filter((n) => n.startsWith(prefix)).map((n) => n.slice(prefix.length).replace(/-(wal|shm)$/, '')))].sort();
  for (const old of states.slice(0, Math.max(0, states.length - BROKEN_KEEP))) {
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(path.join(folder, `${prefix}${old}${suffix}`), { force: true });
    console.error(`${new Date().toISOString()} gateway database_broken_deleted file=${file}.broken-${old} (ältere beiseitegelegte Datei, es bleiben ${BROKEN_KEEP})`);
  }
}

/**
 * Open the database, check it and bring it to the current schema (without setting aside).
 * @param {string} file
 * @param {typeof STEPS} [steps]
 * @returns {DatabaseSync}
 */
function openRaw(file, steps = STEPS) {
  const db = new DatabaseSync(file);
  try { return prepare(db, file, steps); } catch (e) {
    try { db.close(); } catch { /* was already closed */ }
    throw e;
  }
}

/**
 * Set pragmas, check integrity, create the schema.
 * @param {DatabaseSync} db
 * @param {string} file
 * @param {typeof STEPS} steps
 * @returns {DatabaseSync}
 */
function prepare(db, file, steps) {
  db.exec(`PRAGMA busy_timeout=${WAIT_TIME_MS}; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;`);
  if (file !== ':memory:') db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
  const check = db.prepare('PRAGMA quick_check').get();
  if (check && Object.values(check)[0] !== 'ok') throw new Error('database disk image is malformed (quick_check)');
  const line = db.prepare('PRAGMA user_version').get();
  const state = line ? Number(line.user_version) : 0;
  const newest = steps.at(-1)?.version ?? SCHEMA_VERSION;
  if (state > newest) throw new SchemaTooNew(`gateway.db hat Schema ${state}, dieser Gast-Zugang kennt nur ${newest}. Bitte den Gast-Zugang aktualisieren.`);
  namesForward(db, file, { log: (/** @type {string} */ line) => console.log(line) });
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'accounts'").get()) db.exec(`BEGIN; ${SCHEMA} PRAGMA user_version=${BASE_SCHEMA}; COMMIT;`);
  stepsForward(db, steps);
  db.exec(RESET_SCHEMA); // the reset links get no schema step: the previous gateway opens the file and ignores the table
  db.exec(ENTERED_MARKS_SCHEMA); // the same for the marks of wishes the workshop entered
  valuesForward(db, (/** @type {string} */ line) => console.log(line)); // logarten: German keys of the hint counters to English (idempotent)
  return db;
}