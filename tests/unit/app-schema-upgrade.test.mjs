// j13-1 for the app database: an older database is started with the current server and compared with a new one. A column that only CREATE TABLE got
// (without addCol in a step) is missing in the old one and turns this red. Old states: tests/fixtures/schema/app-schema.sql and the real database
// tests/fixtures/old-state/names-old.db (German names, before the English ones).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from '../helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { databaseFrom, missingIn, shapeOf, tablesOf } from './schema-shape.helpers.mjs';

const FIXTURES = path.join(import.meta.dirname, '..', 'fixtures');
const SNAPSHOT = path.join(FIXTURES, 'schema', 'app-schema.sql');

/**
 * Start the server on a prepared data folder, stop it and read the schema of its database.
 * @param {(file: string) => void} prepare puts the old database at this place
 * @returns {Promise<{ shape: Map<string, string>, tables: string[] }>}
 */
async function started(prepare) {
  const data = tempDir('schema-');
  prepare(path.join(data, 'layerholm.db'));
  const s = await startServer({ data, keepData: true });
  assert.ok(s.isReady, s.log());
  await s.stop();
  const db = new DatabaseSync(path.join(data, 'layerholm.db'), { readOnly: true });
  try { return { shape: shapeOf(db), tables: tablesOf(db) }; } finally { db.close(); }
}

const fresh = await started(() => {});

test('every table of a new database is in the snapshot (a new table is appended there)', () => {
  const text = fs.readFileSync(SNAPSHOT, 'utf8');
  const listed = new Set([...text.matchAll(/^CREATE TABLE (?:IF NOT EXISTS )?"?(\w+)"?/gm)].map((m) => m[1]));
  assert.deepEqual(fresh.tables.filter((t) => !listed.has(t)), [], `append the CREATE TABLE statement to ${path.basename(SNAPSHOT)}`);
});

test('the snapshot, upgraded by the start, has every column, index, default, key and trigger of a new database', async () => {
  const old = await started((file) => databaseFrom(file, fs.readFileSync(SNAPSHOT, 'utf8')));
  assert.deepEqual(missingIn(fresh.shape, old.shape), [], 'add the change with addCol or a step in lib/db/schema.js');
});

test('the real old database with German names, upgraded by the start, too', async () => {
  const old = await started((file) => fs.copyFileSync(path.join(FIXTURES, 'old-state', 'names-old.db'), file));
  assert.deepEqual(missingIn(fresh.shape, old.shape), []);
});
