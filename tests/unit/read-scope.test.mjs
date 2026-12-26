// lib/util/read-scope.js: a list asks for all entries at once and gets the same answer as one question per entry, also where that is not possible.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readScope, listScope } from '../../layerholm/lib/util/read-scope.js';

/** Queue entries of three wishes and one without a wish; the database counts the questions. */
function world() {
  const real = new DatabaseSync(':memory:');
  real.exec(`CREATE TABLE planned (id INTEGER PRIMARY KEY, wish_id INTEGER, project_id INTEGER, qty INTEGER, name TEXT);
    INSERT INTO planned (wish_id, project_id, qty, name) VALUES (1, 7, 2, 'b'), (1, 8, 3, 'a'), (2, 7, 5, 'a'), (2, 7, 5, 'a'), (NULL, 1, 9, 'c'), (4, 2, NULL, 'd')`);
  let asked = 0;
  /** Counts the question. @param {string} sql */
  const prepare = (sql) => { asked++; return real.prepare(sql); };
  return { real, asked: () => asked, db: { prepare } };
}

const QUESTIONS = ['SELECT * FROM planned WHERE wish_id = ?', 'SELECT id, name FROM planned WHERE wish_id = ? ORDER BY name DESC, id',
  'SELECT COUNT(*) AS n FROM planned WHERE wish_id = ?', 'SELECT MAX(qty) AS n FROM planned p WHERE p.wish_id = ?', 'SELECT 1 FROM planned WHERE wish_id = ? AND qty > 4',
  // these would give another answer when read for all entries at once
  'SELECT id FROM planned WHERE wish_id = ? ORDER BY id LIMIT 1', 'SELECT DISTINCT name FROM planned WHERE wish_id = ?',
  'SELECT name, qty FROM planned WHERE wish_id = ? GROUP BY name', 'SELECT id FROM planned WHERE wish_id = ? OR qty = 9', 'SELECT SUM(qty) AS n FROM planned WHERE wish_id = ?',
  'SELECT COUNT(*) AS n, SUM(qty) AS s FROM planned WHERE wish_id = ?', 'SELECT id FROM planned WHERE id IN (SELECT id FROM planned WHERE wish_id = ?)'];

/** Rows as plain objects. @param {any} v @returns {any} */
const plain = (v) => JSON.parse(JSON.stringify(v ?? null));

for (const sql of QUESTIONS) {
  test(`same answer as one question per entry: ${sql}`, () => {
    const { db, real } = world(), reads = listScope(db);
    for (const wish of [1, 2, 3, 4]) {
      assert.deepEqual(plain(reads.prepare(sql).all(wish)), plain(real.prepare(sql).all(wish)), `all(${wish})`);
      assert.deepEqual(plain(reads.prepare(sql).get(wish)), plain(real.prepare(sql).get(wish)), `get(${wish})`);
    }
  });
}

test('one question for all entries, and the same question only once', () => {
  const { db, asked } = world(), reads = listScope(db);
  for (const wish of [1, 2, 3, 4]) reads.prepare(QUESTIONS[0]).all(wish);
  assert.equal(asked(), 1);
  const once = readScope(db);
  for (let i = 0; i < 3; i++) once.prepare('SELECT * FROM planned').all();
  assert.equal(asked(), 2);
});
