// The way back to v2026.12.29 (the last version that can take in older data and the one before this) runs on the database of today only when the
// change since then is additive: no table or column removed or renamed, and no new column that must be filled but has no default.
// Old state: tests/fixtures/schema/app-schema-v2026.12.29.sql, the schema a real v2026.12.29 created.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from '../helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { databaseFrom, tablesOf } from './schema-shape.helpers.mjs';

const V29 = path.join(import.meta.dirname, '..', 'fixtures', 'schema', 'app-schema-v2026.12.29.sql');

/** Columns of every table. @param {string} file @returns {Map<string, Map<string, { needed: boolean }>>} */
function columnsOf(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return new Map(tablesOf(db).map((table) => [table, new Map(db.prepare(`PRAGMA table_info("${table}")`).all()
      .map((c) => [String(c.name), { needed: c.notnull === 1 && c.dflt_value === null && c.pk === 0 }]))]));
  } finally { db.close(); }
}

/** What of the change since the old schema would stop the old version. @param {ReturnType<typeof columnsOf>} old @param {ReturnType<typeof columnsOf>} now */
function breaking(old, now) {
  return [...old].flatMap(([table, columns]) => {
    const current = now.get(table);
    if (!current) return [`table ${table} is gone`];
    return [...[...columns.keys()].filter((c) => !current.has(c)).map((c) => `column ${table}.${c} is gone`),
      ...[...current].filter(([c, v]) => v.needed && !columns.has(c)).map(([c]) => `new column ${table}.${c} is NOT NULL without a default`)];
  });
}

const folder = tempDir('schema-back-');
databaseFrom(path.join(folder, 'v29.db'), fs.readFileSync(V29, 'utf8'));
const old = columnsOf(path.join(folder, 'v29.db'));
const server = await startServer({ keepData: true });
assert.ok(server.isReady, server.log());
await server.stop();
const now = columnsOf(path.join(server.data, 'layerholm.db'));

test('a new database only adds to the schema of v2026.12.29', () => {
  assert.ok(old.size > 50, 'the old schema is read');
  assert.deepEqual(breaking(old, now), []);
});

test('counter-check: a removed table, a removed column and a column that must be filled are found', () => {
  const changed = new Map([...now].map(([t, c]) => [t, new Map(c)]));
  changed.delete('spools');
  changed.get('purchases')?.delete('shop');
  changed.get('purchases')?.set('supplier', { needed: true });
  assert.deepEqual(breaking(old, changed).sort(), ['column purchases.shop is gone', 'new column purchases.supplier is NOT NULL without a default', 'table spools is gone']);
});
