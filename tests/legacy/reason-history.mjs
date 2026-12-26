// german-all: allow legacy names (builds the stock history of a previous version for the database steps 20 and 22)
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { oldDb } from './d3-columns.mjs';

/**
 * A migrated database whose stock history holds the given reasons.
 * @param {string[]} empty reasons of the empty spool history
 * @param {string[]} parts reasons of the small part history
 */
export function reasonHistory(empty, parts) {
  const db = oldDb();
  setupSchema(db);
  db.exec('PRAGMA foreign_keys = OFF');
  for (const reason of empty) db.prepare("INSERT INTO empty_spool_log (empty_id, date, delta, reason) VALUES (1, '2026-12-01', 1, ?)").run(reason);
  for (const reason of parts) db.prepare("INSERT INTO parts_log (part_id, delta, reason, ts) VALUES (1, 1, ?, '2026-12-01')").run(reason);
  return db;
}

/** The stored reasons of both histories. */
export const reasons = (db) => ['empty_spool_log', 'parts_log'].map((t) => db.prepare(`SELECT reason FROM ${t} ORDER BY id`).all().map((r) => r.reason));
