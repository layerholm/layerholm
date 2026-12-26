// Old names of the model library, read from the legacy tables (layerholm/legacy/aliases-p*.tsv), never written in code.
import { writeWholeAsync } from '../core/write-failure.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyAliases } from '../../shared/legacy-files.js';
import { OLD_FOLDERS } from '../core/data-names.js';

const LEGACY_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'legacy');
/** @type {ReturnType<typeof legacyAliases>|null} */
let table = null;

/** Old name of a data folder. @param {string} name current name @returns {string|undefined} */
const legacyFolder = (name) => Object.entries(OLD_FOLDERS).find(([, to]) => to === name)?.[0];

/**
 * Old names for a current name of one alias kind (e.g. an old file name in a model folder).
 * @param {string} kind alias kind (`file`, `json-key`)
 * @param {string} name current name
 * @returns {string[]}
 */
export function legacyNamesOf(kind, name) {
  table ??= legacyAliases(LEGACY_DIR);
  return table.filter((a) => a.kind === kind && a.name === name).map((a) => a.old);
}

/**
 * Path of a file in a model folder: the current name, or an old name when only that one exists.
 * @param {string} dir model folder
 * @param {string} name current file name
 * @returns {string}
 */
export function fileWithFallback(dir, name) {
  const current = path.join(dir, name);
  if (fs.existsSync(current)) return current;
  return legacyNamesOf('file', name).map((old) => path.join(dir, old)).find((p) => fs.existsSync(p)) ?? current;
}

/**
 * Delete the old-named copies of a file after the current one was written, so a stale copy never wins.
 * @param {string} dir model folder
 * @param {string} name current file name
 * @returns {void}
 */
export function dropOldFiles(dir, name) {
  for (const old of legacyNamesOf('file', name)) fs.rmSync(path.join(dir, old), { force: true });
}

/**
 * Write a file in a model folder (asynchronously) and delete its old-named copies.
 * @param {string} dir model folder
 * @param {string} name current file name
 * @param {Buffer} data content
 * @returns {Promise<void>}
 */
export async function writeFileDropOld(dir, name, data) {
  await writeWholeAsync(path.join(dir, name), data);
  dropOldFiles(dir, name);
}

/**
 * Rename a file in a model folder, unless the folder lacks it or the target name is taken.
 * @param {string} dir model folder
 * @param {string} from present name
 * @param {string} to new name
 * @returns {boolean} true if it was renamed
 */
function renameIfFree(dir, from, to) {
  if (!fs.existsSync(path.join(dir, from)) || fs.existsSync(path.join(dir, to))) return false;
  fs.renameSync(path.join(dir, from), path.join(dir, to));
  return true;
}

/**
 * Way back to a previous version: thumbnails get their old file name again, unless that version knows the current one (its
 * library-models.js names it). The library folder may carry either name, and LIBRARY_DIR may point elsewhere.
 * @param {string} dataDir data folder
 * @param {string} previousDir folder of the previous version ('' = it knows no current name)
 * @param {(line: string) => void} [log] output
 * @returns {number} renamed thumbnails
 */
export function previewsBack(dataDir, previousDir, log = console.log) {
  const current = 'preview.png', [old] = legacyNamesOf('file', current);
  let source = '';
  try { if (previousDir) source = fs.readFileSync(path.join(previousDir, 'lib', 'library', 'library-models.js'), 'utf8'); } catch { /* it has no library */ }
  if (!old || source.includes(current)) return 0;
  const folders = [process.env.LIBRARY_DIR, ...['library', legacyFolder('library')].map((n) => n && path.join(dataDir, n))];
  const present = [...new Set(folders)].filter((f) => f && fs.existsSync(f));
  const count = present.reduce((n, folder) => n + fs.readdirSync(/** @type {string} */ (folder)).filter((m) => renameIfFree(path.join(String(folder), m), current, old)).length, 0);
  if (count) log(`Bibliothek: ${count} Vorschaubilder heißen wieder wie in der vorigen Fassung.`);
  return count;
}
