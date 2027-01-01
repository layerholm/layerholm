// german-all: allow legacy names (a trash entry from before the beta stores old names and words)
// A trash entry from before the beta is not translated: restoring it says why and changes nothing, the entry stays in the trash, and no booking
// reaches a spool that lies in it. An entry in today's form comes back as before. Run: node --test tests/unit/trash-old-names-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { trashedSpools, withSpool } from '../../layerholm/lib/db/trashed-spool.js';
import { OLD_ENTRY_TEXT } from '../../layerholm/lib/db/legacy/old-trash.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { tempDir } from '../../tools/temp-run.mjs';

const SPOOL = { id: 901, manufacturer: 'alt', material: 'PLA', color: 'blau', weight_g: 1000 };

/** A current database with the given trash entries (ids from 1). @param {...object} entries */
function setup(...entries) {
  const db = new DatabaseSync(path.join(tempDir('lh-tr-'), 'layerholm.db'));
  setupSchema(db);
  /** @param {() => void} fn */
  const transaction = (fn) => { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const trash = createTrash({ db, HttpError, transaction }); // creates the table of the trash
  for (const data of entries) db.prepare("INSERT INTO trash (created_at, kind, label, data) VALUES ('2026-12-20', 'spool', 'x', ?)").run(JSON.stringify(data));
  return { db, trash };
}

/** Each of these is from before the beta: an old table, an old column, an old word, an old reference, an old state before a debit. */
const OLD = {
  table: { rows: { sorte_tags: [{ id: 1 }] } },
  column: { rows: { spools: [{ ...SPOOL, status: 'new', wiegen_g: 5 }] } },
  word: { rows: { spools: [{ ...SPOOL, status: 'angebrochen' }] } },
  reference: { rows: {}, relink: [{ table: 'calib', col: 'sorte_key', value: 'x', id: 1 }] },
  debit: { rows: {}, debits: [{ spool_id: 1, grams: 5, prev: { status: 'neu' } }] },
};

for (const [name, data] of Object.entries(OLD)) {
  test(`an entry with an old ${name} is not restored and stays`, () => {
    const { db, trash } = setup(data);
    assert.throws(() => trash.restore(1), (e) => e instanceof HttpError && e.status === 409 && e.message === OLD_ENTRY_TEXT);
    const entry = db.prepare('SELECT data, restored_at FROM trash WHERE id = 1').get();
    assert.deepEqual([JSON.parse(String(entry?.data)), entry?.restored_at], [data, null]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM spools').get()?.n, 0);
    db.close();
  });
}

test('a spool in an old entry gets no booking; a current entry is restored', () => {
  const { db, trash } = setup(OLD.word, { rows: { spools: [{ ...SPOOL, id: 902, status: 'opened', remaining_g: 300 }] } });
  assert.deepEqual([...trashedSpools(db).keys()], [902]);
  assert.equal(withSpool(db, 901, () => 'booked'), undefined);
  assert.equal(trash.restore(2).restored, 1);
  assert.equal(db.prepare('SELECT remaining_g AS g FROM spools WHERE id = 902').get()?.g, 300);
  db.close();
});
