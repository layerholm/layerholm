// Shared helpers of the docker-entrypoint tests (stubs for system commands, bash runner).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';
import { BASH } from './shell-probe.helpers.mjs';

export const SCRIPT = fs.readFileSync(new URL('../../layerholm/docker-entrypoint.sh', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const A = SCRIPT.indexOf('# ---- Guest gateway (M5)');
const E = SCRIPT.indexOf('# ---- End guest gateway ----');
if (A < 0 || E < 0) throw new Error('docker-entrypoint.sh: Abschnitt „Gast-Pforte (M5)“ fehlt');
// the helpers that read the old names from legacy/aliases-p1.tsv (LEGACY_ALIAS_FILE names the table) come first
export const FEATURES = SCRIPT.slice(SCRIPT.indexOf('# ---- Old names of folders'), SCRIPT.indexOf('# ---- End old names')) + SCRIPT.slice(A, E);
export const SKIP = { skip: !BASH && 'kein bash' };
export const GATEWAY = fileURLToPath(new URL('../../layerholm/gateway', import.meta.url));
/**
 * Path with forward slashes (for bash).
 * @param {string} p
 * @returns {any}
 */
export function slash(p) { return p.replace(/\\/g, '/'); }
/**
 * Read a text file.
 * @param {string} p
 * @returns {any}
 */
export function read(p) { return fs.readFileSync(p, 'utf8'); }

/**
 * Practice environment: folder, stubs for system commands and a call log.
 * @returns {{ tmp: string, bin: string, log: string, data: string }}
 */
export function environment() {
  const tmp = tempDir('lh-dock-');
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  const log = path.join(tmp, 'log.txt');
  const stubs = {
    'su-exec': 'shift\nexec "$@"',
    chown: `echo "chown $*" >> '${slash(log)}'`,
    chmod: `echo "chmod $*" >> '${slash(log)}'`,
    install: 'while [ $# -gt 2 ]; do case "$1" in -m|-o|-g) shift 2 ;; *) break ;; esac; done\ncp "$1" "$2"',
  };
  for (const [n, k] of Object.entries(stubs)) fs.writeFileSync(path.join(bin, n), `#!/bin/sh\n${k}\n`, { mode: 0o755 });
  const data = path.join(tmp, 'data');
  fs.mkdirSync(data);
  return { tmp, bin, log, data };
}

/**
 * Runs the gateway functions with one call.
 * @param {ReturnType<typeof environment>} u
 * @param {string} invoke Bash lines after the functions
 * @param {NodeJS.ProcessEnv} [extra]
 * @returns {import('node:child_process').SpawnSyncReturns<string>}
 */
export function run(u, invoke, extra = {}) {
  const head = `set -e\nPGID=1000\nAPP_GROUP=layerholm\nPRINTFILES_DIR='${slash(u.data)}/printfiles'\n`;
  const file = path.join(u.tmp, 'run.sh');
  fs.writeFileSync(file, [head, FEATURES, invoke].join('\n'));
  const env = { ...process.env, PATH: [u.bin, path.dirname(process.execPath), process.env.PATH].join(path.delimiter), DATA_DIR: slash(u.data),
    NODE_OPTIONS: '', GATEWAY_PROG: slash(GATEWAY), OPTIONS_JSON: slash(path.join(u.tmp, 'options.json')), ...extra };
  return spawnSync('bash', [file], { encoding: 'utf8', env, timeout: 300000 });
}
