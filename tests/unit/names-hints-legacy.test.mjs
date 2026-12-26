// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Status warning about tables set aside and m12-6: Restoring old backups leaves user_version of the live database unchanged,
// the way back still detects "restore needed" afterwards. Run: node --test tests/unit/names-hints-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { namesMigrate, NAMES_VERSION } from '../../layerholm/lib/db/names-migration.js';
import { statusNamesHints } from '../../layerholm/lib/db/names-hints.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { rollbackPlan } from '../../layerholm/lib/db/names-rollback.js';
import { tempDir } from '../../tools/temp-run.mjs';

const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');

test('Status nennt beiseitegelegte Tabellen mit Löschweg', () => {
  const file = path.join(tempDir('lh-nh-'), 'layerholm.db');
  fs.copyFileSync(FIXTURE, file);
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE sort_tags (id INTEGER PRIMARY KEY, sort_key TEXT, manufacturer TEXT, material TEXT, color TEXT, color_hex TEXT, created_at TEXT)');
  db.exec("INSERT INTO sort_tags (sort_key, created_at) VALUES ('neu', 'x')");
  db.exec("INSERT INTO sorte_tags (sorte_key, created_at) VALUES ('alt1', 'x'), ('alt2', 'x')");
  namesMigrate(db);
  /** @type {string[]} */
  const lines = [];
  /**
   * Collect a status line.
   * @param {string} group group
   * @param {string} name Name
   * @param {string} state state
   * @param {string} [text] text
   * @returns {number}
   */
  function add(group, name, state, text = '') { lines.push(`${state}|${name}|${text}`); return lines.length; }
  statusNamesHints(add, db);
  db.close();
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^warn\|.*sorte_tags.*\|3 Zeilen.*--drop-aside/);
});

test('m12-6: eine zurückgespielte alte Sicherung lässt user_version der Live-Datenbank stehen, der Rückweg bleibt „nötig“', () => {
  const dir = tempDir('lh-uv-');
  const live = path.join(dir, 'layerholm.db');
  fs.copyFileSync(FIXTURE, live);
  const db = new DatabaseSync(live);
  namesMigrate(db);
  db.close();
  const old = new DatabaseSync(FIXTURE, { readOnly: true });
  assert.equal(Number(old.prepare('PRAGMA user_version').get()?.user_version), 0, 'die alte Sicherung trägt keine Version');
  old.close();
  const again = new DatabaseSync(live);
  /**
   * A transaction around fn.
   * @param {() => void} fn
   * @returns {void}
   */
  function transaction(fn) { again.exec('BEGIN'); try { fn(); again.exec('COMMIT'); } catch (e) { again.exec('ROLLBACK'); throw e; } }
  createTrash({ db: again, HttpError, transaction }).restoreBackup(FIXTURE); // real restore of an old backup
  assert.equal(Number(again.prepare('PRAGMA user_version').get()?.user_version), NAMES_VERSION, 'Version der Live-Datenbank bleibt');
  again.close();
  const plan = rollbackPlan({ dataDir: dir, previousDir: path.join(dir, 'gibt-es-nicht') });
  assert.equal(plan.needed, true, plan.reason);
});
