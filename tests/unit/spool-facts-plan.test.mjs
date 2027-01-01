// The evaluations join every print with temp.spool_facts: SQLite must look the spool up by its number, not read all spools for each print.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { spoolFacts } from '../../layerholm/lib/inventory/spool-facts.js';

test('a print finds its spool by an index, in the stock and among the deleted ones', () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  spoolFacts(db);
  const plan = db.prepare('EXPLAIN QUERY PLAN SELECT f.material FROM print_items i LEFT JOIN spool_facts f ON f.id = i.spool_id').all().map((r) => String(r.detail));
  assert.ok(plan.some((step) => /SEARCH f USING/.test(step)) && !plan.some((step) => /SCAN f\b/.test(step)), plan.join('\n'));
  db.close();
});
