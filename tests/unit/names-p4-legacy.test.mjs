// german-all: allow legacy names (old database and old stored words of step 16: wish_messages.art and the words of the setting usage_type)
// Package 4, database step 16 (NAMES_VERSION 16): wish_messages.art is kind, the stored usage type is personal, friends or selling.
// An old database (tests/fixtures/old-state/names-old.db) moves forward in one start; the way back to version 13 puts the old column and words again.
// Counter-checks: without the entries of layerholm/legacy/names-p4.json the column stays `art` and the words stay old (the asserts below are red).
// Run: node --test tests/unit/names-p4-legacy.test.mjs
import scenario from 'node:test';
import check from 'node:assert/strict';
import { NAMES_VERSION, COLUMN_RENAMES, COLUMN_SINCE } from '../../layerholm/lib/db/names-migration.js';
import { stepsBack, stepsBackList } from '../../layerholm/lib/db/names-steps.js';
import { SETTING_VALUE_MAPS, SETTING_VALUES_SINCE } from '../../layerholm/lib/db/values-json.js';
import { valuesRename } from '../../layerholm/lib/db/values-migration.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { oldDb } from '../legacy/d3-columns.mjs';

/**
 * Column names of a table.
 * @param {import('node:sqlite').DatabaseSync} db database
 * @param {string} table table
 * @returns {string[]}
 */
const columns = (db, table) => db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => String(c.name));

/**
 * Stored text of a setting.
 * @param {import('node:sqlite').DatabaseSync} db database
 * @param {string} key setting key
 * @returns {string|undefined}
 */
const setting = (db, key) => /** @type {any} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(key))?.value;

scenario('step 16 is in the tables with its number (Gegenprobe: without the entry the column would count from version 1)', () => {
  check.ok(NAMES_VERSION >= 16);
  check.equal(/** @type {any} */ (COLUMN_RENAMES).wish_messages.art, 'kind');
  check.equal(/** @type {any} */ (COLUMN_SINCE).wish_messages.art, 14, 'the column is renamed once, in step 14 (package 2); steps 16 and 18 do not repeat it');
  check.equal(SETTING_VALUES_SINCE, 16);
  check.deepEqual(Object.values(SETTING_VALUE_MAPS.usage_type).sort(), ['friends', 'personal', 'selling']);
});

scenario('an old database moves to kind and the new usage words; a second start changes nothing (Gegenprobe: the old column and word are gone)', () => {
  const db = oldDb();
  check.ok(columns(db, 'wish_messages').includes('art'), 'the old database has the column art');
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('nutzungsart', '\"verkauf\"')").run();
  setupSchema(db);
  check.ok(columns(db, 'wish_messages').includes('kind') && !columns(db, 'wish_messages').includes('art'), 'kind instead of art');
  check.equal(/** @type {any} */ (db.prepare("SELECT kind FROM wish_messages WHERE kind IS NOT NULL").get())?.kind, 'question', 'the stored word stays');
  check.equal(setting(db, 'usage_type'), '"selling"');
  check.equal(setting(db, 'nutzungsart'), undefined);
  check.equal(Number(db.prepare('PRAGMA user_version').get()?.user_version), NAMES_VERSION);
  setupSchema(db);
  check.equal(setting(db, 'usage_type'), '"selling"', 'the second start changes nothing');
  db.close();
});

scenario('the way back to version 13 puts art and the old words again (Gegenprobe: version 16 itself finds nothing to do)', () => {
  const db = oldDb();
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('nutzungsart', '\"freunde\"')").run();
  setupSchema(db);
  check.deepEqual(stepsBackList(db, 16).filter((s) => s.table === 'wish_messages'), [], 'version 16 knows kind');
  valuesRename(db, () => {}, true, 13); // the words first (they hang on the new names), then the names, as lib/db/names-rollback.js does
  stepsBack(db, 13);
  check.ok(columns(db, 'wish_messages').includes('art') && !columns(db, 'wish_messages').includes('kind'), 'art again');
  check.equal(setting(db, 'usage_type') ?? setting(db, 'nutzungsart'), '"freunde"', 'the old word again');
  db.close();
});

scenario('page names of the tab bar and the start page and the kind of the last import move forward and back (Gegenprobe: an unlisted word and every user ID stay)', () => {
  const db = oldDb();
  /** Store a setting as JSON. @param {string} key key @param {unknown} value value @returns {unknown} */
  const put = (key, value) => db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, JSON.stringify(value));
  put('tab_bars', { 1: ['lager', 'drucker', 'ams', 'auftraege'], 7: ['kleinteile', 'tablet'], 9: [] });
  put('start_pages', { 1: 'einkauf', 7: 'tablet', 9: 'kunden' });
  put('last_import', { ids: [4, 5], kind: 'kosten', at: '2026-12-01', source: 'x.csv' });
  setupSchema(db);
  check.deepEqual(JSON.parse(setting(db, 'tab_bars') ?? ''), { 1: ['stock', 'printer', 'ams', 'board'], 7: ['small-parts', 'tablet'], 9: [] },
    'new page names, order and IDs stay');
  check.deepEqual(JSON.parse(setting(db, 'start_pages') ?? ''), { 1: 'purchase', 7: 'tablet', 9: 'customers' });
  check.deepEqual(JSON.parse(setting(db, 'last_import') ?? ''), { ids: [4, 5], kind: 'costs', at: '2026-12-01', source: 'x.csv' }, 'only the kind changes');
  const once = [setting(db, 'tab_bars'), setting(db, 'start_pages'), setting(db, 'last_import')];
  setupSchema(db);
  check.deepEqual([setting(db, 'tab_bars'), setting(db, 'start_pages'), setting(db, 'last_import')], once, 'the second start changes nothing');
  valuesRename(db, () => {}, true, 13);
  check.deepEqual(JSON.parse(setting(db, 'tab_bars') ?? ''), { 1: ['lager', 'drucker', 'ams', 'auftraege'], 7: ['kleinteile', 'tablet'], 9: [] },
    'the way back writes the old page names');
  check.deepEqual(JSON.parse(setting(db, 'start_pages') ?? ''), { 1: 'einkauf', 7: 'tablet', 9: 'kunden' });
  check.equal(JSON.parse(setting(db, 'last_import') ?? '').kind, 'kosten');
  db.close();
});

scenario('the setting letzte_version becomes last_version (step 16) and the way back to 13 gives it back (Gegenprobe: a second start and an unrelated setting stay)', () => {
  const db = oldDb();
  /** Store a setting. @param {string} key key @param {string} value value @returns {unknown} */
  const put = (key, value) => db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value);
  put('letzte_version', '"2026.12.01"');
  put('other_setting', '"stays"');
  check.equal(setting(db, 'last_version'), undefined, 'the old database has no new key yet');
  setupSchema(db);
  check.equal(setting(db, 'last_version'), '"2026.12.01"', 'the value moved under the new key');
  check.equal(setting(db, 'letzte_version'), undefined, 'the old key is gone');
  check.equal(setting(db, 'other_setting'), '"stays"');
  setupSchema(db);
  check.equal(setting(db, 'last_version'), '"2026.12.01"', 'the second start changes nothing');
  stepsBack(db, 13);
  check.equal(setting(db, 'letzte_version'), '"2026.12.01"', 'the way back writes the old key again');
  check.equal(setting(db, 'last_version'), undefined, 'and removes the new one');
  check.equal(setting(db, 'other_setting'), '"stays"');
  db.close();
});
