// Names in the data folder of the gateway (R32 E1b): database, sync key, self-test result and the folder of the guests' files have English names.
// An installation from before has the German ones. Before the first start the gateway renames them (only when the new name is missing, atomic rename
// in the same folder). Both there: the new one wins, the old one stays untouched and the log says so. Rollback: install.sh, rollback-windows.ps1 and
// docker-entrypoint.sh rename them back for the previous version (the previous gateway would otherwise create an empty database).
// The old names of the settings file (pforte.env) are handled in config.js, the cookie in guest-api.js.
import fs from 'node:fs';
import path from 'node:path';
import { namesBack } from './db-names.js';
import { BASE_SCHEMA, VALUES_VERSION } from '../lib/db-schema.js';
import { stepsBack } from '../lib/db-steps.js';
import { valuesBack } from './db-values.js';
import { LEGACY_SCHEMA_VERSION } from './db-legacy.js';
import { oldNameOf } from '../lib/route-aliases.js';

/**
 * Files of the data folder, old → new. The database companions (-wal, -shm) go first, then the database itself: an interrupted run is finished by the next start
 * and the database never loses its write-ahead log.
 */
export const OLD_FILES = Object.freeze({
  'pforte.db-wal': 'gateway.db-wal', 'pforte.db-shm': 'gateway.db-shm', 'pforte.db': 'gateway.db',
  'sync-schluessel.json': 'sync-key.json', 'trennung.json': 'separation.json',
});
/** Old name of the sync key file */
const OLD_KEY_FILE = Object.entries(OLD_FILES).find(([, to]) => to === 'sync-key.json')?.[0] || '';
/** Folders of the data folder, old → new */
export const OLD_FOLDERS = Object.freeze({ dateien: 'files' });

/**
 * Rename one entry when the new name is missing.
 * @param {string} dir data folder
 * @param {string} from old name
 * @param {string} to new name
 * @param {(line: string) => void} log
 * @returns {'moved'|'both'|'none'|'failed'}
 */
function renameOne(dir, from, to, log) {
  const oldPath = path.join(dir, from), newPath = path.join(dir, to);
  const oldStat = fs.lstatSync(oldPath, { throwIfNoEntry: false });
  if (!oldStat) return 'none';
  if (fs.lstatSync(newPath, { throwIfNoEntry: false })) {
    log(`Warnung: Im Datenordner der Pforte liegen „${from}“ und „${to}“ beide. Es gilt „${to}“; „${from}“ bleibt unberührt und wird nicht gemischt.`);
    return 'both';
  }
  try { fs.renameSync(oldPath, newPath); } catch (e) {
    log(`Warnung: „${from}“ lässt sich nicht in „${to}“ umbenennen (${/** @type {Error} */ (e).message}). Die Pforte legt „${to}“ neu an.`);
    return 'failed';
  }
  log(`Datenordner der Pforte: „${from}“ heißt jetzt „${to}“.`);
  return 'moved';
}

/**
 * A key file written since the English names has only the field "key"; the gateway from before reads the old field (alias table). On the way back
 * the old field is added, "key" stays so a later update reads the file again. An unreadable file stays untouched (the previous gateway reports it).
 * @param {string} file sync key file
 * @param {(line: string) => void} log
 * @returns {void}
 */
function keyFieldBack(file, log) {
  let content;
  try { content = JSON.parse(readOrEmpty(file)); } catch { return; /* missing or broken: nothing to add */ }
  const oldField = oldNameOf('file-key', 'key');
  if (typeof content?.key !== 'string' || content[oldField] !== undefined) return;
  fs.writeFileSync(file, `${JSON.stringify({ ...content, [oldField]: content.key })}\n`);
  log(`Datenordner der Pforte: Die Schlüsseldatei hat jetzt zusätzlich das Feld „${oldField}“, das die vorige Fassung liest.`);
}

/**
 * Names in the data folder of the gateway to the English ones (idempotent; safe to run at every start).
 * @param {string} dir data folder of the gateway
 * @param {(line: string) => void} [log] one line per rename
 * @returns {string[]} the old names that were renamed
 */
