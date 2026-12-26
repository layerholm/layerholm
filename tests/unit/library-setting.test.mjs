// Unit test: settings of the library (lib/library/library.js libraryContext, test run 9, J9-09). Unreadable JSON counts as "not
// set" (storage in the data folder), a database error is reported instead; before, a catch swallowed both silently.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { libraryContext } from '../../layerholm/lib/library/library.js';

/**
 * Database dummy: every query returns the same row or throws.
 * @param {() => any} get
 * @returns {any}
 */
const db = (get) => ({ prepare: () => ({ get, run: get, all: () => [] }) });
const DATA_DIR = path.join('x', 'data');

test('J9-09: unlesbare Einstellung lib_dir → Ablage im Datenordner', () => {
  const old = process.env.LIBRARY_DIR;
  delete process.env.LIBRARY_DIR;
  try {
    const ctx = libraryContext(/** @type {any} */ ({ db: db(() => ({ value: '{kaputt' })), DATA_DIR, PRINTFILES_DIR: 'p', HttpError: Error, storage: {} }));
    assert.equal(ctx.store.dir, path.join(DATA_DIR, 'library'));
  } finally { if (old !== undefined) process.env.LIBRARY_DIR = old; }
});

test('J9-09: Datenbankfehler beim Lesen wird gemeldet, nicht zu „fehlt“', () => {
  /** The database reports an error. @returns {never} */
  const broken = () => { throw new Error('database disk image is malformed'); };
  assert.throws(() => libraryContext(/** @type {any} */ ({ db: db(broken), DATA_DIR, PRINTFILES_DIR: 'p', HttpError: Error, storage: {} })), /malformed/);
});
