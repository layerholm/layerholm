// Model library: own STL, 3MF, OBJ and STEP files with preview image, 3D view, dimensions, tags.
// Files live under <storage location>/<id>/ (default <DATA_DIR>/library). Preview image: from the 3MF (if it has one), otherwise
// the browser renders one once and sends it back. For the 3D view the server delivers the triangles (thinned for very large
// models). This file assembles the parts:
//   library-folders.js (folders) · library-models.js (models) · library-storage.js (storage location, take over, relocate)
//   library-sources.js (linked folders) · library-inbox.js (inbox folders) · library-routes.js (routes)
import fs from 'node:fs';
import path from 'node:path';
import { isOn } from '../core/features.js';
import { detectPlatform, checkFolderPath } from './library-paths.js';
import { createLibraryFolder } from './library-folders.js';
import { createLibraryModels } from './library-models.js';
import { createLibraryStorage } from './library-storage.js';
import { createLibrarySources } from './library-sources.js';
import { createLibraryInbox } from './library-inbox.js';
import { createLibraryRoutes } from './library-routes.js';
import { settingSet } from '../core/setting-save.js';
import { jsonOr } from '../util/util.js';

// Reading meshes lives in lib/library/model-meshes.js; still exported from here so existing imports keep working
export { meshOf, bboxOf, thin, tmfThumb, tmfMeta } from './model-meshes.js';

/** if the library is not in the data folder, this much must stay free there after writing */
const OWN_DIR_RESERVE_BYTES = 300 * 1024 * 1024;

/**
 * @typedef {object} LibraryDeps
 * @property {import('../core/types.js').Db} db
 * @property {string} DATA_DIR data folder
 * @property {string} PRINTFILES_DIR share for print files ("put in share")
 * @property {string} [SHARE_DIR] network drive root (inbox folder "Bibliothek" below it)
 * @property {import('../core/types.js').HttpErrorClass} HttpError
 * @property {(res: import('node:http').ServerResponse, code: number, body: any) => void} send
 * @property {(req: import('node:http').IncomingMessage) => Promise<any>} readBody
 * @property {{ canWrite: (bytes: number, fresh?: boolean) => boolean, setDir?: (key: string, dir: string) => void }} storage
 * @property {(name: string) => string} safeName
 * @property {(name: string, file: string) => any} [statsFor] print statistics for a model
 * @property {(full: string) => any} [slicedPath] ready-sliced version of a 3MF
 * @property {() => any} [getSettings]
 * @property {string|null} [APP_DIR] installation folder (Windows: installation.json)
 */
/**
 * What every library part receives: dependencies (with defaults) and shared helpers.
 * store.dir is the current storage location. It changes on relocation, so all parts read it from here.
 * @typedef {Required<LibraryDeps> & {
 *   store: { dir: string },
 *   dirOf: (id: number) => string,
 *   setting: (key: string) => any,
 *   setSetting: (key: string, value: any) => void,
 *   canWrite: (bytes: number, fresh?: boolean) => boolean,
 *   checkPath: (input: unknown, options?: { write?: boolean }) => string,
 *   platform: string,
 *   libraryOn: () => boolean,
 * }} LibraryContext
 */

