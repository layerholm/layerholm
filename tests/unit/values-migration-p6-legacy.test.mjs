// german-all: allow legacy names (the old stored reason codes of printer_jobs.book_reason are the test data of the move)
// Reason codes inside the JSON text of printer_jobs.book_reason move forward and back (values-migration.js, step p6).
// Run: node --test tests/unit/values-migration-p6-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { valuesMigrationNeeded, valuesRename, newValue } from '../../layerholm/lib/db/values-migration.js';

test('values: reason codes inside the JSON text of printer_jobs.book_reason move forward and back, other words and text stay', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, book_reason TEXT)');
  const old = JSON.stringify([{ code: 'kein_filament', text: 'kein Filament' }, { code: 'offline', text: 'x' }, { code: 'datei', text: 'Datei', button: 'Öffnen' }]);
  db.prepare('INSERT INTO printer_jobs (book_reason) VALUES (?)').run(old);
  db.prepare('INSERT INTO printer_jobs (book_reason) VALUES (?)').run('kein JSON, code kein_filament');
  db.prepare('INSERT INTO printer_jobs (book_reason) VALUES (?)').run(null);
  assert.ok(valuesMigrationNeeded(db));
  valuesRename(db);
  const rows = db.prepare('SELECT book_reason AS v FROM printer_jobs ORDER BY id').all();
  assert.deepEqual(JSON.parse(rows[0].v), [{ code: 'no_filament', text: 'kein Filament' }, { code: 'offline', text: 'x' }, { code: 'file', text: 'Datei', button: 'Öffnen' }]);
  assert.equal(rows[1].v, 'kein JSON, code kein_filament', 'text that is no JSON stays');
  assert.equal(rows[2].v, null);
  assert.equal(valuesMigrationNeeded(db), false);
  assert.equal(valuesRename(db), 0, 'second run changes nothing');
  assert.ok(valuesMigrationNeeded(db, true, 0), 'the way back sees the new words');
  valuesRename(db, () => {}, true, 0);
  assert.deepEqual(JSON.parse(db.prepare('SELECT book_reason AS v FROM printer_jobs WHERE id = 1').get().v), JSON.parse(old));
  assert.equal(newValue('printer_jobs', 'book_reason', old), JSON.stringify(JSON.parse(db.prepare('SELECT book_reason AS v FROM printer_jobs WHERE id = 1').get().v)
    .map((e) => ({ ...e, code: ({ kein_filament: 'no_filament', datei: 'file' })[e.code] || e.code }))));
  db.close();
});
