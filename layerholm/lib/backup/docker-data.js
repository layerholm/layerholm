// Docker: is the data folder (/data) its own mount point from the host? A tester mounted "/daten" on Unraid, but the app writes to
// "/data". The data then lived in the container (or in an anonymous volume) and would have been lost on re-creation.
// Switch off: environment variable DATA_FOLDER_WARNING=0 (for example for a deliberately ephemeral test container).
import fs from 'node:fs';
import path from 'node:path';
import { onlyEmptyDirs, KEY_COPY } from '../core/data-names.js';
import { README_FILE } from '../util/user-file-names.js';

/** Fields of a mountinfo line: field 3 = path on the host (root), field 4 = mount point; a valid line has more than 5 fields */
const FIELD_ROOT = 3, FIELD_MOUNT = 4, MIN_FIELDS = 6, OCTAL = 8;
/** Anonymous Docker volume: the Dockerfile declares VOLUME /data, without a mount Docker creates one, and it is left behind on re-creation. */
const NAMELESS = /\/volumes\/[0-9a-f]{64}\/_data$/;

/**
 * Mount points from /proc/self/mountinfo.
 * @param {string} text contents of the file
 * @returns {{ root: string, mountPoint: string }[]}
 */
export function hookPoints(text) {
  /** Resolve octal escapes (\\040 = space). @param {string} s field @returns {string} */
  const on = (s) => s.replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, OCTAL)));
  return text.split('\n').map((z) => z.split(' ')).filter((f) => f.length >= MIN_FIELDS).map((f) => ({ root: on(f[FIELD_ROOT]), mountPoint: on(f[FIELD_MOUNT]) }));
}

/**
 * Which mount point carries the folder? The longest one that contains it.
 * @param {{ root: string, mountPoint: string }[]} points
 * @param {string} folder absolute path
 * @returns {{ root: string, mountPoint: string }|undefined}
 */
function carrier(points, folder) {
  const hit = points.filter((p) => folder === p.mountPoint || folder.startsWith(p.mountPoint === '/' ? '/' : `${p.mountPoint}/`));
  return hit.sort((a, b) => b.mountPoint.length - a.mountPoint.length)[0];
}

/**
 * State of the data folder under Docker.
 * @typedef {object} DataFolderState
 * @property {boolean} docker whether the app runs in Docker (GATEWAY_DOCKER=1 or /.dockerenv), without the Home Assistant add-on
 * @property {'ok'|'not-mounted'|'nameless'|'unknown'} state
 * @property {boolean} warn the warning is due (Docker, folder not from the host, not switched off)
 * @property {string} text warning text, empty if no warning
 */

/**
 * Checks whether the data folder is mounted from the host under Docker (mountinfo; alternatively comparing the device number with "/").
 * @param {{ dataDir: string, env?: Record<string,string|undefined>, exists?: (p: string) => boolean, read?: (p: string) => string,
 *   device?: (p: string) => number }} [o] replaceable accessors for testing
 * @returns {DataFolderState}
 */
export function dataFolderState({ dataDir = '/data', env = process.env, exists: givesEs = fs.existsSync, read = (p) => fs.readFileSync(p, 'utf8'),
  device = (p) => fs.statSync(p).dev } = { dataDir: '/data' }) {
  const no = { docker: false, state: /** @type {const} */ ('ok'), warn: false, text: '' };
  const ha = !!env.SUPERVISOR_TOKEN || givesEs('/data/options.json');
  if ((env.GATEWAY_DOCKER !== '1' && !givesEs('/.dockerenv')) || ha) return no;
  const docker = { ...no, docker: true };
  if (env.DATA_FOLDER_WARNING === '0') return docker;
  const state = stateDetermine(dataDir, read, device);
  const warn = state === 'not-mounted' || state === 'nameless';
  return { docker: true, state, warn, text: warn ? warnText(dataDir, state) : '' };
}

/**
 * Determines the state of the data folder from mountinfo, alternatively from the device numbers.
 * @param {string} dataDir data folder
 * @param {(p: string) => string} read read file
 * @param {(p: string) => number} device device number of a path
 * @returns {'ok'|'not-mounted'|'nameless'|'unknown'}
 */
