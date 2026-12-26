// Shared by the way-back tests ('install-rueckweg', 'windows-rollback'): data folder in the state after an update that migrated the names.
import { OLD_ENC, OLD_GUESTS_TABLE, MARK_NEW, MARK_OLD } from '../legacy/german-data.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { namesMigrate, NAMES_VERSION } from '../../layerholm/lib/db/names-migration.js';
import { beforeUpdateTryEncrypted } from '../../layerholm/lib/core/package-info.js';
import { keyCreate } from '../../layerholm/lib/auth/encryption.js';

export const APP_SRC = path.join(import.meta.dirname, '..', '..', 'layerholm');
export const PASSWORD = 'ein-langes-Testpasswort';
const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');

/**
 * Old-names database in the data folder, copy from before the update (with .namen note), then migrated; folder printfiles with one file.
 * @param {string} data data folder (exists)
 * @param {boolean} encrypted backup encryption on
 * @returns {Promise<string>} path of the live database
 */
export async function dataAfterUpdate(data, encrypted) {
  const live = path.join(data, 'layerholm.db');
  fs.copyFileSync(FIXTURE, live);
  const db = new DatabaseSync(live);
  if (encrypted) {
    const value = JSON.stringify({ [OLD_ENC.on]: true, [OLD_ENC.key]: await keyCreate(PASSWORD) });
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(OLD_ENC.setting, value);
  }
  await beforeUpdateTryEncrypted(db, path.join(data, 'backups'), () => '2026-12-15', 'V-alt', { names: true });
  namesMigrate(db); db.close();
  fs.mkdirSync(path.join(data, 'printfiles')); fs.writeFileSync(path.join(data, 'printfiles', 'x.txt'), 'x');
  return live;
}

/**
 * New version (real lib) in one folder, previous version (marker files only) in another; the previous one knows the new names or not.
 * @param {string} app folder of the new version
 * @param {string} previous folder of the previous version
 * @param {boolean|number} previousKnows previous version has lib/db/names-migration.js; a number is its NAMES_VERSION (true = 2: knows the English values too)
 * @returns {void}
 */
export function versionFolders(app, previous, previousKnows) {
  for (const d of ['lib', 'shared', 'legacy']) fs.cpSync(path.join(APP_SRC, d), path.join(app, d), { recursive: true });
  fs.copyFileSync(path.join(APP_SRC, 'package.json'), path.join(app, 'package.json'));
  fs.mkdirSync(path.join(previous, 'lib', 'db'), { recursive: true });
  for (const [dir, mark] of [[app, MARK_NEW], [previous, MARK_OLD]]) {
    fs.writeFileSync(path.join(dir, 'server.js'), `// ${mark}\n`); fs.writeFileSync(path.join(dir, 'VERSION'), mark);
  }
  const known = previousKnows === true ? NAMES_VERSION : previousKnows;
  if (!previousKnows) return;
  fs.writeFileSync(path.join(previous, 'lib', 'db', 'names-migration.js'), `export const NAMES_VERSION = ${known};\n`);
  // a version with the names step knows the names in the data folder too
  fs.mkdirSync(path.join(previous, 'lib', 'core', 'legacy'), { recursive: true });
  for (const file of [['core', 'data-names.js'], ['core', 'legacy', 'data-files.json']]) fs.copyFileSync(path.join(APP_SRC, 'lib', ...file), path.join(previous, 'lib', ...file));
}

/**
 * Version, gateway guests table (old name) and backup encryption key of a database.
 * @param {string} file database file
 * @returns {{ version: number, guests: boolean, encryptionKey: boolean }}
 */
export function look(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  /** @param {string} sql query @returns {boolean} at least one row */
  const has = (sql) => !!db.prepare(sql).get();
  try {
    return { version: Number(db.prepare('PRAGMA user_version').get().user_version), guests: has(`SELECT 1 FROM sqlite_master WHERE name = '${OLD_GUESTS_TABLE}'`),
      encryptionKey: has(`SELECT 1 FROM settings WHERE key = '${OLD_ENC.setting}'`) };
  } finally { db.close(); }
}

/**
 * Rows with English values on top of dataAfterUpdate (what the new version wrote after the update): a workshop user, a view user, an opened spool.
 * @param {string} file live database
 * @returns {void}
 */
export function addEnglishRows(file) {
  const db = new DatabaseSync(file);
  db.exec("INSERT INTO users (name, pass, role) VALUES ('Workshop Willi', 'x', 'workshop'), ('View Anna', 'x', 'view')");
  const need = db.prepare('PRAGMA table_info(spools)').all().filter((c) => c.notnull && c.dflt_value === null && !c.pk).map((c) => c.name);
  db.prepare(`INSERT INTO spools (${[...need, 'status'].join(', ')}) VALUES (${[...need, 'status'].map(() => '?').join(', ')})`).run(...need.map(() => 'x'), 'opened');
  db.close();
}

/**
 * Roles, spool states and user_version of a database (to see which words it holds).
 * @param {string} file database file
 * @returns {{ roles: string[], spools: string[], version: number }}
 */
export function words(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    /** @param {string} sql query @returns {string[]} first column as text */
    const column = (sql) => {
      const rows = db.prepare(sql).all();
      return rows.map((r) => String(Object.values(r)[0]));
    };
    return { roles: column('SELECT role FROM users ORDER BY id'), spools: column('SELECT status FROM spools ORDER BY id'),
      version: Number(db.prepare('PRAGMA user_version').get().user_version) };
  } finally { db.close(); }
}
