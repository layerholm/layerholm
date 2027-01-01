// Shared practice environment of the gateway install checks (install-gateway.test.mjs and install-gateway-legacy.test.mjs): the install.sh parts, stubs and runner.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';
import { BASH } from './shell-probe.helpers.mjs';

export const SCRIPT = fs.readFileSync(new URL('../../layerholm/install.sh', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const P0 = SCRIPT.indexOf('# ---- Guest gateway (M5)');
const P1 = SCRIPT.indexOf('# ---- End guest gateway');
if (P0 < 0 || P1 < 0) throw new Error('install.sh: Abschnitt „Gast-Pforte (M5)“ fehlt');
export const FEATURES = SCRIPT.slice(P0, P1);
const R0 = SCRIPT.indexOf('# ---- Start check and rollback');
const R1 = SCRIPT.indexOf('# ---- End start check');
if (R0 < 0 || R1 < 0) throw new Error('install.sh: Abschnitt „Start-Prüfung und Rückweg“ fehlt');
/** Mark a program folder as one since v2026.12.26; without the marker the way back refuses it. @param {string} dir @returns {void} */
export function markSinceBeta(dir) {
  fs.mkdirSync(path.join(dir, 'lib', 'db'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lib', 'db', 'names-migration.js'), 'export const NAMES_VERSION = 23;\n');
}

/** Rollback functions (roll_back, healthy ...); the gateway functions call them on a joint rollback (bt11-3) */
const REGION = SCRIPT.slice(R0, R1);
const L0 = SCRIPT.indexOf('# ---- Old names of the environment variables');
const L1 = SCRIPT.indexOf('# ---- End old names');
if (L0 < 0 || L1 < 0) throw new Error('install.sh: Abschnitt „Alte Namen“ fehlt');
/** Helpers for old names (legacy_old_name ...); the table reads LEGACY_ENV_FILE */
const LEGACY = SCRIPT.slice(L0, L1);
const LEGACY_TSV_FILE = fileURLToPath(new URL('../../layerholm/shared/legacy-env.tsv', import.meta.url)).replace(/\\/g, '/');
const GATEWAY_SOURCE = fileURLToPath(new URL('../../layerholm/gateway', import.meta.url));
/**
 * Path with forward slashes (for bash).
 * @param {string} p
 * @returns {any}
 */
export function slash(p) { return p.replace(/\\/g, '/'); }

/**
 * Runs a bash script from a file.
 * @param {string} text
 * @param {NodeJS.ProcessEnv} env
 * @returns {import('node:child_process').SpawnSyncReturns<string>}
 */
export function bashText(text, env) {
  const d = tempDir('lh-sh-');
  const f = path.join(d, 'run.sh');
  fs.writeFileSync(f, text);
  return spawnSync('bash', [slash(f)], { timeout: 300000, encoding: 'utf8', env: { LEGACY_ENV_FILE: LEGACY_TSV_FILE, ...env } });
}

/**
 * Practice environment: root with /opt/layerholm/gateway (real gateway), data folder, settings file.
 * @returns {{ w: string, app: string, data: string, pdir: string, env: string, log: string }}
 */
export function environment() {
  const w = tempDir('lh-ipf-');
  const app = path.join(w, 'opt', 'layerholm'), data = path.join(w, 'var', 'lib', 'layerholm'), pdir = path.join(w, 'var', 'lib', 'layerholm-gateway');
  fs.mkdirSync(path.join(w, 'etc', 'systemd', 'system'), { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  fs.cpSync(GATEWAY_SOURCE, path.join(app, 'gateway'), { recursive: true, filter: (s) => !/[\\/]data([\\/]|$)/.test(s) });
  fs.writeFileSync(path.join(w, 'env'), 'PORT=3000\n');
  return { w, app, data, pdir, env: path.join(w, 'env'), log: path.join(w, 'calls.log') };
}

/** Stub for install (mode and owner have no effect; only copies) */
const INSTALL_STUB = `install() { local m="" a=();
  while [ $# -gt 0 ];
  do case "$1" in -m) m=$2;
  shift 2;;
  -o|-g) shift 2;;
  -T) shift;;
  *) a+=("$1");
  shift;;
  esac;
  done;
  cp "\${a[0]}" "\${a[1]}";
  [ -z "$m" ] || chmod "$m" "\${a[1]}";
  }`;

/**
 * Run the guest gateway functions with stubs.
 * @param {ReturnType<typeof environment>} u
 * @param {string} call Bash lines after the functions
 * @param {Record<string, string>} [extra] additional environment (WITH_GATEWAY ...)
 * @param {string} [before] Bash lines before the functions (stubs override)
 * @returns {import('node:child_process').SpawnSyncReturns<string>}
 */
export function run(u, invoke, extra = {}, before = '') {
  const head = `set -euo pipefail
${LEGACY}
GATEWAY_NAME=layerholm-gateway; GW_NAME_NEW=layerholm-gateway; GW_NAME_OLD=layerholm-pforte; GW_SERVICE_OLD=layerholm-pforte; GATEWAY_SERVICE=layerholm-gateway
ROOT_DIR='${slash(u.w)}'; NAME=layerholm; APP_DIR='${slash(u.app)}'; DATA_DIR='${slash(u.data)}'; ENV_FILE='${slash(u.env)}'
OLD_DIR='${slash(u.app)}.old'; NO_PROBE=1
systemctl() { echo "systemctl $*" >> '${slash(u.log)}'; case "$1" in show) echo 0 ;; esac; }
journalctl() { :; }
useradd() { echo "useradd $*" >> '${slash(u.log)}'; }
usermod() { echo "usermod $*" >> '${slash(u.log)}'; }
id() { return 0; }
getent() { return 0; }
chown() { :; }
runuser() { shift 3; "$@"; }
curl() { return 0; }
sleep() { :; }
${INSTALL_STUB}
${REGION}
healthy() { return 0; }
${before}`;
  const env = { ...process.env, PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH, ...extra };
  return bashText([head, FEATURES, invoke].join('\n'), env);
}
/**
 * Read a text file.
 * @param {string} p
 * @returns {any}
 */
export function read(p) { return fs.readFileSync(p, 'utf8'); }
export const SKIP = { skip: !BASH && 'kein bash' };
