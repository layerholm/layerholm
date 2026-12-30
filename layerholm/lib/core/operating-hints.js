// Operating hints for 'Mehr › Status' (R29, R31): file permissions that are too open and lists that are too old. Both only warn, nothing blocks.
// Entry points: rightsProblems(entries), rightsInvolve(paths, max), listOld(file, now, days), rightsEntries(dataDir, env).
import fs from 'node:fs';
import path from 'node:path';
import { MS_PER_DAY } from '../util/time-units.js';
import { namesBoth, KEY_COPY } from './data-names.js';

const MODE_SETTING = 0o640, MODE_KEY = 0o600, MODE_DATABASE = 0o640, ALL_RIGHTS = 0o777, OKTAL = 8, MODE_PLACES = 4;

/** Highest permissions of the database and its companion files (-wal, -shm): owner read and write, group read. */
export const DATABASE_MODE = MODE_DATABASE;

/** After this many days a list (HMS texts, virus signatures) counts as outdated; the app then advises updating. */
export const LIST_OLD_DAYS = 30;
/** Path of the settings file of install.sh (Linux). */
export const ENV_FILE_STANDARD = '/etc/default/layerholm';

/**
 * Target permissions of the files with secrets (see table in SECURITY.md): file path, display name and highest allowed mode.
 * @param {string} dataDir data folder of the app
 * @param {Record<string, string|undefined>} [env] environment (LAYERHOLM_ENV_FILE overrides the path of the settings file)
 * @returns {{ name: string, file: string, max: number }[]}
 */
export function rightsEntries(dataDir, env = process.env) {
  // key copy for the gateway: new name; the old one only while it is the only one there (R32 E1b)
  const [oldKey, newKey] = Object.entries(KEY_COPY)[0];
  const keyName = !fs.existsSync(path.join(dataDir, newKey)) && fs.existsSync(path.join(dataDir, oldKey)) ? oldKey : newKey;
  return [
    { name: 'Einstellungsdatei (Passwörter, Zugangsdaten)', file: env.LAYERHOLM_ENV_FILE || ENV_FILE_STANDARD, max: MODE_SETTING },
    { name: 'Schlüssel des Gast-Zugangs (Kopie)', file: path.join(dataDir, keyName), max: MODE_KEY },
    { name: 'Schlüssel der Gäste-Kapseln', file: path.join(dataDir, 'gateway-capsule.key'), max: MODE_KEY },
    { name: 'Datenbank (Passwort-Hashes)', file: path.join(dataDir, 'layerholm.db'), max: MODE_DATABASE },
  ];
}

/** Permissions as a four-digit octal number („0640“). @param {number} mode @returns {string} */
const oktal = (mode) => mode.toString(OKTAL).padStart(MODE_PLACES, '0');

/**
 * Which of the files are more open than allowed? Missing files are missing from the answer (not every installation has all). On Windows there are
 * no Unix permissions: empty answer.
 * @param {{ name: string, file: string, max: number }[]} entries
 * @param {string} [system] operating system (default: this one; changeable for testing)
 * @param {(file: string) => { mode: number }} [statFn] reads the permissions of a file (replaceable for testing)
 * @returns {{ name: string, file: string, actual: string, max: string }[]}
 */
export function rightsProblems(entries, system = process.platform, statFn = fs.statSync) {
  if (system === 'win32') return [];
  const problems = [];
  for (const e of entries) {
    let st;
    try { st = statFn(e.file); } catch { continue; /* missing: nothing to check */ }
    const mode = st.mode & ALL_RIGHTS;
    if (mode & ~e.max & ALL_RIGHTS) problems.push({ name: e.name, file: e.file, actual: oktal(mode), max: oktal(e.max) });
  }
  return problems;
}

