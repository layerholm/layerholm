// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Way back of the files the data folder got new names for (lib/db/files-back.js): every path of lib/db/names-rollback.js calls it, it keeps what the
// previous version knows, and it follows the column of the photo of a finished print under its old name too (values-back renames it first).
// The real previous version: tests/rollback-files-real-old-test.mjs.
// Run: node --test tests/unit/files-back-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { newFilesBack } from '../../layerholm/lib/db/files-back.js';
import { main } from '../../layerholm/lib/db/names-rollback.js';
import { namesMigrate, NAMES_VERSION } from '../../layerholm/lib/db/names-migration.js';
import { beforeUpdateTryEncrypted } from '../../layerholm/lib/core/package-info.js';
import { tempDir } from '../../tools/temp-run.mjs';

const APP = path.join(import.meta.dirname, '..', '..', 'layerholm');
const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');

/** Discard the log line. @returns {void} */
function quiet() { /* no log in the test */ }

/** A photo and a left-over temporary copy of this version. @param {string} dataDir */
function newFiles(dataDir) {
  fs.mkdirSync(path.join(dataDir, 'wish-photos'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'wish-photos', '7-done.png'), 'photo');
  fs.writeFileSync(path.join(dataDir, '.net-00ff.tmp'), 'copy');
}
/** @param {string} dataDir @param {string} [folder] of the photos @returns {string} what is left of them */
const state = (dataDir, folder = 'wish-photos') => [...fs.readdirSync(path.join(dataDir, folder)), ...fs.readdirSync(dataDir).filter((f) => f.endsWith('.tmp'))].join();

/** A previous version that knows the database names, and the files only if told so. @param {boolean} files */
function previous(files) {
  const dir = tempDir('lh-fb-prev-');
  /** @param {string} rel @param {string} text */
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  put('lib/db/names-migration.js', `export const NAMES_VERSION = ${NAMES_VERSION};\n`);
  // it knows the names of the folders in the data folder, as the real previous version does
  for (const rel of ['lib/core/data-names.js', 'lib/core/legacy/data-files.json']) put(rel, fs.readFileSync(path.join(APP, rel), 'utf8'));
  if (files) {
    put('lib/guests/wish-photo.js', 'const name = `${id}-done.${ext}`;');
    put('lib/backup/network-target.js', 'const tmp = `.net-${x}.tmp`;');
  }
  return dir;
}

/** A data folder after the update: the old state with its copy from before the switch. */
async function updated() {
  const dataDir = tempDir('lh-fb-');
  fs.copyFileSync(FIXTURE, path.join(dataDir, 'layerholm.db'));
  const database = new DatabaseSync(path.join(dataDir, 'layerholm.db'));
  const copied = await beforeUpdateTryEncrypted(database, path.join(dataDir, 'backups'), () => '2026-12-20', 'V-before', { names: true });
  assert.ok(copied, 'copy before the switch');
  namesMigrate(database);
  database.close();
  return { dataDir, previousDir: tempDir('lh-fb-old-') };
}

test('nothing to restore (--yes): the files the previous version does not know go back, --check changes nothing', async () => {
  const dataDir = tempDir('lh-fb-'), args = ['--data', dataDir, '--previous', previous(false)];
  newFiles(dataDir);
  assert.equal(await main([...args, '--check']), 3);
  assert.equal(state(dataDir), '7-done.png,.net-00ff.tmp');
  assert.equal(await main([...args, '--yes']), 0);
  assert.equal(state(dataDir), '7-fertig.png');
});

test('a previous version that knows the new names keeps both files', async () => {
  const dataDir = tempDir('lh-fb-');
  newFiles(dataDir);
  assert.equal(await main(['--data', dataDir, '--previous', previous(true), '--yes']), 0);
  assert.equal(state(dataDir), '7-done.png,.net-00ff.tmp');
});

test('restoring the state from before the update: the files go back as well', async () => {
  const { dataDir, previousDir } = await updated();
  newFiles(dataDir);
  assert.equal(await main(['--data', dataDir, '--previous', previousDir, '--yes', '--no-warning']), 0);
  assert.equal(state(dataDir, 'wunsch-fotos'), '7-fertig.png', 'under the old folder name');
});

test('the column under its old name follows as well; a photo without a new name stays', () => {
  const dataDir = tempDir('lh-fb-');
  const db = new DatabaseSync(path.join(dataDir, 'layerholm.db'));
  db.exec("CREATE TABLE wishes (id INTEGER PRIMARY KEY, foto_fertig TEXT); INSERT INTO wishes VALUES (7, '7-done.png'), (8, NULL), (9, 'x-done.png')");
  db.close();
  newFiles(dataDir);
  newFilesBack(dataDir, '', quiet);
  const read = new DatabaseSync(path.join(dataDir, 'layerholm.db'), { readOnly: true });
  assert.deepEqual(read.prepare('SELECT foto_fertig AS f FROM wishes ORDER BY id').all().map((r) => r.f), ['7-fertig.png', null, 'x-done.png']);
  read.close();
});
