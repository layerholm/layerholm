// german-all: allow legacy names (step 18 moves the old German values and names of the stock and printer area: real old database, way back)
// Step 18 (names, package 6): stored values of calib, hotends, spools, empty_spool_log, label_prints, printers, printer_jobs (JSON field), the setting
// hms_eigene_texte and the column wish_messages.art. Base: the real old database tests/fixtures/old-state/names-old.db (columns still German).
// Counter-checks: without the entries in layerholm/legacy/values-p6.json and names-p6.json the asserts on the new words fail; the way back must give the
// old words again (a previous version reads only these). Run: node --test tests/unit/names-p6-rollback-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { namesMigrate, NAMES_VERSION } from '../../layerholm/lib/db/names-migration.js';
import { stepsBack } from '../../layerholm/lib/db/names-steps.js';
import { valuesRename } from '../../layerholm/lib/db/values-migration.js';
import { tempDir } from '../../tools/temp-run.mjs';

const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');
const STEP = 18;

/**
 * Old database with one row per old word, the way the previous version stored them.
 * @returns {DatabaseSync}
 */
function oldState() {
  const file = path.join(tempDir('lh-p6-'), 'layerholm.db');
  fs.copyFileSync(FIXTURE, file);
  const db = new DatabaseSync(file);
  if (!db.prepare('PRAGMA table_info(wish_messages)').all().some((c) => c.name === 'art')) db.exec('ALTER TABLE wish_messages ADD COLUMN art TEXT');
  for (const kind of ['sorte', 'rolle']) db.prepare('INSERT INTO calib (kind, sorte_key, label, updated_at) VALUES (?, ?, ?, ?)').run(kind, `k-${kind}`, 'x', '2026-12-01');
  for (const missing of ['offen', 'spaeter']) db.prepare("INSERT INTO hotends (name, status, vermisst) VALUES ('h', 'stock', ?)").run(missing);
  db.prepare("INSERT INTO spools (manufacturer, material, status, missing_prev) VALUES ('X', 'PLA', 'opened', 'erledigt')").run();
  for (const reason of ['erfasst', 'benutzt', 'dazu']) db.prepare('INSERT INTO empty_spool_log (empty_id, date, delta, reason) VALUES (1, ?, 1, ?)').run('2026-12-01', reason);
  const oldMounts = ['strebe', 'stange', 'griff', 'flach', 'klemm', 'eigen'];
  for (const mount of oldMounts) db.prepare("INSERT INTO label_prints (mount, code, printed_at) VALUES (?, ?, '2026-12-01')").run(mount, `c-${mount}`);
  for (const ts of ['ja', 'nein']) db.prepare("INSERT INTO printers (name, track_switch) VALUES ('p', ?)").run(ts);
  db.prepare("INSERT INTO printer_jobs (task_key, name, state, started_at, book_grund) VALUES ('p6-job', 'j', 'done', '2026-12-01', ?)")
    .run(JSON.stringify([{ code: 'kein_filament', text: 'Kein Filament zugeordnet' }, { code: 'offline', text: 'x' }, { code: 'datei', text: 'y' }]));
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('hms_eigene_texte', '{\"a\":\"b\"}')").run();
  db.prepare("INSERT INTO wish_messages (wish_id, von, text, created_at, art) VALUES (1, 'gast', 'hi', '2026-12-01', 'frage')").run();
  return db;
}

/**
 * All values of one column as a sorted list.
 * @param {DatabaseSync} db database
 * @param {string} table table
 * @param {string} column column (the name that exists now)
 * @returns {string[]}
 */
const words = (db, table, column) => db.prepare(`SELECT "${column}" AS v FROM "${table}" WHERE "${column}" IS NOT NULL`).all().map((r) => String(r.v)).sort();

test('NAMES_VERSION carries step 18', () => assert.ok(NAMES_VERSION >= STEP));

test('real old database: the update moves the values, the way back gives the old words again', () => {
  const db = oldState();
  namesMigrate(db);
  assert.deepEqual(words(db, 'calib', 'kind').filter((w) => ['variety', 'spool'].includes(w)), ['spool', 'variety']);
  assert.ok(!words(db, 'calib', 'kind').some((w) => ['sorte', 'rolle'].includes(w)), 'no old calib kind is left');
  assert.deepEqual(words(db, 'hotends', 'missing'), ['later', 'open']);
  assert.deepEqual(words(db, 'spools', 'missing_prev'), ['done']);
  assert.deepEqual(words(db, 'empty_spool_log', 'reason'), ['added', 'recorded', 'used']);
  assert.deepEqual(words(db, 'label_prints', 'mount'), ['clip', 'flat', 'handle', 'own', 'rod', 'strut']);
  assert.deepEqual(words(db, 'printers', 'track_switch').filter((w) => ['yes', 'no'].includes(w)), ['no', 'yes']);
  const jobs = JSON.parse(String(db.prepare("SELECT book_reason AS v FROM printer_jobs WHERE task_key = 'p6-job'").get().v));
  assert.deepEqual(jobs.map((j) => j.code), ['no_filament', 'offline', 'file']);
  assert.equal(jobs[0].text, 'Kein Filament zugeordnet', 'the visible text of the reason stays');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'hms_own_texts'").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'hms_eigene_texte'").get().n, 0);
  assert.deepEqual(words(db, 'wish_messages', 'kind'), ['question']);
});

test('real old database: the way back to version 17 gives the old words again', () => {
  const db = oldState();
  namesMigrate(db);
  // way back to the previous version (NAMES_VERSION 17): only step 18 turns back
  db.exec('BEGIN IMMEDIATE');
  valuesRename(db, () => {}, true, STEP - 1);
  stepsBack(db, STEP - 1);
  db.exec('COMMIT');
  assert.deepEqual(words(db, 'calib', 'kind').filter((w) => ['sorte', 'rolle'].includes(w)), ['rolle', 'sorte']);
  assert.deepEqual(words(db, 'hotends', 'missing'), ['offen', 'spaeter']);
  assert.deepEqual(words(db, 'spools', 'missing_prev'), ['erledigt']);
  assert.deepEqual(words(db, 'empty_spool_log', 'reason'), ['benutzt', 'dazu', 'erfasst']);
  assert.deepEqual(words(db, 'label_prints', 'mount'), ['eigen', 'flach', 'griff', 'klemm', 'stange', 'strebe']);
  const back = JSON.parse(String(db.prepare("SELECT book_reason AS v FROM printer_jobs WHERE task_key = 'p6-job'").get().v));
  assert.deepEqual(back.map((j) => j.code), ['kein_filament', 'offline', 'datei']);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'hms_eigene_texte'").get().n, 1);
  assert.deepEqual(words(db, 'wish_messages', 'kind'), ['question'], 'the column belongs to step 14 (package 2) and stays: step 18 does not rename it a second time');
});

test('the update is idempotent: a second run changes nothing (Gegenprobe: a repeated rename would fail or double)', () => {
  const db = oldState();
  namesMigrate(db);
  const once = JSON.stringify(db.prepare('SELECT kind FROM calib ORDER BY id').all());
  namesMigrate(db);
  assert.equal(JSON.stringify(db.prepare('SELECT kind FROM calib ORDER BY id').all()), once);
});
