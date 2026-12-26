// german-all: allow legacy names (old German purposes and ids of the question catalog: wire 9 and 10, stored gateway data, guest pages from before the update)
// The purposes of a wish ('deko', 'draussen', ...) and the ids of the question catalog ('ort', 'drinnen', ...) are English now. The old words live only as data
// (shared/legacy/wire9.tsv for the wire, gateway/legacy/db-values.js for the stored values, gateway/legacy/aliases-p2.tsv for guest pages from before the update).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { valuesFromWire9, valuesFromWire10, valuesToWire9, valuesToWire10 } from '../../layerholm/shared/sync-names.js';
import { VALUES_VERSION, valuesBack, valuesForward } from '../../layerholm/gateway/legacy/db-values.js';
import { catalogIdsMoved } from '../../layerholm/gateway/lib/legacy/catalog-ids.js';
import { guestBody, setGuestDialect } from '../../layerholm/gateway/lib/guest-names.js';
import { CATALOG_DEFAULT, catalogCheck } from '../../layerholm/gateway/lib/material-choice.js';
import { PURPOSES, purposeField } from '../../layerholm/gateway/lib/wish-input.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** A catalog as the previous version stored it: German keys and German ids, one own question of the owner. */
const OLD_CATALOG = '{"version":3,"fragen":[{"id":"ort","text":"Wo?","antworten":[{"id":"drinnen","text":"Drinnen"},{"id":"auto_kueche","text":"Auto"}]},'
  + '{"id":"farbe","text":"Farbe?","antworten":[{"id":"nein","text":"Nein"},{"id":"bunt","text":"Bunt"}]}]}';
/** The same catalog after the step. */
const NEW_CATALOG = '{"version":3,"questions":[{"id":"place","text":"Wo?","answers":[{"id":"indoor","text":"Drinnen"},{"id":"car_cooking","text":"Auto"}]},'
  + '{"id":"farbe","text":"Farbe?","answers":[{"id":"no","text":"Nein"},{"id":"bunt","text":"Bunt"}]}]}';
const SCHEMA = 'CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID; '
  + 'CREATE TABLE wishes (ref TEXT PRIMARY KEY, purpose TEXT, catalog_answers TEXT, proposal TEXT)';

test('purposes: the names are English, the old German words are read on the wire of protocols 9 and 10 and written there (both directions)', () => {
  assert.deepEqual(PURPOSES, ['decor', 'outdoor', 'sturdy', 'heat', 'soft', 'advice']);
  const old = { purpose: 'robust' }, now = { purpose: 'sturdy' };
  assert.deepEqual(valuesFromWire10(old), now);
  assert.deepEqual(valuesToWire10(now), old);
  assert.deepEqual(valuesFromWire9(old), now);
  assert.deepEqual(valuesToWire9(now), old);
  assert.deepEqual(valuesFromWire10(now), now, 'counter-check: an English word passes through');
  assert.deepEqual(valuesFromWire10({ purpose: 'gibtsnicht' }), { purpose: 'gibtsnicht' }, 'counter-check: an unlisted word stays');
  assert.deepEqual(valuesFromWire10({ note: 'robust' }), { note: 'robust' }, 'counter-check: a text field is never touched');
  assert.equal(purposeField('advice'), 'advice');
  assert.throws(() => purposeField('beraten'), /Einsatzzweck/, 'the gateway itself takes the English words only');
});

test('catalog ids: a catalog and the answers of a wish move through the wire tables, free keys of points and unknown ids stay', () => {
  const old = { version: 1, questions: [{ id: 'ort', text: 'Wo?', answers: [{ id: 'draussen', text: 'x', points: { ort: 1 } }, { id: 'eigene', text: 'y' }] }] };
  const now = { version: 1, questions: [{ id: 'place', text: 'Wo?', answers: [{ id: 'outdoor', text: 'x', points: { ort: 1 } }, { id: 'eigene', text: 'y' }] }] };
  assert.deepEqual(valuesFromWire10(old), now);
  assert.deepEqual(valuesToWire10(now), old);
  assert.deepEqual(valuesFromWire9(old), now);
  const answers = { catalog_answers: { ort: 'drinnen', waerme: 'sonne', eigene: 'wert' }, answers: { lebensmittel: 'ja' } };
  assert.deepEqual(valuesFromWire10(answers), { catalog_answers: { place: 'indoor', heat: 'sun', eigene: 'wert' }, answers: { food: 'yes' } });
  assert.deepEqual(valuesToWire10(valuesFromWire10(answers)), answers, 'both directions give back the old bytes');
  assert.deepEqual(valuesFromWire10({ id: 'ort' }), { id: 'ort' }, 'counter-check: an id outside questions and answers stays');
});

test('every old word of the default catalog has an English id that the catalog accepts (no id is lost on the way)', () => {
  const english = valuesFromWire10(valuesToWire10(CATALOG_DEFAULT));
  assert.deepEqual(english, CATALOG_DEFAULT);
  const old = /** @type {any} */ (valuesToWire10(CATALOG_DEFAULT));
  assert.deepEqual(old.questions.map((/** @type {any} */ q) => q.id), ['ort', 'waerme', 'belastung', 'chemie', 'lebensmittel', 'aussehen']);
  assert.deepEqual(catalogCheck(valuesFromWire10(old)), CATALOG_DEFAULT);
});

/**
 * A gateway database as the previous version left it.
 * @returns {DatabaseSync}
 */
function oldDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  db.prepare('INSERT INTO settings VALUES (?, ?)').run('catalog', OLD_CATALOG);
  db.prepare('INSERT INTO wishes VALUES (?, ?, ?, ?)').run('aaaaaaaaaaaa', 'beraten', '{"ort":"drinnen","farbe":"bunt"}', null);
  db.prepare('INSERT INTO wishes VALUES (?, ?, ?, ?)').run('bbbbbbbbbbbb', null, null, null);
  db.prepare('INSERT INTO wishes VALUES (?, ?, ?, ?)').run('cccccccccccc', 'unbekannt', '{"a":"b"}', null);
  return db;
}
/**
 * Read one wish.
 * @param {DatabaseSync} db
 * @param {string} ref
 * @returns {{ purpose: unknown, catalog_answers: unknown }}
 */
const wishOf = (db, ref) => /** @type {any} */ (db.prepare('SELECT purpose, catalog_answers FROM wishes WHERE ref = ?').get(ref));

test('gateway database: purposes, the catalog of the owner and the answers move forward, a second start changes nothing', () => {
  assert.equal(VALUES_VERSION, 3);
  const db = oldDb();
  assert.ok(valuesForward(db) > 0);
  assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'catalog'").get()?.value, NEW_CATALOG);
  assert.deepEqual({ ...wishOf(db, 'aaaaaaaaaaaa') }, { purpose: 'advice', catalog_answers: '{"place":"indoor","farbe":"bunt"}' });
  assert.deepEqual({ ...wishOf(db, 'bbbbbbbbbbbb') }, { purpose: null, catalog_answers: null }, 'a wish without purpose and answers stays so');
  assert.deepEqual({ ...wishOf(db, 'cccccccccccc') }, { purpose: 'unbekannt', catalog_answers: '{"a":"b"}' }, 'counter-check: unknown words stay');
  assert.equal(valuesForward(db), 0, 'a second start changes nothing');
  db.close();
});

/**
 * The catalog and the first wish of a forwarded database after the way back for a previous gateway that knows the version `known`.
 * @param {number} known
 * @returns {{ catalog: unknown, wish: unknown }}
 */
function afterBack(known) {
  const folder = tempDir('lh-cat-');
  try {
    const file = path.join(folder, 'gateway.db');
    const db = oldDb();
    valuesForward(db);
    db.exec(`VACUUM INTO '${file.replace(/\\/g, '/')}'`);
    db.close();
    valuesBack(file, () => {}, known);
    const back = new DatabaseSync(file, { readOnly: true });
    const result = { catalog: back.prepare("SELECT value FROM settings WHERE key = 'catalog'").get()?.value, wish: { ...wishOf(back, 'aaaaaaaaaaaa') } };
    back.close();
    return result;
  } finally { try { fs.rmSync(folder, { recursive: true, force: true }); } catch { /* temp folder of the test */ } }
}

test('gateway database: the way back gives the old bytes for a previous gateway that knows none of it, and follows what it knows', () => {
  const wishOld = { purpose: 'beraten', catalog_answers: '{"ort":"drinnen","farbe":"bunt"}' };
  assert.deepEqual(afterBack(0), { catalog: OLD_CATALOG, wish: wishOld }, 'German keys and German ids come back');
  const idsOnly = afterBack(2);
  assert.equal(idsOnly.catalog, OLD_CATALOG.replace('"fragen"', '"questions"').replaceAll('"antworten"', '"answers"'), 'knows the English keys: only the ids go back');
  assert.deepEqual(idsOnly.wish, wishOld);
  const wishNew = { purpose: 'advice', catalog_answers: '{"place":"indoor","farbe":"bunt"}' };
  assert.deepEqual(afterBack(3), { catalog: NEW_CATALOG, wish: wishNew }, 'counter-check: it knows it, nothing changes');
});

test('gateway database: a list in which two ids would become equal keeps its ids, so the catalog stays valid (counter-check)', () => {
  const clash = { version: 1, questions: [{ id: 'ort', text: 'a', answers: [] }, { id: 'place', text: 'b', answers: [] }] };
  assert.deepEqual(catalogIdsMoved(clash, true), clash);
  const fine = { version: 1, questions: [{ id: 'ort', text: 'a', answers: [] }, { id: 'zwei', text: 'b', answers: [] }] };
  assert.deepEqual(catalogIdsMoved(fine, true).questions.map((/** @type {any} */ q) => q.id), ['place', 'zwei']);
  assert.equal(catalogIdsMoved('kein Katalog', true), 'kein Katalog', 'a foreign shape stays');
});

test('guest page from before the update: old purpose and old ids are read, the answer carries the old purpose word, a new page is not touched', () => {
  assert.deepEqual(guestBody({ zweck: 'deko', antworten: { ort: 'drinnen' } }), { purpose: 'decor', answers: { place: 'indoor' } });
  assert.deepEqual(guestBody({ purpose: 'decor', answers: { place: 'indoor' } }), { purpose: 'decor', answers: { place: 'indoor' } }, 'new page');
  /** @type {any} */
  const res = {};
  setGuestDialect(/** @type {any} */ ({ headers: {} }), res);
  assert.deepEqual(res.syncAnswer({ purpose: 'decor' }), { zweck: 'deko' }, 'old page gets the old word');
  setGuestDialect(/** @type {any} */ ({ headers: { 'x-guest-dialect': 'en2' } }), res);
  assert.deepEqual(res.syncAnswer({ purpose: 'decor' }), { purpose: 'decor' }, 'new page gets the English word');
});
