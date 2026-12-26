// Names in the data folder (R32 stage 2): subfolders and single files have English names. Old installations and old backups
// still carry the German ones. At start dataFoldersMigrate renames them (only if the new name is missing); when an old package is restored,
// dataNameNew maps the old names to the new ones (lib/core/package-info.js).
import fs from 'node:fs';
import path from 'node:path';

/** Old names as data: lib/core/legacy/data-files.json */
const NAMES = JSON.parse(fs.readFileSync(new URL('./legacy/data-files.json', import.meta.url), 'utf8'));
/** Subfolders of the data folder: old name → new name (docker-entrypoint.sh renames the gateway folder under Docker, it belongs to the gateway user) */
export const OLD_FOLDERS = NAMES.folders;
/**
 * Files renamed on 16.12.2026 (E2 rest), after a previous release already had the English folder names.
 */
export const E2_FILES = NAMES.e2Files;
/**
 * Files that backup_pre still writes under the old name next to the new one (old name → new name), so that an older add-on version
 * does not start empty after a restore. Both exist on purpose: no warning at start, no "both" in namesBoth.
 * May go one version after the beta (then drop "dualCopies" from legacy/data-files.json and the old-name write in lib/backup/ha-backup.js).
 */
export const DUAL_COPIES = NAMES.dualCopies;
/** Key copy for the guest gateway: old name → new name. Both files exist on purpose (the installers keep the old one for a previous version) */
export const KEY_COPY = NAMES.keyCopy;
/** Single files in the data folder: old name → new name */
export const OLD_FILES = { ...NAMES.files, ...E2_FILES };
/** Folders that docker-entrypoint.sh renames, not dataFoldersMigrate (it belongs to the gateway user); a test compares this table with the entrypoint */
export const ENTRYPOINT_FOLDERS = NAMES.entrypointFolders;
const ALL = { ...OLD_FOLDERS, ...OLD_FILES };

/**
 * New name for an old one (or for a new one: it stays).
 * @param {string} name folder or file name in the data folder
 * @returns {string} new name
 */
export const dataNameNew = (name) => (Object.hasOwn(ALL, name) ? ALL[/** @type {keyof typeof ALL} */ (name)] : name);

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
 * Remove an empty, real folder. Empty means: no file, no link; empty subfolders (which the Docker start script and installers
 * create beforehand) do not count. A mount point cannot be removed and stays.
 * @param {string} p path
 * @returns {boolean} true if it was removed
 */
function emptyDirRemove(p) {
  try { if (!onlyEmptyDirs(p)) return false; fs.rmSync(p, { recursive: true }); return true; } catch { return false; /* mount point or foreign owner: stays */ }
}

/**
 * Rename; if that fails (mounted folder), a link from the new to the old name keeps the data usable.
 * @param {string} oldPath old path
 * @param {string} newPath new path
 * @param {boolean} isDir is it a folder (only then the link is the fallback)
 * @param {(line: string) => void} log log
 * @returns {'moved'|'linked'|'failed'}
 */
function renameOrLink(oldPath, newPath, isDir, log) {
  const [from, to] = [path.basename(oldPath), path.basename(newPath)];
  try {
    fs.renameSync(oldPath, newPath);
    log(`Datenordner: „${from}“ heißt jetzt „${to}“.`);
    return 'moved';
  } catch (e) {
    if (!isDir) { log(`WARNUNG: „${from}“ lässt sich nicht in „${to}“ umbenennen (${/** @type {Error} */ (e).message}). Die App legt „${to}“ neu an.`); return 'failed'; }
    try {
      fs.symlinkSync(oldPath, newPath, 'junction');
      log(`Hinweis: „${from}“ lässt sich nicht umbenennen (eingehängt?). „${to}“ zeigt darauf, die Daten bleiben nutzbar. Hänge den Ordner künftig als „${to}“ ein.`);
      return 'linked';
    } catch (e2) {
      log(`WARNUNG: „${from}“ lässt sich weder umbenennen noch verknüpfen (${/** @type {Error} */ (e2).message}). Die Daten liegen unverändert dort;`
        + ` hänge den Ordner als „${to}“ ein.`);
      return 'failed';
    }
  }
}

/**
 * Run one rename if the new name is missing. If both are there, everything stays and the log says so loudly (except dual copies: both on purpose).
 * @param {string} dir data folder
 * @param {string} from old name
 * @param {string} to new name
 * @param {(line: string) => void} log log
 * @returns {'moved'|'linked'|'both'|'none'|'failed'}
 */