function stateDetermine(dataDir, read, device) {
  try {
    const t = carrier(hookPoints(read('/proc/self/mountinfo')), dataDir);
    if (t) return t.mountPoint === '/' ? 'not-mounted' : NAMELESS.test(t.root) ? 'nameless' : 'ok';
  } catch { /* no mountinfo: continue with the device comparison */ }
  try { return device(dataDir) === device('/') ? 'not-mounted' : 'ok'; } catch { return 'unknown'; /* path not readable: assert nothing */ }
}

/**
 * Warning text for the data folder, with the way to the solution.
 * @param {string} dataDir data folder in the container
 * @param {string} state not-mounted | nameless
 * @returns {string}
 */
function warnText(dataDir, state) {
  const wo = state === 'nameless' ? 'nur in einem namenlosen Docker-Volume, nicht in einem Ordner, den du kennst' : 'im Container';
  return `Der Datenordner ${dataDir} liegt ${wo}. Beim Neuanlegen des Containers gehen Datenbank, Sicherungen und Fotos verloren. `
    + `Hänge einen Ordner vom Host nach ${dataDir} ein (Containerpfad immer ${dataDir}, nicht /daten), `
    + 'zum Beispiel auf Unraid /mnt/user/appdata/layerholm. Abschalten: Umgebungsvariable DATA_FOLDER_WARNING=0.';
}

/** What Docker or the entrypoint puts into the data folder itself before the first start: this is no sign of existing data */
const SELF_CREATED = new Set([README_FILE, 'gateway', ...Object.entries(KEY_COPY).flat()]);

/**
 * Notice for an empty data folder under Docker whose host folder is named "data": the example file docker-compose.yml has called it
 * that since R32 (formerly "daten"). Anyone who took over the new compose file without adapting the line starts without their data.
 * The app does not see the host folder "daten", but can tell from the empty mount point that this is a fresh start; the text says what to do.
 * Empty means: only dotfiles, the notice file, the gateway folders and folders without any file (backups, the print-file folders … are created by the entrypoint
 * before the start; audit run 12 bt12-4: otherwise the notice never appeared).
 * @param {{ dataDir: string, env?: Record<string,string|undefined>, exists?: (p: string) => boolean, read?: (p: string) => string,
 *   contents?: (p: string) => string[], dirEmpty?: (p: string) => boolean }} o replaceable accessors for testing
 * @returns {string} notice text (lines separated by \n), empty if there is nothing to report
 */
export function emptyMountHint({ dataDir, env = process.env, exists: givesEs = fs.existsSync, read = (p) => fs.readFileSync(p, 'utf8'),
  contents = (p) => fs.readdirSync(p), dirEmpty = onlyEmptyDirs }) {
  if (env.DATA_FOLDER_WARNING === '0' || dataFolderState({ dataDir, env, exists: givesEs, read }).state !== 'ok') return '';
  if (!dataFolderState({ dataDir, env, exists: givesEs, read }).docker) return '';
  try {
    const content = contents(dataDir).filter((n) => !n.startsWith('.') && !SELF_CREATED.has(n) && !dirEmpty(path.join(dataDir, n)));
    if (content.length) return '';
    const hit = carrier(hookPoints(read('/proc/self/mountinfo')), dataDir);
    if (!hit || !/[\\/]data\/?$/.test(hit.root)) return '';
  } catch { return ''; /* folder not readable: report nothing */ }
  return EMPTY_MOUNT_TEXT;
}

/** Text of the notice: first line situation, second line advice, then the steps, last line all-clear (the setup page turns it into a list) */
export const EMPTY_MOUNT_TEXT = [
  'Dein Datenordner ist leer. Hast du Layerholm schon benutzt, liegen deine Daten noch im Ordner „daten“ neben der Datei docker-compose.yml.',
  'Lege dann kein Konto an. So bekommst du deine Daten zurück, ohne etwas umzubenennen oder zu verschieben:',
  'Halte Layerholm an: docker compose down',
  'Ändere in docker-compose.yml die Zeile ./data:/data in ./daten:/data. Auf dem NAS wählst du stattdessen für /data den Ordner „daten“.',
  'Starte Layerholm neu: docker compose up -d',
  'Neu installiert? Dann ist alles richtig: Lege dein Admin-Konto an.',
].join('\n');
