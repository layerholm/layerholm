// Names with umlauts (inspection run 17): the app and the gateway judge the same pairs alike, and no second entry
// arises that SQLite's NOCASE would let through, because it folds ASCII letters only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { nameKey, nameKeyRegister, userByName } from '../../layerholm/lib/util/name-key.js';
import { smallName } from '../../layerholm/gateway/lib/accounts.js';
import { profileKey } from '../../layerholm/lib/inventory/varieties.js';

const SAME = [['Jörg', 'JÖRG'], ['Anna Ärger', 'anna ärger'], ['Zoë', 'ZOË'], ['René', 'René'.normalize('NFD')], ['ÜNAL', 'ünal'], ['Bo', 'BO']];
const OTHER = [['Jörg', 'Jorg'], ['Jörg', 'Joerg'], ['Straße', 'STRASSE'], ['Anna', 'Anna ']];

test('app and gateway compare the same name pairs in the same way', () => {
  for (const [a, b] of SAME) assert.deepEqual([nameKey(a) === nameKey(b), smallName(a) === smallName(b)], [true, true], `${a} / ${b}`);
  for (const [a, b] of OTHER) assert.deepEqual([nameKey(a) === nameKey(b), smallName(a) === smallName(b)], [false, false], `${a} / ${b}`);
});

/** @returns {any} database with the accounts as the app keeps them */
function accounts(rows) {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db);
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, role TEXT)');
  const insert = db.prepare('INSERT INTO users (name, role) VALUES (?, ?)');
  for (const [name, role] of rows) insert.run(name, role);
  return db;
}

test('an account is found in every spelling; old pairs keep their own one', () => {
  const db = accounts([['Jörg', 'guest'], ['ÄNNE', 'admin']]);
  assert.equal(userByName(db, 'JÖRG')?.name, 'Jörg');
  assert.equal(userByName(db, 'änne')?.name, 'ÄNNE');
  assert.equal(userByName(db, 'Jorg'), undefined);
  const old = accounts([['Jürgen', 'guest'], ['JÜRGEN', 'workshop']]); // both could be created before this fix
  assert.equal(userByName(old, 'Jürgen')?.role, 'guest');
  assert.equal(userByName(old, 'JÜRGEN')?.role, 'workshop');
  assert.equal(userByName(old, 'Jürgen'.normalize('NFD'))?.role, 'workshop', 'a third spelling goes to the account that can sign in');
});

test('a variety profile keeps its spelling when the umlaut is written large', () => {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db);
  db.exec(`CREATE TABLE sorts (id INTEGER PRIMARY KEY, manufacturer TEXT NOT NULL COLLATE NOCASE, material TEXT NOT NULL COLLATE NOCASE,
    color TEXT NOT NULL DEFAULT '' COLLATE NOCASE, UNIQUE (manufacturer, material, color))`);
  db.prepare("INSERT INTO sorts (manufacturer, material, color) VALUES ('Zoë', 'PLA', 'Noël')").run();
  assert.deepEqual(profileKey(db, ['ZOË', 'pla', 'NOËL']), ['Zoë', 'PLA', 'Noël']);
  assert.deepEqual(profileKey(db, ['Zoë', 'PETG', 'Noël']), ['Zoë', 'PETG', 'Noël']);
});
