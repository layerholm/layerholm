// Shared script runners of the shell name checks (e1ca-shell-names.test.mjs and e1ca-shell-names-legacy.test.mjs).
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';
import { BASH } from './shell-probe.helpers.mjs';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/**
 * Read script (LF).
 * @param {string} rel path from the root
 * @returns {string}
 */
export const source = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\r\n').join('\n');
export const INSTALL = source('layerholm/install.sh');
export const OPT = { skip: !BASH && 'kein bash' };

/**
 * Part of a script from one line to the next.
 * @param {string} text script
 * @param {string} from start (inclusive)
 * @param {string} to end (inclusive)
 * @returns {string}
 */
export function part(text, from, to) {
  const a = text.indexOf(from);
  assert.ok(a >= 0, `Beginn fehlt: ${from}`);
  const b = text.indexOf(to, a);
  assert.ok(b > a, `Ende fehlt: ${to}`);
  return text.slice(a, b + to.length);
}
export const NOTE = part(INSTALL, 'legacy_name_write() {', '\n}\n') + part(INSTALL, 'legacy_name_note() {', '\n}\n');
export const YES_BLOCK = part(INSTALL, '# Old names of package 1', '\nalias_env\n'); // the table legacy/aliases-p1.tsv (kind env) carries the old name of YES

/**
 * Run a script part with an environment.
 * @param {string} code Shell-Text
 * @param {Record<string, string>} env additional environment variables
 * @param {string[]} [oldNames] old variable names that are removed from the inherited environment as well
 * @returns {{ out: string, tsv: string }}
 */
export function run(code, env, oldNames = []) {
  const data = tempDir('lh-e1ca-').replace(/\\/g, '/');
  const clean = { ...process.env }; for (const name of ['YES', 'PACKAGE', ...oldNames]) delete clean[name];
  const aliasFile = path.join(ROOT, 'layerholm', 'legacy', 'aliases-p1.tsv').replace(/\\/g, '/');
  const r = spawnSync('bash', ['-c', `set -euo pipefail\nDATA_DIR='${data}'\n${code}`],
    { timeout: 300000, encoding: 'utf8', env: { ...clean, LEGACY_ALIAS_FILE: aliasFile, ...env } });
  const file = path.join(data, 'legacy-names.tsv');
  return { out: `${r.stdout}${r.stderr}`, tsv: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '' };
}

/**
 * Start gateway-https.sh with a settings file in the practice folder.
 * @param {string[]} args Switches after the domain
 * @returns {{ status: number|null, out: string, env: string, caddy: boolean, tsv: string }}
 */
export function https(args) {
  const tmp = tempDir('lh-e1ca-https-').replace(/\\/g, '/');
  fs.mkdirSync(`${tmp}/var/lib/layerholm`, { recursive: true });
  fs.mkdirSync(`${tmp}/var/lib/layerholm-gateway`, { recursive: true });
  fs.writeFileSync(`${tmp}/var/lib/layerholm-gateway/gateway.env`, 'GATEWAY_ENABLED=1\n');
  const r = spawnSync('bash', [path.join(ROOT, 'layerholm/gateway/gateway-https.sh').replace(/\\/g, '/'), 'guests.example.de', ...args],
    { timeout: 300000, encoding: 'utf8', env: { ...process.env, LAYERHOLM_ROOT: tmp } });
  const tsv = `${tmp}/var/lib/layerholm/legacy-names.tsv`;
  return { status: r.status, out: `${r.stdout}${r.stderr}`, env: fs.readFileSync(`${tmp}/var/lib/layerholm-gateway/gateway.env`, 'utf8'),
    caddy: fs.existsSync(`${tmp}/etc/caddy/Caddyfile`), tsv: fs.existsSync(tsv) ? fs.readFileSync(tsv, 'utf8') : '' };
}