/**
 * Tighten the permissions of the files to at most `max` (only remove bits, never add). The app creates its database itself, with the umask of the
 * service (often 022 = 0644); the warning in 'Mehr › Status' would then be the normal case. Missing files and errors while setting are skipped
 * (Windows, network drive, foreign owner): the warning is then the safety net.
 * @param {string[]} paths files
 * @param {number} max highest allowed mode
 * @param {string} [system] operating system (default: this one; changeable for testing)
 * @param {(file: string) => { mode: number }} [statFn] reads the permissions (replaceable for testing)
 * @param {(file: string, mode: number) => void} [chmodFn] sets the permissions (replaceable for testing)
 * @returns {string[]} paths whose permissions were changed
 */
export function rightsInvolve(paths, max, system = process.platform, statFn = fs.statSync, chmodFn = fs.chmodSync) {
  if (system === 'win32') return [];
  return paths.filter((p) => singleInvolve(p, max, statFn, chmodFn));
}

/**
 * Tighten the permissions of a file; missing files and errors while setting count as not changed.
 * @param {string} file
 * @param {number} max highest allowed mode
 * @param {(file: string) => { mode: number }} statFn
 * @param {(file: string, mode: number) => void} chmodFn
 * @returns {boolean} true if the permissions were changed
 */
function singleInvolve(file, max, statFn, chmodFn) {
  try {
    const mode = statFn(file).mode & ALL_RIGHTS;
    if (!(mode & ~max)) return false;
    chmodFn(file, mode & max);
    return true;
  } catch { return false; /* missing or not changeable: skip */ }
}

/**
 * Is the file older than the limit? If it is missing, there is nothing to report.
 * @param {string} file file of the list (modification time counts)
 * @param {number} [now] point in time in milliseconds
 * @param {number} [days] limit in days
 * @returns {number|null} age in whole days if it exceeds the limit, otherwise null
 */
export function listOld(file, now = Date.now(), days = LIST_OLD_DAYS) {
  let st;
  try { st = fs.statSync(file); } catch { return null; /* missing: nothing to report */ }
  const age = Math.floor((now - st.mtimeMs) / MS_PER_DAY);
  return age > days ? age : null;
}

/**
 * Status row if an old folder or an old file lies next to the new name (audit run 12, k12-1): before, only the log warned.
 * @param {import('./core.js').StatusAddFn} add append a row
 * @param {string} dataDir data folder of the app
 * @returns {void}
 */
function statusNamesBoth(add, dataDir) {
  const both = namesBoth(dataDir);
  if (!both.length) return;
  add('Daten', 'Alter und neuer Ordnername nebeneinander', 'warn', `Im Datenordner liegen beide: ${both.map((b) => `„${b.from}“ neben „${b.to}“`).join(', ')}. `
    + 'Layerholm benutzt nur den neuen Namen. Was im alten liegt, sichert, räumt und löscht Layerholm nicht, auch bei der Löschung eines Gasts nicht. '
    + 'So räumst du auf: Halte Layerholm an, sieh nach, was im alten Ordner liegt, kopiere Wichtiges in den neuen und lösche den alten. Starte danach neu.');
}

/**
 * Status rows for 'Mehr › Status': files with permissions that are too open (R31, table in SECURITY.md) and HMS list older than 30 days (R29).
 * Both only warn. The function appends the rows via add (group, name, state, text).
 * @param {import('./core.js').StatusAddFn} add
 * @param {string} dataDir data folder of the app
 * @returns {void}
 */
export function statusOperatingHints(add, dataDir) {
  statusNamesBoth(add, dataDir);
  for (const p of rightsProblems(rightsEntries(dataDir))) {
    add('Sicherheit', `Dateirechte: ${p.name}`, 'warn', `${p.file} hat ${p.actual}, vorgesehen sind höchstens ${p.max}. Abhilfe: chmod ${p.max} ${p.file}`);
  }
  const days = listOld(path.join(dataDir, 'hms-texts.json'));
  if (days == null) return;
  add('Daten', 'Druckerfehler-Texte (HMS)', 'warn', `Liste ${days} Tage alt (Grenze ${LIST_OLD_DAYS}). Die App holt sie wöchentlich selbst; ist die Verbindung `
    + 'ins Internet gesperrt, lädt sie nicht nach. Verbindung prüfen; danach lädt die App beim nächsten täglichen Durchlauf neu.');
}
