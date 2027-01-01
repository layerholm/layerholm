// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// E2-Rest 1: the data files delete-list.json and printer-certificates.json (before: loeschliste.json, drucker-zertifikate.json) have English names.
// The start renames the old files, the code reads the old name when only it exists, the way back gives the previous version its old names.
// Counter-check: without E2_FILES in lib/core/data-names.js (or without the fallback in delete-list.js / printer-certificate.js) the tests are red.
// Run: node --test tests/unit/e2-data-files-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { E2_FILES } from '../../layerholm/lib/core/data-names.js';
import { createDeleteList, deleteListRead, DELETE_LIST_FILE } from '../../layerholm/lib/db/delete-list.js';
import { certificateFolderSet, certificateForgotten } from '../../layerholm/lib/printers/printer-certificate.js';
import { DatabaseSync } from 'node:sqlite';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';

/** Swallows log output in tests. */
const quiet = () => {};
/** @param {string} p @returns {string} new temporary folder */
const tmp = (p) => tempDir(`lh-e2-${p}-`);
const ENTRY = { art: 'gast', id: 7, name_pruefwert: 'abc' };

test('Löschliste: gibt es nur die alte Datei, wird sie gelesen und beim Schreiben unter den neuen Namen verschoben', () => {
  const d = tmp('list');
  fs.writeFileSync(path.join(d, 'loeschliste.json'), JSON.stringify([ENTRY]));
  assert.deepEqual(deleteListRead(d).map((e) => e.id), [7], 'alte Datei gelesen');
  const db = /** @type {any} */ (new DatabaseSync(':memory:'));
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const list = createDeleteList({ db, DATA_DIR: d, transaction: (/** @type {() => void} */ fn) => fn(), deleteGuestData: quiet });
  list.rememberGuest(8, 'Paul');
  assert.deepEqual(deleteListRead(d).map((e) => e.id).sort(), [7, 8], 'nichts verloren');
  assert.ok(fs.existsSync(path.join(d, DELETE_LIST_FILE)), 'neue Datei geschrieben');
  assert.equal(fs.existsSync(path.join(d, 'loeschliste.json')), false, 'keine zweite Liste bleibt liegen');
  db.close();
});

test('Drucker-Zertifikate: gibt es nur die alte Datei, bleiben ihre Einträge erhalten und wandern in die neue', () => {
  const d = tmp('cert');
  fs.writeFileSync(path.join(d, 'drucker-zertifikate.json'), JSON.stringify({ '10.0.0.1:8883': { fp: 'AA', at: 'x' }, '10.0.0.2:8883': { fp: 'BB', at: 'x' } }));
  certificateFolderSet(d);
  certificateForgotten('10.0.0.1');
  const now = JSON.parse(fs.readFileSync(path.join(d, 'printer-certificates.json'), 'utf8'));
  assert.deepEqual(Object.keys(now), ['10.0.0.2'], 'der andere Abdruck (TOFU) blieb gemerkt');
  assert.equal(fs.existsSync(path.join(d, 'drucker-zertifikate.json')), false);
  certificateFolderSet('');
});

