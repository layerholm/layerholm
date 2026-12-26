// Accepting a wish writes a project or queue entries and then the state of the wish: all of it or nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createTablesAccess } from '../../layerholm/lib/db/tables.js';
import { createPrintWishes } from '../../layerholm/lib/printing/print-wishes.js';
import { createStockWorkshopTables } from '../../layerholm/lib/inventory/stock-workshop-tables.js';

/** An open wish and the wish routes; writing the state of the wish fails, as when the process ends there. */
function world() {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  createStockWorkshopTables(db);
  db.prepare("INSERT INTO wishes (title, qty, status, created_at, updated_at) VALUES ('Vase', 1, 'new', '2026-12-24', '2026-12-24')").run();
  db.exec("CREATE TRIGGER cut BEFORE UPDATE OF status ON wishes BEGIN SELECT RAISE(ABORT, 'process ends here'); END");
  /** No file, nothing to send, nothing set. */
  const nothing = () => null;
  const routes = createPrintWishes(/** @type {any} */ ({ db, transaction: createTablesAccess({ db }).transaction, HttpError: Error, send: nothing, readBody: async () => ({}),
    featOn: () => true, getSettings: () => ({}), queueAddFile: nothing, slicedPath: nothing, notifyQuietly: nothing, library: null, DATA_DIR: 'unused' }));
  /** Accept the wish as project or into the queue. @param {string} sub */
  const accept = (sub) => routes.handleRoutes({ method: 'POST' }, {}, '1', sub, 1, new URL('http://x/'), { role: 'admin' });
  /** Rows of a table. @param {string} table @returns {number} */
  const count = (table) => Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n);
  return { accept, count };
}

test('wish to project: no project stays behind when the wish cannot be written', async () => {
  const w = world();
  await assert.rejects(() => w.accept('project'), /process ends here/);
  assert.equal(w.count('projects'), 0);
});

test('wish into the queue: no queue entry stays behind when the wish cannot be written', async () => {
  const w = world();
  await assert.rejects(() => w.accept('plan'), /process ends here/);
  assert.equal(w.count('planned_prints'), 0);
});
