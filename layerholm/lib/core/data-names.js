// Names in the data folder: subfolders and single files have English names. v2026.12.26 to v2026.12.29 rename the German ones at start; this version
// only knows them to warn when both lie there, to follow an old path in PRINTFILES_DIR or LIBRARY_DIR and to recognise an old package.
import fs from 'node:fs';
import path from 'node:path';

/** Old names as data: lib/core/legacy/data-files.json */
const NAMES = JSON.parse(fs.readFileSync(new URL('./legacy/data-files.json', import.meta.url), 'utf8'));
/** Subfolders of the data folder: old name → new name */
export const OLD_FOLDERS = NAMES.folders;
/**
 * Files renamed on 16.12.2026 (E2 rest), after a previous release already had the English folder names.
 */
export const E2_FILES = NAMES.e2Files;
/**
 * Files that v2026.12.29 writes under the old name next to the new one (old name → new name): no warning about both.
 */
export const DUAL_COPIES = NAMES.dualCopies;
/** Key copy for the guest gateway: old name → new name. Both files exist on purpose (the installers keep the old one for a previous version) */
export const KEY_COPY = NAMES.keyCopy;
/** Single files in the data folder: old name → new name */
export const OLD_FILES = { ...NAMES.files, ...E2_FILES };
/** Folders that docker-entrypoint.sh renames (they belong to the gateway user); a test compares this table with the entrypoint */
export const ENTRYPOINT_FOLDERS = NAMES.entrypointFolders;
const ALL = { ...OLD_FOLDERS, ...OLD_FILES };

/**
 * Is it a folder or file name in the data folder from before the beta? Database copies do not count: their user_version tells.
 * @param {string} name first part of a path in a package
 * @returns {boolean}
 */
export const isOldDataName = (name) => Object.hasOwn(ALL, name) && !name.endsWith('.db');

/** @param {string} p path @returns {fs.Stats|undefined} details without following the link; undefined if the path does not exist */
const lstat = (p) => fs.lstatSync(p, { throwIfNoEntry: false });

/**
 * Does the path consist only of folders without any file (nested too)? A link or a file counts as content.
 * @param {string} p path
 * @returns {boolean} true for a real folder that holds no file and no link (empty subfolders are allowed); throws if a folder is unreadable
 */
export function onlyEmptyDirs(p) {
  if (!lstat(p)?.isDirectory()) return false;
  return fs.readdirSync(p).every((n) => onlyEmptyDirs(path.join(p, n)));
}

/**
 * Old entry without content? A folder with only empty subfolders does not matter; a file or an unreadable folder does.
 * @param {string} p path
 * @param {fs.Stats} st details of the path
 * @returns {boolean} true if nothing is in it
 */
function leftoverEmpty(p, st) {
  if (!st.isDirectory()) return false;
  try { return onlyEmptyDirs(p); } catch { return false; /* unreadable: better warn than stay silent */ }
}

/**
 * Which old names still sit next to the new one? (Rollback without restoring, Docker with both folders.) The app only uses the new name;
 * what is in the old one, backup, cleanup and deletion no longer know. An empty old folder, a link from the new to the old name and the dual copies do not count.
 * @param {string} dataDir data folder
 * @returns {{ from: string, to: string }[]} pairs old/new, empty if all is clean
 */
export function namesBoth(dataDir) {
  return Object.entries({ ...ALL, ...ENTRYPOINT_FOLDERS }).flatMap(([from, to]) => {
    const [oldPath, oldStat, newStat] = [path.join(dataDir, from), lstat(path.join(dataDir, from)), lstat(path.join(dataDir, to))];
    const harmless = Object.hasOwn(DUAL_COPIES, from) || !oldStat || !newStat || oldStat.isSymbolicLink() || newStat.isSymbolicLink() || leftoverEmpty(oldPath, oldStat);
    return harmless ? [] : [{ from, to }];
  });
}

/**
 * PRINTFILES_DIR and LIBRARY_DIR may still name a folder by its old name. It follows to the new one when the old folder is gone or the new one is
 * only a link to it (a mounted folder that could not be renamed).
 * @param {string} dataDir data folder
 * @param {{ log?: (line: string) => void, env?: Record<string, string|undefined> }} [options] log and environment (tests)
 * @returns {void}
 */
export function envFoldersFollow(dataDir, { log = console.log, env = process.env } = {}) {
  for (const [key, from] of Object.entries(NAMES.envFolders)) {
    const value = env[key], to = ALL[/** @type {keyof typeof ALL} */ (from)];
    if (!value || path.resolve(value) !== path.resolve(dataDir, from) || (lstat(value) && !lstat(path.join(dataDir, to))?.isSymbolicLink())) continue;
    env[key] = path.join(dataDir, to);
    log(`Umgebung: ${key} zeigte auf „${from}“ und zeigt jetzt auf „${to}“.`);
  }
}
