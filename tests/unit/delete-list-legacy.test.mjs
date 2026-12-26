// german-all: allow legacy names (the old German form of the delete list entries is the test data)
// Delete list, old form (lib/db/legacy/delete-list.json): entries with the German fields ('art', 'name_pruefwert', 'salz', 'pforte_ref' and the kinds 'gast',
// 'kunde', 'wunsch') are read and applied like the new ones; a merge with an old package list keeps both; new entries are written in the new form;
// the way back (deleteListBack) turns the files into the old form and a second run changes nothing.
// Control check: without lib/db/legacy/delete-list.json the old entries are filtered out as invalid and the first test is red; without
// deleteListBack the file of the way back keeps the new fields and the last test is red.
// Run: node --test tests/unit/delete-list-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { environment as makeEnvironment } from './delete-list-fixture.mjs';
import { namedChecksum, deleteListRead, deleteListMerge, deleteListBack, DELETE_LIST_FILE } from '../../layerholm/lib/db/delete-list.js';

/** The data folder, database and list of one test. @returns {ReturnType<typeof makeEnvironment>} */
const environment = () => makeEnvironment('delete-list-old-');

const SALT = '00112233445566778899aabbccddeeff';
/** An old list: one guest (with salt), one without salt, one customer, one wish with its gateway number. */
const OLD_LIST = [
  { art: 'gast', id: 5, salz: SALT, name_pruefwert: namedChecksum('Gerda', SALT), at: '2026-12-01T10:00:00.000Z' },
  { art: 'gast', id: 3, name_pruefwert: namedChecksum('Paul') },
  { art: 'kunde', id: 9, customer_no: 'K-0009' },
  { art: 'wunsch', id: 42, pforte_ref: 'abc' },
];

test('an old list is read in the new form and applied', () => {
  const { dir, db, list } = environment();
  fs.writeFileSync(path.join(dir, DELETE_LIST_FILE), JSON.stringify(OLD_LIST));
  const read = deleteListRead(dir);
  assert.deepEqual(read.map((e) => e.kind), ['guest', 'guest', 'customer', 'wish']);
  assert.equal(/** @type {any} */ (read[0]).salt, SALT);
  assert.equal(/** @type {any} */ (read[0]).name_check, namedChecksum('Gerda', SALT));
  assert.equal(/** @type {any} */ (read[3]).gateway_ref, 'abc');
  assert.ok(read.every((e) => !('art' in e)), 'no old field is left');
  db.exec("INSERT INTO users VALUES (5, 'gerda', 'guest'), (3, 'Paul', 'guest'), (8, 'Other', 'guest')");
  db.exec("INSERT INTO wishes VALUES (42, NULL, NULL, NULL, NULL)");
  assert.equal(list.applyList(), 3, 'both guests and the wish are deleted again');
  assert.deepEqual(db.prepare('SELECT id FROM users').all().map((r) => r.id), [8]);
});

test('a new entry is written in the new form and stands next to the old ones', () => {
  const { dir, list } = environment();
  fs.writeFileSync(path.join(dir, DELETE_LIST_FILE), JSON.stringify(OLD_LIST));
  list.rememberGuest(11, 'Nina');
  const raw = JSON.parse(fs.readFileSync(path.join(dir, DELETE_LIST_FILE), 'utf8'));
  assert.equal(raw.length, 5);
  assert.ok(raw.every((/** @type {any} */ e) => e.kind && !('art' in e)), 'the whole file is in the new form now');
  assert.equal(raw[4].kind, 'guest');
});

test('merge with a package list in the old form', () => {
  const { dir, list } = environment();
  list.rememberCustomer(1, 'K-0001');
  const foreign = path.join(dir, 'package-list.json');
  const { inst } = /** @type {any} */ (deleteListRead(dir)[0]); // the entries of one installation carry its ID
  fs.writeFileSync(foreign, JSON.stringify([{ art: 'kunde', id: 1, customer_no: 'K-0001', inst }, { art: 'kunde', id: 2, customer_no: 'K-0002', inst }]));
  assert.equal(deleteListMerge(dir, foreign), 1, 'the same customer in the old form is not a second entry');
  assert.deepEqual(deleteListRead(dir).map((e) => e.id), [1, 2]);
});

test('the log in the old form is read as well', () => {
  const { dir } = environment();
  fs.writeFileSync(path.join(dir, 'delete-list.log'), `${JSON.stringify({ art: 'wunsch', id: 7 })}\nnot json\n${JSON.stringify({ art: 'kunde', id: 8, customer_no: 'K-8' })}\n`);
  assert.deepEqual(deleteListRead(dir).map((e) => `${e.kind}:${e.id}`), ['wish:7', 'customer:8']);
});

test('the way back writes the old form, in all files, and a second run changes nothing', () => {
  const { dir, list } = environment();
  list.rememberGuest(5, 'Gerda');
  list.rememberCustomer(9, 'K-0009');
  list.rememberWish(42);
  const files = [DELETE_LIST_FILE, 'delete-list.before.json', 'delete-list.log'].map((f) => path.join(dir, f)).filter((f) => fs.existsSync(f));
  assert.ok(files.length >= 2, 'main file and log exist');
  assert.ok(deleteListBack(dir) > 0);
  const main = JSON.parse(fs.readFileSync(path.join(dir, DELETE_LIST_FILE), 'utf8'));
  assert.deepEqual(main.map((/** @type {any} */ e) => e.art), ['gast', 'kunde', 'wunsch']);
  assert.ok(main[0].salz && main[0].name_pruefwert && !('salt' in main[0]) && !('kind' in main[0]));
  for (const line of fs.readFileSync(path.join(dir, 'delete-list.log'), 'utf8').split('\n').filter(Boolean)) assert.ok('art' in JSON.parse(line), 'log line in the old form');
  const before = files.map((f) => fs.readFileSync(f, 'utf8'));
  assert.equal(deleteListBack(dir), 0, 'a second run finds nothing to turn');
  assert.deepEqual(files.map((f) => fs.readFileSync(f, 'utf8')), before);
  // and the round trip: the old form is read again in the new form with the same content
  assert.deepEqual(deleteListRead(dir).map((e) => `${e.kind}:${e.id}`), ['guest:5', 'customer:9', 'wish:42']);
});

test('the way back leaves an unreadable file alone and does not fail without files', () => {
  const { dir } = environment();
  assert.equal(deleteListBack(dir), 0, 'no files');
  fs.writeFileSync(path.join(dir, DELETE_LIST_FILE), '[{"kind":"guest", broken');
  assert.equal(deleteListBack(dir), 0);
  assert.equal(fs.readFileSync(path.join(dir, DELETE_LIST_FILE), 'utf8'), '[{"kind":"guest", broken');
});
