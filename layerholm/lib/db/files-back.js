// The way back for files the data folder got new names for. A previous version finds, shows and deletes only the names it knows, so what
// this version wrote would stay behind for good (a photo of a finished print, a temporary copy of a backup). Part of lib/db/names-rollback.js
// (install.sh --rollback, rollback-windows.ps1, by hand); the service is stopped then. Each step looks into the previous version itself.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_NAME } from './database-name.js';

/** Names of earlier versions of the photo of a finished print (data) */
const PHOTO = JSON.parse(fs.readFileSync(new URL('../guests/legacy/finished-photo.json', import.meta.url), 'utf8'));
const PHOTO_NOW = /^(\d+)-done\.(jpg|png)$/;
/** Temporary copies of a backup on the way to a network target (lib/backup/network-target.js) */
const NET_TEMP = /^\.net-[0-9a-f]+\.tmp$/;

/**
 * Does a file of the previous version contain this text? '' as folder (unknown previous version) = no.
 * @param {string} previousDir
 * @param {string} file path below the program folder
 * @param {string} text
 * @returns {boolean}
 */
function previousHas(previousDir, file, text) {
  if (!previousDir) return false;
  try { return fs.readFileSync(path.join(previousDir, file), 'utf8').includes(text); } catch { return false; /* no such file: it knows nothing of it */ }
}

/** Files of a real folder (none when it is missing or a link). @param {string} dir @returns {string[]} */
function filesOf(dir) {
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);
}

/**
 * The column with the name of the photo points to the old file name again (in a database with either column name).
 * @param {string} dataDir
 * @returns {void}
 */
function photoColumnBack(dataDir) {
  const file = path.join(dataDir, DB_NAME);
  if (!fs.existsSync(file)) return;
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const columns = db.prepare("SELECT name FROM pragma_table_info('wishes')").all().map((r) => String(r.name));
    const column = ['finished_photo', PHOTO.columnBefore].find((name) => columns.includes(name));
    if (column) db.prepare(`UPDATE wishes SET "${column}" = replace("${column}", '-done.', ?) WHERE "${column}" GLOB '[0-9]*-done.*'`).run(`-${PHOTO.suffixBefore}.`);
  } finally { db.close(); }
}

/**
 * Photos of finished prints get the name of the previous version; a newer photo replaces the one of the same wish under the old name.
 * @param {string} dataDir
 * @param {string} previousDir
 * @param {(line: string) => void} log
 * @returns {void}
 */
function finishedPhotosBack(dataDir, previousDir, log) {
  if (previousHas(previousDir, path.join('lib', 'guests', 'wish-photo.js'), '-done.')) return;
  const folder = path.join(dataDir, 'wish-photos');
  const found = filesOf(folder).map((name) => PHOTO_NOW.exec(name)).filter((m) => m !== null);
  for (const [name, id, ext] of found) fs.renameSync(path.join(folder, name), path.join(folder, `${id}-${PHOTO.suffixBefore}.${ext}`));
  photoColumnBack(dataDir);
  if (found.length) log(`Wünsche: ${found.length} Foto(s) fertiger Drucke heißen wieder wie in der vorigen Fassung.`);
}

/**
 * Left-over temporary copies go: the previous version would not clear them away.
 * @param {string} dataDir
 * @param {string} previousDir
 * @param {(line: string) => void} log
 * @returns {void}
 */
function netTempsDrop(dataDir, previousDir, log) {
  if (previousHas(previousDir, path.join('lib', 'backup', 'network-target.js'), '.net-')) return;
  const left = filesOf(dataDir).filter((name) => NET_TEMP.test(name));
  for (const name of left) fs.rmSync(path.join(dataDir, name), { force: true });
  if (left.length) log(`Datenordner: ${left.length} liegen gebliebene Zwischendatei(en) der Sicherung gelöscht.`);
}

/**
 * Give the files of the data folder that the previous version does not know their earlier names (or remove temporary ones).
 * @param {string} dataDir data folder
 * @param {string} previousDir folder of the previous version ('' = unknown: counts as not knowing the new names)
 * @param {(line: string) => void} [log] output
 * @returns {void}
 */
export function newFilesBack(dataDir, previousDir, log = console.log) {
  finishedPhotosBack(dataDir, previousDir, log);
  netTempsDrop(dataDir, previousDir, log);
}