export function gatewayDataNamesMigrate(dir, log = () => {}) {
  if (!fs.existsSync(dir)) return [];
  const moved = [];
  for (const [from, to] of [...Object.entries(OLD_FILES), ...Object.entries(OLD_FOLDERS)]) if (renameOne(dir, from, to, log) === 'moved') moved.push(from);
  return moved;
}

/**
 * Text of a file, empty when it cannot be read.
 * @param {string} file path
 * @returns {string} content
 */
function readOrEmpty(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; /* missing: the caller tries the next file */ }
}

/**
 * Schema number a gateway program folder opens: SCHEMA_VERSION in its lib/db-schema.js (since schema 6) or lib/db.js (before). Unreadable counts as
 * schema 5: converting back is then harmless, it only touches a file that has the English names.
 * @param {string} programDir program folder of a gateway (contains lib/)
 * @returns {number} schema number
 */
export function previousSchema(programDir) {
  for (const name of ['db-schema.js', 'db.js']) {
    const found = /SCHEMA_VERSION\s*=\s*(\d+)/.exec(readOrEmpty(path.join(programDir, 'lib', name)));
    if (found) return Number(found[1]);
  }
  return LEGACY_SCHEMA_VERSION;
}

/**
 * Version of the stored words (VALUES_VERSION in lib/db-schema.js) a gateway program folder knows; a folder without the constant (every gateway before the package
 * logarten) counts as 0.
 * @param {string} programDir program folder of a gateway (contains lib/)
 * @returns {number}
 */
export function previousValues(programDir) {
  const found = /VALUES_VERSION\s*=\s*(\d+)/.exec(readOrEmpty(path.join(programDir, 'lib', 'db-schema.js')));
  return found ? Number(found[1]) : 0;
}

/**
 * Way back that decides by itself (switch --names-back-for <program folder of the previous gateway>): a previous gateway with the English names gets the
 * file at its schema number (steps of db-steps.js undone), an older one gets the German names. One transaction, an abort leaves the file as it was.
 * @param {string} dir data folder of the gateway
 * @param {string} previousProgramDir program folder of the previous gateway
 * @param {(line: string) => void} [log]
 * @returns {string[]} the new names that were renamed back (empty when the previous gateway reads the current schema)
 */
export function gatewayNamesBackFor(dir, previousProgramDir, log = () => {}) {
  const known = previousSchema(previousProgramDir);
  const knownValues = previousValues(previousProgramDir);
  if (knownValues < VALUES_VERSION) valuesBack(path.join(dir, 'gateway.db'), log, knownValues); // the previous gateway reads the German words it does not know yet
  if (known < BASE_SCHEMA) return gatewayDataNamesBack(dir, log);
  if (!stepsBack(path.join(dir, 'gateway.db'), known, { log })) log(`Die vorige Pforte kennt Schema ${known}: die Datenbank der Pforte bleibt, wie sie ist.`);
  return [];
}

/**
 * The way back for the previous version: first the content of the database (German tables, columns and values, schema 5), then the file names
 * (install.sh and the Windows rollback do the same renames in their own language).
 * @param {string} dir data folder of the gateway
 * @param {(line: string) => void} [log]
 * @returns {string[]} the new names that were renamed back
 */
export function gatewayDataNamesBack(dir, log = () => {}) {
  if (!fs.existsSync(dir)) return [];
  // the database goes first: its content gets the German names (schema 5) while it still has the English file name, the rename follows
  valuesBack(path.join(dir, 'gateway.db'), log);
  namesBack(path.join(dir, 'gateway.db'), { log });
  const moved = [];
  const pairs = [...Object.entries(OLD_FILES), ...Object.entries(OLD_FOLDERS)].map(([from, to]) => [to, from]);
  for (const [from, to] of pairs) if (renameOne(dir, from, to, log) === 'moved') moved.push(from);
  keyFieldBack(path.join(dir, OLD_KEY_FILE), log);
  return moved;
}
