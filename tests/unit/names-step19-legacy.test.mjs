// german-all: allow legacy names (old stored words of step 19: style, printer graphic, dryer log source, deletion log kind, parcel service)
// Database step 19: the last stored German words (setting style_default, setting ui gfx, dry_log.source, gateway_deletion_log.kind,
// incoming.draft tracking carrier) move to English, the way back writes them again, words of earlier steps stay.
// Counter-check: without layerholm/legacy/values-p7.json and names-p7.json every first assert of a value is red.
// Run: node --test tests/unit/names-step19-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { NAMES_VERSION } from '../../layerholm/lib/db/names-migration.js';
import { valuesRename, valuesMigrationNeeded, newValue, oldValue } from '../../layerholm/lib/db/values-migration.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { oldDb } from '../legacy/d3-columns.mjs';

const DRAFT = JSON.stringify({ shop: 'x', tracking: [{ no: '1', carrier: 'andere' }, { no: '2', carrier: 'dhl' }] });

/** A migrated database that holds the old words again, as the previous version stored them. */
function previousState() {
  const db = oldDb();
  setupSchema(db);
  const set = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  set.run('style_default', '"werkstatt"');
  set.run('ui', '{"gfx":"klassisch","emoji":"x"}');
  db.prepare("INSERT INTO dry_log (spool_id, date, source) VALUES (1, '2026-12-01', 'trockner'), (1, '2026-12-02', 'manual')").run();
  db.prepare("INSERT INTO gateway_deletion_log (time, kind, account_no) VALUES ('2026-12-01', 'zurueckgespielt', 1), ('2026-12-01', 'self', 2)").run();
  db.prepare("INSERT INTO incoming (date, draft) VALUES ('2026-12-01', ?)").run(DRAFT);
  return db;
}

/** Everything step 19 touches, as one object. */
function state(db) {
  /** First column of every row. @param {string} sql query @returns {unknown[]} */
  const one = (sql) => db.prepare(sql).all().map((r) => Object.values(r)[0]);
  return {
    style: one("SELECT value FROM settings WHERE key = 'style_default'")[0], gfx: JSON.parse(String(one("SELECT value FROM settings WHERE key = 'ui'")[0])).gfx,
    dry: one('SELECT source FROM dry_log ORDER BY date'), kinds: one("SELECT kind FROM gateway_deletion_log WHERE account_no IN (1, 2) ORDER BY account_no"),
    carriers: JSON.parse(String(one('SELECT draft FROM incoming ORDER BY id DESC LIMIT 1')[0])).tracking.map((t) => t.carrier),
  };
}

const NOW = { style: '"workshop"', gfx: 'classic', dry: ['dryer', 'manual'], kinds: ['restored', 'self'], carriers: ['other', 'dhl'] };

test('step 19 moves the words; a second run changes nothing', () => {
  assert.ok(NAMES_VERSION >= 19);
  const db = previousState();
  assert.ok(valuesMigrationNeeded(db), 'the old words are found');
  valuesRename(db);
  assert.deepEqual(state(db), NOW);
  assert.equal(valuesRename(db), 0);
  assert.equal(valuesMigrationNeeded(db), false);
  db.close();
});

test('the way back to version 18 writes the step 19 words again and keeps the words of earlier steps', () => {
  const db = previousState();
  valuesRename(db);
  assert.ok(valuesMigrationNeeded(db, true, 18));
  valuesRename(db, () => {}, true, 18);
  assert.deepEqual(state(db), { style: '"werkstatt"', gfx: 'klassisch', dry: ['trockner', 'manual'], kinds: ['zurueckgespielt', 'self'], carriers: ['andere', 'dhl'] });
  assert.equal(valuesMigrationNeeded(db, true, 18), false);
  db.close();
});

test('a column that got words in two steps: each word goes back only below its own step', () => {
  assert.equal(newValue('dry_log', 'source', 'trockner'), 'dryer');
  assert.equal(newValue('dry_log', 'source', 'manuell'), 'manual', 'the word of the earlier step is not replaced');
  assert.equal(newValue('gateway_deletion_log', 'kind', 'selbst'), 'self', 'the words of step 11 are still there');
  assert.equal(oldValue('dry_log', 'source', 'dryer', 18), 'trockner');
  assert.equal(oldValue('dry_log', 'source', 'manual', 18), 'manual');
  assert.equal(oldValue('dry_log', 'source', 'manual', 1), 'manuell');
  assert.equal(oldValue('gateway_deletion_log', 'kind', 'self', 18), 'self');
  assert.equal(newValue('incoming', 'draft', DRAFT), DRAFT.replace('andere', 'other'), 'a row from the trash moves too');
});
