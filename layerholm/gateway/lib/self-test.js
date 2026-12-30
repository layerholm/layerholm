// Separation self-test (M5, SEC-11): can the gateway user read the app's data? Two layers are reported:
//  - Node's permission system (--permission) active? The running process knows that itself (process.permission).
//  - Operating system (user and folder permissions)? The helper command `server.js --check-separation` checks that; the installer runs it as the gateway user
//    WITHOUT --permission (under --permission every access would be blocked and the test would say nothing). The result is in separation.json in the
//    gateway folder; the running service reads it and reports it to the app in every answer on /sync/events.
// Entry point: checkSeparation(paths), writeSeparation(config, result), readSelfTest(config).
import nodeFs from 'node:fs';
import path from 'node:path';
import { legacyMap, legacyRows, oldNameOf } from './route-aliases.js';

/** Database files of the app; if they are readable, the separation is broken, even if the folder cannot be listed. */
const APP_DATABASES = ['layerholm.db',
  // copies of the app database for the HA backup (bt11-1): they hold the same as the database itself; the old names of the time before are probed too
  'ha-backup.db', 'ha-backup.db.tmp', 'ha-backup.db.tmp.enc', 'ha-backup-restore.db', ...legacyRows('app-file').map((r) => r.old)];
const SEPARATION_FILE = 'separation.json';
/** Only the gateway user may read and write the result */
const FILE_MODE = 0o600;
const MS_PER_SECOND = 1000;
const RESULTS = new Set(['ok', 'readable', 'unknown']);

/**
 * Answer of a probe: readable, blocked or not present.
 * @param {() => unknown} fn
 * @returns {'readable'|'locked'|'missing'|'permission_system'}
 */
function attempt(fn) {
  try { fn(); return 'readable'; } catch (e) {
    const code = /** @type {any} */ (e)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return 'missing';
    if (code === 'ERR_ACCESS_DENIED') return 'permission_system';
    return 'locked';
  }
}

/**
 * Checks whether the app's data is readable.
 * @param {string[]} paths Data folders of the app (from GATEWAY_APP_DATA); empty = nothing to check
 * @param {{ fs?: Pick<typeof nodeFs, 'readdirSync'|'openSync'|'closeSync'>, isRoot?: boolean }} [opt] fs and isRoot for tests
 * @returns {{ result: 'ok'|'readable'|'unknown', checked: number, reason: string }}
 *   ok = every listed folder is there and blocked; readable = something was readable; unknown = a folder was not checked (missing, permission system only), root
 */
export function checkSeparation(paths, opt = {}) {
  const fs = opt.fs || nodeFs;
  const isRoot = opt.isRoot ?? (typeof process.getuid === 'function' && process.getuid() === 0);
  if (isRoot) return { result: 'unknown', checked: 0, reason: 'als root ausgeführt. Die Prüfung muss als Benutzer des Gast-Zugangs laufen' };
  if (!paths.length) return { result: 'unknown', checked: 0, reason: 'GATEWAY_APP_DATA nicht eingetragen' };
  let locked = 0;
  const unchecked = [];
  for (const p of paths) {
    const probes = [attempt(() => fs.readdirSync(p)), ...APP_DATABASES.map((n) => attempt(() => fs.closeSync(fs.openSync(path.join(p, n), 'r'))))];
    if (probes.includes('readable')) return { result: 'readable', checked: paths.length, reason: `Daten der App sind für den Benutzer des Gast-Zugangs lesbar: ${p}` };
    if (probes.includes('locked')) locked += 1;
    else unchecked.push(p);
  }
  if (unchecked.length) return { result: 'unknown', checked: locked, reason: `nicht geprüft, Ordner fehlt oder nur das Rechtesystem greift: ${unchecked.join(', ')}` };
  return { result: 'ok', checked: locked, reason: '' };
}

/**
 * Store the result of the check (first into a temp file, then rename).
 * The file has the keys result and checked_at; a file with the old keys is still read.
 * @param {{ dataFolder: string }} config
 * @param {ReturnType<typeof checkSeparation>} result
 * @param {number} [nowMs]
 * @returns {void}
 */
export function writeSeparation(config, result, nowMs = Date.now()) {
  const target = path.join(config.dataFolder, SEPARATION_FILE);
  const tmp = `${target}.tmp`;
  nodeFs.writeFileSync(tmp, JSON.stringify({ result: result.result, checked_at: Math.floor(nowMs / MS_PER_SECOND) }), { mode: FILE_MODE });
  nodeFs.renameSync(tmp, target);
}

/**
 * Read the result of the operating system check (missing or broken: unknown).
 * @param {{ dataFolder: string }} config
 * @returns {{ result: 'ok'|'readable'|'unknown', checkedAt: number|null }}
 */
function readSeparation(config) {
  try {
    const j = JSON.parse(nodeFs.readFileSync(path.join(config.dataFolder, SEPARATION_FILE), 'utf8'));
    // a file written before the English names carries the old keys and words (aliases-p2.tsv)
    const result = j.result ?? j[oldNameOf('file-key', 'result')];
    const checkedAt = j.checked_at ?? j[oldNameOf('file-key', 'checked_at')];
    const word = legacyMap('file-value').get(result) ?? result;
    if (RESULTS.has(word)) return { result: word, checkedAt: Number.isSafeInteger(checkedAt) ? checkedAt : null };
  } catch { /* not checked */ }
  return { result: 'unknown', checkedAt: null };
}

/**
 * State of the instant scan (a11c-6): off = no clamd configured (only the app scans), on = clamd configured, strict = additionally the gateway rejects
 * what clamd cannot check (too large, not reachable). Never reveals the socket path or the address.
 * @param {{ clamd?: unknown, clamdStrict?: boolean }} config
 * @returns {'off'|'on'|'strict'}
 */
function clamdState(config) {
  if (!config.clamd) return 'off';
  return config.clamdStrict ? 'strict' : 'on';
}

/**
 * State of the self-test for the app (answer on /sync/events): without paths and without details.
 * @param {{ dataFolder: string, appDataDirs: string[], clamd?: unknown, clamdStrict?: boolean }} config
 * @param {{ permission?: { has: (kind: string, path?: string) => boolean } }} [opt] permission for tests (otherwise process.permission)
 * @returns {{ permission_system: boolean, separation: 'ok'|'readable'|'unknown', checked_at: number|null, clamd: 'off'|'on'|'strict' }}
 */
export function readSelfTest(config, opt = {}) {
  const perm = 'permission' in opt ? opt.permission : /** @type {any} */ (process).permission;
  const appData = config.appDataDirs || [];
  const checkPaths = appData.length ? appData : [path.parse(config.dataFolder || path.sep).root];
  const rightsSystem = Boolean(perm) && typeof perm?.has === 'function' && checkPaths.every((p) => !perm.has('fs.read', p));
  const t = readSeparation(config);
  return { permission_system: rightsSystem, separation: t.result, checked_at: t.checkedAt, clamd: clamdState(config) };
}
