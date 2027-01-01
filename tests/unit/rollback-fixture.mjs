// Shared by the way-back tests ('install-rollback', 'windows-rollback'): data folder of a running version and two program folders.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { MARK_NEW, MARK_OLD } from '../legacy/german-data.mjs';

export const APP_SRC = path.join(import.meta.dirname, '..', '..', 'layerholm');
/** Marker the way back looks for in the previous version */
const MARKER = path.join('lib', 'db', 'names-migration.js');

/**
 * Database of the current version in the data folder, and the folder printfiles with one file.
 * @param {string} data data folder (exists)
 * @returns {string} path of the database
 */
export function dataNow(data) {
  const live = path.join(data, 'layerholm.db');
  const db = new DatabaseSync(live);
  setupSchema(/** @type {any} */ (db)); db.close();
  fs.mkdirSync(path.join(data, 'printfiles')); fs.writeFileSync(path.join(data, 'printfiles', 'x.txt'), 'x');
  return live;
}

/**
 * New version (real lib) in one folder, previous version in another. A previous version since v2026.12.26 carries the marker file.
 * @param {string} app folder of the new version
 * @param {string} previous folder of the previous version
 * @param {boolean} [since26] previous version is v2026.12.26 or later; false: one from before the beta (no marker)
 * @returns {void}
 */
export function versionFolders(app, previous, since26 = true) {
  for (const d of ['lib', 'shared', 'legacy']) fs.cpSync(path.join(APP_SRC, d), path.join(app, d), { recursive: true });
  fs.copyFileSync(path.join(APP_SRC, 'package.json'), path.join(app, 'package.json'));
  fs.mkdirSync(path.join(previous, 'lib', 'db'), { recursive: true });
  for (const [dir, mark] of [[app, MARK_NEW], [previous, MARK_OLD]]) {
    fs.writeFileSync(path.join(dir, 'server.js'), `// ${mark}\n`); fs.writeFileSync(path.join(dir, 'VERSION'), mark);
  }
  if (!since26) return;
  fs.copyFileSync(path.join(APP_SRC, MARKER), path.join(previous, MARKER));
}
