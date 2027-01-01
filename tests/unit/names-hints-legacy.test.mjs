// german-all: allow legacy names (what an earlier rename set aside keeps its old name)
// Status warnings about tables, columns and settings that an earlier version set aside, the command that deletes them and the retention of tables.
// Run: node --test tests/unit/names-hints-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { statusNamesHints } from '../../layerholm/lib/db/names-hints.js';
import { namesAsideExpire, asideColumns, asideSettings, ASIDE_SETTING } from '../../layerholm/lib/db/names-aside.js';
import { main } from '../../layerholm/lib/db/names-rollback.js';
import { tempDir } from '../../tools/temp-run.mjs';

const TABLE = 'sorte_tags_aside_20261201';

/** A data folder whose database holds one set-aside table, column and setting. @returns {{ dir: string, db: DatabaseSync }} */
function setup() {
  const dir = tempDir('lh-nh-');
  const db = new DatabaseSync(path.join(dir, 'layerholm.db'));
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE spools (id INTEGER PRIMARY KEY, weigh_g REAL, wiegen_g_aside_20261201 REAL);
    CREATE TABLE ${TABLE} (id INTEGER PRIMARY KEY); INSERT INTO ${TABLE} VALUES (1), (2), (3)`);
  const put = db.prepare('INSERT INTO settings VALUES (?, ?)');
  put.run(ASIDE_SETTING, JSON.stringify([{ table: 'sorte_tags', rows: 3, to: TABLE, at: '2026-12-01' }]));
  put.run('geraet_kennung_aside_20261201', '"x"');
  return { dir, db };
}

/** The status lines of the database. @param {DatabaseSync} db @returns {string[]} */
function lines(db) {
  /** @type {string[]} */ const out = [];
  statusNamesHints((group, name, state, text = '') => out.push(`${state}|${name}|${text}`), db);
  return out;
}

test('the status names what was set aside, with the way to delete it', () => {
  const { db } = setup();
  const found = lines(db);
  assert.equal(found.length, 3, found.join('\n'));
  assert.match(found[0], /^warn\|.*sorte_tags.*\|3 Zeilen.*--drop-aside/);
  assert.match(found[1], /spools\.wiegen_g.*--drop-aside/);
  assert.match(found[2], /geraet_kennung.*--drop-aside/);
  db.close();
});

test('names-rollback.js --drop-aside deletes table, column and setting', () => {
  const { dir, db } = setup();
  db.close();
  assert.equal(main(['--drop-aside', '--data', dir]), 0);
  const after = new DatabaseSync(path.join(dir, 'layerholm.db'));
  assert.deepEqual([asideColumns(after), asideSettings(after), lines(after)], [[], [], []]);
  assert.equal(after.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').get(TABLE), undefined);
  after.close();
});

test('the other calls of the tool say that there is nothing to do (the instructions of v2026.12.29 use them)', () => {
  assert.equal(main(['--data', 'x', '--values-back', '--previous', 'y']), 0);
  assert.equal(main(['--data', 'x', '--previous', 'y', '--check']), 3);
});

test('a set-aside table goes after the retention period, also without the setting', () => {
  const { db } = setup();
  db.prepare('DELETE FROM settings WHERE key = ?').run(ASIDE_SETTING);
  assert.deepEqual(namesAsideExpire(db, Date.parse('2026-12-20')), []);
  assert.deepEqual(namesAsideExpire(db, Date.parse('2027-04-01')), [TABLE]);
  db.close();
});
