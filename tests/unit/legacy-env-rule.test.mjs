// german-all: allow legacy names (old environment variable names and old settings file name must keep working)
// Audit run 12, a12b-3 and m12-2: old and new name of an environment variable set at the same time: precedence was inconsistent (gateway: environment
// beat file, PFORTE_COOKIE_SECURE=0 beat GATEWAY_COOKIE_SECURE=1 from pforte.env; an empty new name counted differently in app and install.sh).
// One rule: if the new name is set (even empty, from any source), it applies; the old one is ignored and dropped from the environment. The same cases
// run through the app (JS), the entrypoint and install.sh; the gateway has its own test for the sources (environment and file).
// Counter-check: old state (app \`if (env[entry.name])\`, shell \`[ -z "$new_value" ]\`) -> case "neu leer" red; gateway with separate translation -> "Sicherheitsschalter" red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { legacyEnvApply } from '../../layerholm/shared/legacy-env.js';
import { loadConfig } from '../../layerholm/gateway/lib/config.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { BASH } from './shell-probe.helpers.mjs';

const APP = fileURLToPath(new URL('../../layerholm', import.meta.url));
const TSV = path.join(APP, 'shared', 'legacy-env.tsv').replace(/\\/g, '/');
/** Value that the shell reports for "not set" */
const UNSET = '@nicht-gesetzt@';

/** @type {{ name: string, env: Record<string, string>, want: { neu: string, alt: string } }[]} */
const CASES = [
  { name: 'nur alt', env: { alt: '4100' }, want: { neu: '4100', alt: UNSET } },
  { name: 'beide', env: { alt: '4100', neu: '4200' }, want: { neu: '4200', alt: UNSET } },
  { name: 'neu leer, alt gesetzt', env: { alt: '4100', neu: '' }, want: { neu: '', alt: UNSET } },
  { name: 'alt leer', env: { alt: '' }, want: { neu: UNSET, alt: '' } },
];

/**
 * Case with the real names of a pair.
 * @param {Record<string, string>} env Case with "alt" and "neu"
 * @param {string} old old name
 * @param {string} name new name
 * @returns {Record<string, string>}
 */
function named(env, old, name) { return Object.fromEntries(Object.entries(env).map(([k, v]) => [k === 'alt' ? old : name, v])); }

/**
 * Run the shell section 'Alte Namen' of a script with an environment and print the two variables.
 * @param {string} file script
 * @param {Record<string, string>} env Environment
 * @param {string} old old name
 * @param {string} name new name
 * @returns {{ neu: string, alt: string }}
 */
function shellRun(file, env, old, name) {
  const text = fs.readFileSync(path.join(APP, file), 'utf8').replace(/\r\n/g, '\n');
  const block = text.slice(text.indexOf('# ---- Old names of the environment variables'), text.indexOf('# ---- End old names'));
  const dir = tempDir('lh-rule-');
  const script = path.join(dir, 'lauf.sh');
  fs.writeFileSync(script, `set -euo pipefail\n${block}\necho "neu=\${${name}-${UNSET}}"\necho "alt=\${${old}-${UNSET}}"\n`);
  const r = spawnSync('bash', [script.replace(/\\/g, '/')], { timeout: 300000, encoding: 'utf8', env: { ...process.env, LEGACY_ENV_FILE: TSV, ...env } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return { neu: /^neu=(.*)$/m.exec(r.stdout)?.[1] ?? '?', alt: /^alt=(.*)$/m.exec(r.stdout)?.[1] ?? '?' };
}

for (const c of CASES) {
  test(`gleiche Regel überall, Fall „${c.name}“`, { skip: !BASH && 'kein bash' }, () => {
    const env = named(c.env, 'PFORTE_PORT', 'GATEWAY_PORT');
    legacyEnvApply(env, () => {});
    assert.deepEqual({ neu: env.GATEWAY_PORT ?? UNSET, alt: env.PFORTE_PORT ?? UNSET }, c.want, 'App (JS)');
    assert.deepEqual(shellRun('docker-entrypoint.sh', named(c.env, 'PFORTE_PORT', 'GATEWAY_PORT'), 'PFORTE_PORT', 'GATEWAY_PORT'), c.want, 'docker-entrypoint.sh');
    assert.deepEqual(shellRun('install.sh', named(c.env, 'PFORTE_AN', 'WITH_GATEWAY'), 'PFORTE_AN', 'WITH_GATEWAY'), c.want, 'install.sh');
  });
}

/**
 * Gateway configuration with a pforte.env and an environment.
 * @param {string} file Content of pforte.env
 * @param {Record<string, string>} env Environment
 * @returns {ReturnType<typeof loadConfig>}
 */
function gatewayConfig(file, env) {
  const dir = tempDir('lh-rulep-');
  fs.writeFileSync(path.join(dir, 'pforte.env'), file);
  return loadConfig({ GATEWAY_DATA_DIR: dir, ...env });
}

test('Sicherheitsschalter: GATEWAY_COOKIE_SECURE=1 aus pforte.env schlägt PFORTE_COOKIE_SECURE=0 aus der Umgebung (neuer Name gewinnt aus jeder Quelle)', () => {
  assert.equal(gatewayConfig('GATEWAY_COOKIE_SECURE=1\n', { PFORTE_COOKIE_SECURE: '0' }).cookieSecure, true);
  assert.equal(gatewayConfig('PFORTE_COOKIE_SECURE=0\n', { GATEWAY_COOKIE_SECURE: '1' }).cookieSecure, true, 'umgekehrt: neuer Name in der Umgebung');
  assert.equal(gatewayConfig('', { PFORTE_COOKIE_SECURE: '1' }).cookieSecure, true, 'nur alter Name: gilt weiter');
});

test('Pforte: Umgebung geht vor der Datei, solange es derselbe Name ist; der alte Name aus der Datei wird gemeldet', () => {
  assert.equal(gatewayConfig('GATEWAY_PORT=4300\n', { GATEWAY_PORT: '4400' }).port, 4400);
  assert.equal(gatewayConfig('GATEWAY_PORT=4300\n', { PFORTE_PORT: '4400' }).port, 4300, 'neuer Name aus der Datei gewinnt gegen alten aus der Umgebung');
  const k = gatewayConfig('PFORTE_PORT=4500\n', {});
  assert.equal(k.port, 4500);
  assert.ok(k.legacyLines.some((l) => /PFORTE_PORT ist veraltet/.test(l)));
});
