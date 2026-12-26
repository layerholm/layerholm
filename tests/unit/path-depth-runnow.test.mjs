// Two small helpers of the way back, seen through what uses them: keys inside nested setting JSON move in the right order in both
// directions (path depth), and the delete list of a way back also anonymizes a customer again (it runs without a second transaction).
// german-all: allow legacy names (old column and table names as test data of the way back)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settingJsonMoved } from '../../layerholm/lib/db/values-json.js';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { namesMigrate } from '../../layerholm/lib/db/names-migration.js';
import { beforeUpdateTryEncrypted } from '../../layerholm/lib/core/package-info.js';
import { rollbackRun } from '../../layerholm/lib/db/names-rollback.js';
import { createDeleteList } from '../../layerholm/lib/db/delete-list.js';
import { tempDir } from '../../tools/temp-run.mjs';

test('keys at nested paths move there and back, whatever order the table lists them in', () => {
  // the paths name the new keys; listed deepest first on purpose
  const keys = { 'outer.inner': { alt_c: 'leaf' }, outer: { alt_b: 'inner' }, '': { alt_a: 'outer' } };
  const old = JSON.stringify({ alt_a: { alt_b: { alt_c: 1, keep: 2 } } }), now = JSON.stringify({ outer: { inner: { keep: 2, leaf: 1 } } });
  const forward = settingJsonMoved(old, { keys }, false);
  assert.deepEqual(JSON.parse(forward), JSON.parse(now));
  const reversedOrder = { '': keys[''], outer: keys.outer, 'outer.inner': keys['outer.inner'] }; // shallowest first: wrong for the way back
  for (const table of [keys, reversedOrder]) assert.deepEqual(JSON.parse(settingJsonMoved(now, { keys: table }, true)), JSON.parse(old));
});

test('a customer anonymized after the update stays anonymized after the way back', async () => {
  const dataDir = tempDir('lh-run-'), previousDir = tempDir('lh-run-prev-'), live = path.join(dataDir, 'layerholm.db');
  fs.copyFileSync(path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db'), live);
  let db = new DatabaseSync(live);
  const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'customers'").get();
  assert.ok(table, 'the old database has the table customers');
  db.exec("INSERT INTO customers (id, name, customer_no, created_at) VALUES (900, 'Karla Probe', 'K-900', 'x')");
  assert.ok(await beforeUpdateTryEncrypted(db, path.join(dataDir, 'backups'), () => '2026-12-15', 'V-alt', { names: true }));
  namesMigrate(db);
  /** Deleting the guest is not part of this test. */
  const none = () => {};
  const list = createDeleteList({ db: /** @type {any} */ (db), DATA_DIR: dataDir, transaction: (/** @type {() => void} */ fn) => fn(), deleteGuestData: none });
  list.rememberCustomer(900, 'K-900');
  db.close();
  const lines = [];
  await rollbackRun({ dataDir, previousDir, log: (l) => lines.push(l) });
  db = new DatabaseSync(live, { readOnly: true });
  try { assert.equal(db.prepare('SELECT name FROM customers WHERE id = 900').get().name, 'Anonymisiert K-900'); } finally { db.close(); }
  assert.match(lines.join('\n'), /Löschliste: 1 seit dem Update gelöschte/);
});