/** Create the library tables and add new columns to older databases. @param {import('../core/types.js').Db} db @returns {void} */
function createLibraryTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS models (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, file TEXT NOT NULL, kind TEXT, size INTEGER NOT NULL DEFAULT 0,
    tags TEXT, notes TEXT, source_url TEXT, tris INTEGER, bbox TEXT, thumb INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  // linked folders: the files stay there, the library only reads them in
  db.exec(`CREATE TABLE IF NOT EXISTS lib_sources (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL UNIQUE, folder TEXT, files INTEGER NOT NULL DEFAULT 0,
    last_scan TEXT, last_error TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  const have = db.prepare('PRAGMA table_info(models)').all().map((c) => c.name);
  const newColumns = [['designer', 'TEXT'], ['license', 'TEXT'], ['profile', 'TEXT'], ['mw_profile_id', 'TEXT'], ['folder', 'TEXT'], ['ext_path', 'TEXT'],
    ['src_id', 'INTEGER'], ['ext_mtime', 'REAL']];
  for (const [column, type] of newColumns) if (!have.includes(column)) db.exec(`ALTER TABLE models ADD COLUMN ${column} ${type}`);
  // "is_new": freshly added, not yet viewed/saved (existing models count as viewed)
  if (!have.includes('is_new')) { db.exec('ALTER TABLE models ADD COLUMN is_new INTEGER NOT NULL DEFAULT 1'); db.exec('UPDATE models SET is_new = 0'); }
}

/**
 * Shared helpers: read/write settings, storage location, check space, check paths.
 * Storage location: setting lib_dir (moved in the app) > LIBRARY_DIR (Windows start) > <data folder>/"bibliothek".
 * @param {LibraryDeps} deps
 * @returns {LibraryContext}
 */
export function libraryContext(deps) {
  const { db, DATA_DIR, PRINTFILES_DIR, HttpError, storage } = deps;
  // Defaults apply only to unspecified (undefined) dependencies, as with default values in a parameter
  const defaults = { SHARE_DIR: PRINTFILES_DIR, statsFor: () => null, slicedPath: () => false, getSettings: () => ({}), APP_DIR: null };
  const given = Object.fromEntries(Object.entries(deps).filter(([, value]) => value !== undefined));
  const ctx = /** @type {LibraryContext} */ (/** @type {unknown} */ ({ ...defaults, ...given }));
  /**
   * Read a setting (JSON); null if it is missing or unreadable. A database error is reported, not turned into "missing"
   * (test run 9, J9-09: before, the catch swallowed it too).
   * @param {string} key
   * @returns {any}
   */
  ctx.setting = (key) => {
    const r = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(key));
    return r ? jsonOr(r.value, null) : null;
  };
  ctx.setSetting = (key, value) => { settingSet(db, key, value); };
  ctx.store = { dir: ctx.setting('lib_dir') || process.env.LIBRARY_DIR || path.join(DATA_DIR, 'library') };
  ctx.dirOf = (id) => path.join(ctx.store.dir, String(id));
  ctx.platform = detectPlatform();
  ctx.checkPath = (input, options = {}) => checkFolderPath(input, options, { HttpError, platform: ctx.platform });
  ctx.libraryOn = () => isOn(ctx.getSettings(), 'library');
  ctx.canWrite = (bytes, fresh = false) => canWriteLibrary(ctx, storage, bytes, fresh);
  return ctx;
}

/**
 * Check space: if the library is elsewhere (own storage location), the free space there counts (at least 300 MB reserve).
 * @param {LibraryContext} ctx
 * @param {LibraryDeps['storage']} storage
 * @param {number} bytes
 * @param {boolean} fresh measure the disk anew (an own storage location measures every time anyway)
 * @returns {boolean} true when in doubt (free space cannot be determined)
 */
function canWriteLibrary(ctx, storage, bytes, fresh) {
  if (!process.env.LIBRARY_DIR) return storage.canWrite(bytes, fresh);
  try {
    fs.mkdirSync(ctx.store.dir, { recursive: true });
    const s = fs.statfsSync(ctx.store.dir);
    return s.bavail * s.bsize - (bytes || 0) > OWN_DIR_RESERVE_BYTES;
  } catch { return true; }
}

/**
 * Model library with routes /api/library/…
 * Starts reading linked folders (every 10 minutes) and scanning the inbox folder (every 10 s) when created.
 * @param {LibraryDeps} deps
 * @returns {{ handle: Function, usage: Function, readonly DIR: string, fileOf: (id: number) => ({ full: string, file: string }|null), importFile: Function,
 * removeItem: (id: number) => void, shareName: (file: string) => string }}
 */
export function createLibrary(deps) {
  const ctx = libraryContext(deps);
  const { db, DATA_DIR, storage } = ctx;
  // an own storage location also applies to other parts of the app (storage overview, backup), through the environment
  if (ctx.store.dir !== path.join(DATA_DIR, 'library')) process.env.LIBRARY_DIR = ctx.store.dir;
  try { storage.setDir && storage.setDir('library', ctx.store.dir); } catch { /* storage overview is display only */ }
  createLibraryTables(db);
  const folder = createLibraryFolder(ctx);
  const models = createLibraryModels(ctx, folder);
  const storageJobs = createLibraryStorage(ctx, models);
  const sources = createLibrarySources(ctx, models);
  const inbox = createLibraryInbox(ctx, models);
  const { handle } = createLibraryRoutes(ctx, { models, folder, storageJobs, sources, inbox });
  /** Delete a model with its folder if it is still there (no error if it is missing). @param {number} id @returns {void} */
  const remove = (id) => { if (models.row(id)) models.remove(id); };
  return { handle, usage: models.usage, get DIR() { return ctx.store.dir; }, fileOf: models.fileOf, importFile: models.importFile, removeItem: remove,
    shareName: ctx.safeName };
}