function renameOne(dir, from, to, log) {
  const oldPath = path.join(dir, from), newPath = path.join(dir, to), oldStat = lstat(oldPath);
  if (!oldStat) return 'none';
  if (oldStat.isDirectory()) emptyDirRemove(newPath); // an installer or Docker created the new folder empty beforehand: it gives way to the old one
  if (lstat(newPath)) {
    if (Object.hasOwn(DUAL_COPIES, from)) return 'none'; // written under both names on purpose (backup_pre): the new one counts
    log(`WARNUNG: Im Datenordner liegen „${from}“ und „${to}“ beide. Es gilt „${to}“; „${from}“ bleibt unberührt stehen und wird nicht gemischt. `
      + `Prüfe von Hand, ob in „${from}“ noch etwas fehlt.`);
    return 'both';
  }
  return renameOrLink(oldPath, newPath, oldStat.isDirectory(), log);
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
 * Switch old names in the data folder to the new ones. Runs at every start, is idempotent and changes nothing if nothing old is there.
 * Default paths in the environment variables PRINTFILES_DIR and LIBRARY_DIR (pointing to the old folder names) follow.
 * @param {string} dataDir data folder
 * @param {{ log?: (line: string) => void, env?: Record<string, string|undefined> }} [options] log and environment (tests)
 * @returns {Record<string, string>} result per old name (only what was there)
 */
export function dataFoldersMigrate(dataDir, { log = console.log, env = process.env } = {}) {
  /** @type {Record<string, string>} */
  const result = {};
  for (const [from, to] of Object.entries(ALL)) {
    const r = renameOne(dataDir, from, to, log);
    if (r !== 'none') result[from] = r;
  }
  for (const [key, from] of Object.entries(NAMES.envFolders)) {
    const value = env[key];
    if (value && path.resolve(value) === path.resolve(dataDir, from) && !/both|failed/.test(result[from] ?? '')) {
      env[key] = path.join(dataDir, dataNameNew(from));
      log(`Umgebung: ${key} zeigte auf „${from}“ und zeigt jetzt auf „${dataNameNew(from)}“.`);
    }
  }
  return result;
}

/**
 * Put one name back (new → old) for the way back to the previous version. A link from the new to the old name (fallback of renameOrLink)
 * is simply removed. If both are there with content, everything stays and the log says so. Dual copies: the new one replaces the old one.
 * @param {string} dir data folder
 * @param {string} from old name
 * @param {string} to new name
 * @param {(line: string) => void} log log
 * @returns {'moved'|'unlinked'|'both'|'none'}
 */
function backOne(dir, from, to, log) {
  const oldPath = path.join(dir, from), newPath = path.join(dir, to), now = lstat(newPath);
  if (!now) return 'none';
  if (now.isSymbolicLink()) { fs.unlinkSync(newPath); log(`Datenordner: Verknüpfung „${to}“ entfernt, „${from}“ gilt wieder.`); return 'unlinked'; }
  if (Object.hasOwn(DUAL_COPIES, from) && lstat(oldPath)?.isFile()) fs.rmSync(oldPath); // both written on purpose: the new, newer one wins
  if (lstat(oldPath)?.isDirectory()) emptyDirRemove(oldPath); // the previous version created it empty beforehand
  if (lstat(oldPath)) { log(`WARNUNG: „${from}“ und „${to}“ liegen beide da; „${to}“ bleibt stehen. Prüfe von Hand, ob in „${to}“ etwas fehlt.`); return 'both'; }
  fs.renameSync(newPath, oldPath);
  log(`Datenordner: „${to}“ heißt wieder „${from}“.`);
  return 'moved';
}

/**
 * Which new names does a previous version not know (subfolders and files of the data folder)? Decided by its own data-names.js: the new name
 * is not in the source (or there is no such file). Like previousNamesVersion this rests on what that version can do, not on its version text.
 * @param {string} previousDir folder of the previous version
 * @returns {string[]} old names whose new name the previous version does not know
 */
export function filesUnknownTo(previousDir) {
  let source = '';
  // the names stand in data-names.js of an older version, in its table legacy/data-files.json since the names moved into data
  for (const file of ['data-names.js', path.join('legacy', 'data-files.json')]) {
    try { source += fs.readFileSync(path.join(previousDir, 'lib', 'core', file), 'utf8'); } catch { /* no such file: it knows none */ }
  }
  return Object.entries(ALL).filter(([, to]) => !source.includes(`'${to}'`) && !source.includes(`"${to}"`)).map(([from]) => from);
}

/**
 * Put new names in the data folder back to the old ones (only for the way back, install.sh --rollback). Counterpart of dataFoldersMigrate,
 * a separate function so that its rules stay untouched.
 * @param {string} dataDir data folder
 * @param {{ log?: (line: string) => void, only?: string[] }} [options] log; only: put back only these old names
 * @returns {Record<string, string>} result per old name (only what was there)
 */
export function dataFoldersBack(dataDir, { log = console.log, only } = {}) {
  /** @type {Record<string, string>} */
  const result = {};
  for (const [from, to] of Object.entries(ALL)) {
    if (only && !only.includes(from)) continue;
    const r = backOne(dataDir, from, to, log);
    if (r !== 'none') result[from] = r;
  }
  return result;
}
