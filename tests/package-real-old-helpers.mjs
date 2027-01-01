// Shared by the tests against a REAL previous version that write and read packages (K1 package-kind, B3 package head): a data folder with a photo, a
// receipt and a database with the tables a backup needs, the nightly backup of one version, and "put a package back" with the importer of a version.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { backupDependencies, settingsImStorage } from './backup-stub.mjs';
import { extractCommit } from './legacy/old-commit.mjs';

/** Error with a status like the HttpError of the app. */
export class Refusal extends Error {
  /** @param {number} status @param {string} text */
  constructor(status, text) { super(text); this.status = status; }
}
/**
 * A data folder with a photo, a receipt and a database that has the tables a backup needs.
 * @param {string} root folder for all data folders of the test
 * @param {string} name folder name
 * @returns {{ D: string, B: string, db: DatabaseSync }}
 */
export function dataFolder(root, name) {
  const D = path.join(root, name), B = path.join(D, 'backups');
  for (const sub of ['backups', 'photos', 'clips', 'purchase-receipts']) fs.mkdirSync(path.join(D, sub), { recursive: true });
  fs.writeFileSync(path.join(D, 'photos', 'f1.jpg'), 'x'.repeat(1000));
  fs.writeFileSync(path.join(D, 'purchase-receipts', 'k1.pdf'), 'receipt');
  const db = new DatabaseSync(path.join(D, 'layerholm.db'));
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE spools (id INTEGER); CREATE TABLE users (id INTEGER); PRAGMA user_version = 23');
  db.prepare('INSERT INTO settings VALUES (?, ?)').run('device_id', JSON.stringify('aaaabbbbccccdddd'));
  return { D, B, db };
}
/**
 * Write a night package and (the first run after an update writes one) a media package with the nightly backup of one version.
 * @param {(deps: any) => any} make createBackup of the version
 * @param {string} root folder for all data folders of the test
 * @param {string} name folder name
 * @returns {Promise<{ D: string, B: string, night: string, media: string }>}
 */
export async function packagesOf(make, root, name) {
  const { D, B, db } = dataFolder(root, name);
  const { getSettings } = settingsImStorage(db);
  const day = '2026-12-16';
  /** VACUUM INTO a file (the backup module takes the copy of the database this way). @param {string} file @returns {Promise<void>} */
  async function vacuumInto(file) { db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); }
  const backup = make(backupDependencies({ db, DATA_DIR: D, BACKUP_DIR: B, getSettings, today: () => day, vacuumInto }));
  const night = path.join(B, `layerholm-${day}.tar`);
  await backup.buildNightly(night);
  db.close();
  return { D, B, night, media: path.join(B, `layerholm-media-${day}.tar`) };
}
/**
 * Put a package back with the importer of a version; the database restore is counted, not run.
 * @param {{ createPackageImport: (deps: any) => any }} module package module of the version
 * @param {string} file package
 * @param {{ D: string }} where data folder the package is put into
 * @returns {Promise<{ answer: any, error: string, restored: number, photo: boolean, receipt: boolean }>}
 */
export async function putBack(module, file, where) {
  const db = new DatabaseSync(path.join(where.D, 'layerholm.db'), { readOnly: true });
  let restored = 0;
  /** Counts the database restore instead of running it. @returns {{ tables: number }} */
  function restoreBackup() { restored++; return { tables: 1 }; }
  fs.rmSync(path.join(where.D, 'photos', 'f1.jpg'), { force: true });
  fs.rmSync(path.join(where.D, 'purchase-receipts', 'k1.pdf'), { force: true });
  const importer = module.createPackageImport({ db, DATA_DIR: where.D, HttpError: Refusal, trash: { restoreBackup }, today: () => '2026-12-16' });
  /** @type {any} */ let answer = null;
  let error = '';
  try { answer = await importer.importFile(file); } catch (e) { error = /** @type {Error} */ (e).message; }
  db.close();
  return { answer, error, restored, photo: fs.existsSync(path.join(where.D, 'photos', 'f1.jpg')), receipt: fs.existsSync(path.join(where.D, 'purchase-receipts', 'k1.pdf')) };
}
/**
 * The backup and package modules of a REAL previous version (layerholm/ of a git commit, extracted with git archive).
 * @param {string} commit commit of the previous version
 * @returns {Promise<{ oldBackup: any, oldPackage: any } | null>} null without git or without the commit
 */
export async function realOldModules(commit) {
  const prev = extractCommit(commit, ['layerholm', 'server.js']);
  if (!prev) return null;
  /** Module of the previous version. @param {string} file path below lib/ @returns {Promise<any>} */
  const load = (file) => import(pathToFileURL(path.join(prev, 'layerholm', 'lib', file)).href);
  return { oldBackup: await load('backup/backup.js'), oldPackage: await load('core/package-info.js') };
}
