// install.sh: settings file on install and update

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';
import { BASH } from './shell-probe.helpers.mjs';

// ---------- install env fix2 ----------
// Audit run 12 round 2, a12bd2-4: install.sh only evaluates the fields of the table shared/legacy-env.tsv if both names
// consist of uppercase letters, digits and _ (like docker-entrypoint.sh), otherwise a manipulated package would run commands via eval.
// In addition: gateway_value lets an empty new name win (like shared/legacy-env.js) instead of falling back to the old one.
// Counter-check: install.sh before the change -> both tests red. Usage: node --test tests/unit/install-env.test.mjs

const SCRIPT = fs.readFileSync(process.env.INSTALL_SH || new URL('../../layerholm/install.sh', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SKIP = { skip: !BASH && 'kein bash' };
const TSV = fileURLToPath(new URL('../../layerholm/shared/legacy-env.tsv', import.meta.url)).replace(/\\/g, '/');

/**
 * A shell function from install.sh (up to the closing brace in column 1).
 * @param {string} name Name of the function
 * @returns {string} source text
 */
function fn(name) {
  const start = SCRIPT.indexOf(`\n${name}() {`) + 1;
  // source guard: precondition only: the function must be found in install.sh to be cut out; the tests below run it in bash
  assert.ok(start > 0, `${name} fehlt in install.sh`);
  return SCRIPT.slice(start, SCRIPT.indexOf('\n}\n', start) + 2);
}

/**
 * Run shell lines with the functions.
 * @param {string[]} names Functions from install.sh
 * @param {string} lines Call
 * @param {Record<string, string>} [env] additional environment
 * @returns {{ dir: string, out: string }}
 */
function run(names, lines, env = {}) {
  const dir = tempDir('lh-envfix-').replace(/\\/g, '/');
  fs.writeFileSync(`${dir}/run.sh`, `set -u\ncd '${dir}'\n${names.map(fn).join('\n')}\n${lines}\n`);
  const r = spawnSync('bash', [`${dir}/run.sh`], { timeout: 300000, encoding: 'utf8', env: { ...process.env, ...env } });
  return { dir, out: r.stdout + r.stderr };
}

test('a12bd2-4: legacy_install_env führt kein Feld der Tabelle aus, das Zeichen außerhalb A-Z, 0-9 und _ trägt', SKIP, () => {
  const dir = tempDir('lh-envfix-tsv-').replace(/\\/g, '/');
  const tsv = `${dir}/legacy.tsv`;
  fs.writeFileSync(tsv, 'ALT_OK\tNEU_OK\tinstall\nA}$(touch evil1)${B\tNEU_X\tinstall\nALT_Y\tN}$(touch evil2)${M\tinstall\n');
  const r = run(['legacy_install_env'], `LEGACY_TSV='${tsv}'; ALT_OK=wert; legacy_install_env; echo "NEU_OK=\${NEU_OK:-}"`);
  assert.match(r.out, /NEU_OK=wert/, 'gültige Zeile wird weiter übernommen');
  assert.equal(fs.existsSync(`${r.dir}/evil1`) || fs.existsSync(`${r.dir}/evil2`), false, `eval hat nichts ausgeführt: ${r.out}`);
});

/**
 * Value of GATEWAY_ENABLED as gateway_value reads it from a pforte.env with this content.
 * @param {string} text content of pforte.env
 * @returns {string} value in square brackets
 */
function env(text) {
  const lines = `printf '%s' '${text}' > pforte.env; LEGACY_TSV='${TSV}'; GATEWAY_ENV_FILE=pforte.env; echo "[$(gateway_value GATEWAY_ENABLED)]"`;
  return run(['legacy_old_name', 'gateway_value'], lines).out.trim();
}

test('a12bd2-4: gateway_value: ein leerer neuer Name gewinnt gegen den alten (wie legacy-env.js), ein fehlender nicht', SKIP, () => {
  assert.equal(env('GATEWAY_ENABLED=\nPFORTE_AKTIV=1\n'), '[]', 'neuer Name leer: gilt, nicht der alte');
  assert.equal(env('PFORTE_AKTIV=1\n'), '[1]', 'nur der alte Name da: er gilt');
  assert.equal(env('GATEWAY_ENABLED=0\nPFORTE_AKTIV=1\n'), '[0]');
  assert.equal(env('GATEWAY_ENABLED="1"\n'), '[1]', 'Anführungszeichen fallen weg');
  assert.equal(env('\n'), '[]');
});

// ---------- install env rewrite ----------
// Unit test: on update install.sh converts existing settings files (/etc/default/layerholm, pforte.env) to the new names of the
// environment variables (R32 stage 2b). The value stays, the old line is replaced, a copy lies next to it. Control check: with an empty table
// nothing changes (the test with the new names would then be red). Windows setup, Docker and Home Assistant do not write old names.

const APP = fileURLToPath(new URL('../../layerholm/', import.meta.url));
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCRIPT_REWRITE = fs.readFileSync(path.join(APP, 'install.sh'), 'utf8').replace(/\r\n/g, '\n');
const BLOCK = SCRIPT_REWRITE.slice(SCRIPT_REWRITE.indexOf('# ---- Old names of the environment variables'), SCRIPT_REWRITE.indexOf('# ---- End old names'));
const TSV_REWRITE = path.join(APP, 'shared', 'legacy-env.tsv').replace(/\\/g, '/');

/**
 * Apply the function env_file_rewrite to a file.
 * @param {string} file settings file
 * @param {string} [table] table (default: the real one)
 * @returns {import('node:child_process').SpawnSyncReturns<string>}
 */
function apply(file, table = TSV_REWRITE) {
  const script = path.join(path.dirname(file), 'run.sh');
  fs.writeFileSync(script, `set -euo pipefail\nSFX_RENAME=.before-rename\n${BLOCK}\nenv_file_rewrite "${file.replace(/\\/g, '/')}"\n`);
  const r = spawnSync('bash', [script.replace(/\\/g, '/')], { timeout: 300000, encoding: 'utf8', env: { ...process.env, LEGACY_ENV_FILE: table } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r;
}

/**
 * Create a settings file with content, convert it and read the result.
 * @param {string} content contents of the settings file
 * @param {string} [table] table (default: the real one)
 * @returns {{ out: string, after: string, copy: string | null }}
 */
function runRewrite(content, table = TSV_REWRITE) {
  const file = path.join(tempDir('lh-env-'), 'layerholm');
  fs.writeFileSync(file, content);
  const r = apply(file, table);
  const copy = `${file}.before-rename`;
  return { out: r.stdout, after: fs.readFileSync(file, 'utf8'), copy: fs.existsSync(copy) ? fs.readFileSync(copy, 'utf8') : null };
}

const OLD_FILE = '# Einstellungen\nPORT=3000\nPFORTE_AKTIV=1\nPFORTE_PORT="4100"\n  AMS_RAUS_MS = 900\nDATA_DIR=/var/lib/layerholm\n';

test('install.sh: alte Namen in der Einstellungsdatei werden ersetzt, Wert und Rest bleiben, Kopie daneben', { skip: !BASH && 'kein bash' }, () => {
  const r = runRewrite(OLD_FILE);
  assert.equal(r.after, '# Einstellungen\nPORT=3000\nGATEWAY_ENABLED=1\nGATEWAY_PORT="4100"\n  AMS_OUT_MS = 900\nDATA_DIR=/var/lib/layerholm\n');
  assert.equal(r.copy, OLD_FILE, 'Kopie ist die alte Datei');
  assert.match(r.out, /In .* heißt PFORTE_AKTIV jetzt GATEWAY_ENABLED/);
  assert.match(r.out, /Kopie der alten Datei/);
});

test('install.sh: steht der neue Name schon da, fällt nur die alte Zeile weg; zweiter Lauf ändert nichts', { skip: !BASH && 'kein bash' }, () => {
  const r = runRewrite('GATEWAY_PORT=4200\nPFORTE_PORT=4100\nPORT=3000\n');
  assert.equal(r.after, 'GATEWAY_PORT=4200\nPORT=3000\n');
  const again = runRewrite(r.after);
  assert.equal(again.after, r.after);
  assert.equal(again.copy, null, 'ohne Änderung keine Kopie');
  assert.equal(again.out, '');
});

test('install.sh: eine Kopie, die schon da ist, wird nicht überschrieben', { skip: !BASH && 'kein bash' }, () => {
  const dir = tempDir('lh-env2-');
  const file = path.join(dir, 'gateway.env');
  fs.writeFileSync(file, 'PFORTE_AKTIV=1\n');
  fs.writeFileSync(`${file}.before-rename`, 'ERSTE KOPIE\n');
  apply(file);
  assert.equal(fs.readFileSync(`${file}.before-rename`, 'utf8'), 'ERSTE KOPIE\n');
  assert.equal(fs.readFileSync(file, 'utf8'), 'GATEWAY_ENABLED=1\n');
});

test('Gegenprobe: mit leerer Tabelle bleibt die Datei, wie sie ist (dann wäre der Test mit den neuen Namen rot)', { skip: !BASH && 'kein bash' }, () => {
  const empty = path.join(tempDir('lh-envt-'), 'empty.tsv').replace(/\\/g, '/');
  fs.writeFileSync(empty, '# leer\n');
  const r = runRewrite(OLD_FILE, empty);
  assert.equal(r.after, OLD_FILE);
  assert.equal(r.copy, null);
});

/** The update run of install.sh: the block that prepares the app settings file, and the function for the gateway settings. */
const APP_SETTINGS = /\nif \[ ! -f "\$ENV_FILE" \]; then[^]*?\nenv_file_rewrite "\$ENV_FILE"[^\n]*/.exec(SCRIPT_REWRITE)?.[0] ?? '';
const GATEWAY_CONFIG = /\ngateway_config\(\) \{[^]*?\n\}\n/.exec(SCRIPT_REWRITE)?.[0] ?? '';

test('update: install.sh stellt beide Einstellungsdateien um, /etc/default/layerholm und pforte.env', { skip: !BASH && 'kein bash' }, () => {
  const dir = tempDir('lh-envrun-').replace(/\\/g, '/');
  fs.writeFileSync(`${dir}/app.env`, 'PFORTE_AKTIV=1\n');
  fs.writeFileSync(`${dir}/gateway.env`, 'PFORTE_PORT=4100\n');
  const vars = [`ENV_FILE='${dir}/app.env'; GATEWAY_ENV_FILE='${dir}/gateway.env'; DATA_DIR='${dir}'`, 'SFX_RENAME=.before-rename; GATEWAY_NAME=x',
    'chown() { :; }; gateway_append() { :; }; gateway_app_data() { :; }'].join('\n');
  fs.writeFileSync(`${dir}/run.sh`, `set -euo pipefail\n${vars}\n${BLOCK}\n${APP_SETTINGS}\n${GATEWAY_CONFIG}\ngateway_config\n`);
  const r = spawnSync('bash', [`${dir}/run.sh`], { timeout: 300000, encoding: 'utf8', env: { ...process.env, LEGACY_ENV_FILE: TSV_REWRITE } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(fs.readFileSync(`${dir}/app.env`, 'utf8'), 'GATEWAY_ENABLED=1\n');
  assert.equal(fs.readFileSync(`${dir}/gateway.env`, 'utf8'), 'GATEWAY_PORT=4100\n');
});

// source guard: forbidden pattern, these installers must not write an old variable name (the list of old names is the shipped table)
test('Windows-Setup, Docker und Home Assistant schreiben keine alten Namen der Umgebungsvariablen', () => {
  const old = fs.readFileSync(path.join(APP, 'shared', 'legacy-env.tsv'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t')[0]);
  assert.ok(old.length > 20, 'Tabelle gelesen');
  const places = ['layerholm/docker-compose.yml', 'layerholm/Dockerfile', 'layerholm/start-windows.cmd', 'layerholm/start-windows.ps1', 'tools/windows/layerholm.iss',
    'tools/windows/build.ps1', 'homeassistant'];
  /** @param {string} p @returns {string[]} */
  const filesOf = (p) => (fs.statSync(path.join(ROOT, p)).isDirectory() ? fs.readdirSync(path.join(ROOT, p), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)) : [path.join(ROOT, p)]);
  for (const f of places.flatMap(filesOf)) {
    const text = fs.readFileSync(f, 'utf8');
    for (const name of old) assert.equal(new RegExp(`\\b${name}\\b`).test(text), false, `${path.relative(ROOT, f)} enthält ${name}`);
  }
});

// ---------- install gateway env ----------
// Audit run 12, a12b-4: install.sh passed host and port from gateway.env unfiltered to curl (health call) and into the settings file (GATEWAY_URL).
// gateway.env belongs to the gateway user. Now only a valid host counts (letters, digits, . : -) and a port from 1 to 65535, otherwise the default.
// Counter-check: gateway_healthy without host_valid/port_check (old state) calls the address from gateway.env -> test "curl" red.

const SCRIPT_GATEWAY = fs.readFileSync(new URL('../../layerholm/install.sh', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SKIP_GATEWAY = { skip: !BASH && 'kein bash' };

/**
 * A shell function from install.sh (single-line or up to the closing brace in column 1).
 * @param {string} name Name of the function
 * @returns {string} source text
 */
function fnGateway(name) {
  const start = SCRIPT_GATEWAY.indexOf(`\n${name}() {`) + 1;
  // source guard: precondition only: the function must be found in install.sh to be cut out; the tests below run it in bash
  assert.ok(start > 0, `${name} fehlt in install.sh`);
  const lineEnd = SCRIPT_GATEWAY.indexOf('\n', start);
  if (SCRIPT_GATEWAY.slice(start, lineEnd).trimEnd().endsWith('}')) return SCRIPT_GATEWAY.slice(start, lineEnd);
  return SCRIPT_GATEWAY.slice(start, SCRIPT_GATEWAY.indexOf('\n}\n', start) + 2);
}
const FUNCTIONS = ['legacy_old_name', 'gateway_value', 'host_valid', 'port_check', 'gateway_healthy', 'healthy'].map(fnGateway).join('\n');
const TSV_GATEWAY = new URL('../../layerholm/shared/legacy-env.tsv', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

/**
 * Run shell lines with the functions and a gateway.env.
 * @param {string} envText Content of gateway.env
 * @param {string} lines Call
 * @returns {{ out: string, calls: string }} Output and the calls of curl
 */
function runGateway(envText, lines) {
  const dir = tempDir('lh-genv-').replace(/\\/g, '/');
  fs.writeFileSync(`${dir}/gateway.env`, envText);
  const script = `set -u\nLEGACY_TSV='${TSV_GATEWAY}'\nGATEWAY_ENV_FILE='${dir}/gateway.env'\nGATEWAY_NAME=x; GATEWAY_PROBE_SECONDS=30\n`
    // a success ends the wait at once; the window only has to be wide enough for the slow process starts of Git Bash under load
    + `gw_service() { echo layerholm-gateway; }\n`
    + `systemctl() { case "$1" in is-active) return 0 ;; show) echo 0 ;; esac; }\nsleep() { :; }\n`
    + `curl() { echo "$*" >> '${dir}/curl.log'; return 0; }\n${FUNCTIONS}\n${lines}\n`;
  fs.writeFileSync(`${dir}/run.sh`, script);
  const r = spawnSync('bash', [`${dir}/run.sh`], { timeout: 300000, encoding: 'utf8' });
  const log = `${dir}/curl.log`;
  return { out: r.stdout + r.stderr, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '' };
}

test('port_check: nur Zahlen von 1 bis 65535, sonst 3101', SKIP_GATEWAY, () => {
  const ports = ['3101', '4000', '65535', '65536', '0', '', '99999', '123456', '3101 -o /tmp/x', '08', '-1', '4000;id'];
  const out = runGateway('', ports.map((p) => `port_check '${p}'`).join('\n')).out.trim().split('\n');
  assert.deepEqual(out, ['3101', '4000', '65535', '3101', '3101', '3101', '3101', '3101', '3101', '3101', '3101', '3101']);
});

test('host_valid: Namen und Adressen gehen durch, alles mit Sonderzeichen nicht', SKIP_GATEWAY, () => {
  const good = ['', '127.0.0.1', '::1', 'gateway-1.lan', 'fe80::1'];
  const bad = ['127.0.0.1/../x', 'a b', '$(id)', 'a;b', "a'b", 'x`id`', 'h?x=1', 'h@evil', '[::1]'];
  const lines = [...good, ...bad].map((h) => `host_valid '${h.replace(/'/g, "'\\''")}' && echo yes || echo no`).join('\n');
  const out = runGateway('', lines).out.trim().split('\n');
  assert.deepEqual(out, [...good.map(() => 'yes'), ...bad.map(() => 'no')]);
});

test('curl: gateway_healthy ruft bei ungültigem Host und Port die Vorgabe 127.0.0.1:3101 auf, nie den Wert aus gateway.env', SKIP_GATEWAY, () => {
  const r = runGateway('GATEWAY_SYNC_HOST=evil.example/x?\nGATEWAY_SYNC_PORT=80/../admin\n', 'gateway_healthy && echo healthy');
  assert.match(r.out, /healthy/);
  assert.match(r.calls, /http:\/\/127\.0\.0\.1:3101\/health/);
  assert.doesNotMatch(r.calls, /evil|admin/);
});

test('Gegenprobe: gültige Werte aus gateway.env gelten (Host 127.0.0.2, Port 4101)', SKIP_GATEWAY, () => {
  const r = runGateway('GATEWAY_SYNC_HOST=127.0.0.2\nGATEWAY_SYNC_PORT=4101\n', 'gateway_healthy && echo healthy');
  assert.match(r.calls, /http:\/\/127\.0\.0\.2:4101\/health/);
});

// The wait time counts whole seconds from before the settings are read; on a loaded machine that reading took longer than the wait time, curl was
// never called and the test above was red. `systemctl show` stands for every slow step before the first probe.
test('a slow machine: the wait time is over before the first probe, one probe still happens (gateway and app)', SKIP_GATEWAY, () => {
  const slow = 'systemctl() { case "$1" in is-active) return 0 ;; show) command sleep 3; echo 0 ;; esac; }';
  const r = runGateway('GATEWAY_SYNC_PORT=4101\n', `${slow}\ngateway_healthy && echo healthy`);
  assert.match(r.out, /healthy/, r.out);
  assert.match(r.calls, /:4101\/health/);
  const app = runGateway('', `${slow}\nNAME=x STABLE_SECONDS=0\nhealthy 3000 2 && echo healthy`);
  assert.match(app.out, /healthy/, app.out);
  assert.match(app.calls, /:3000\/health/);
});

/** What gateway_key writes into the app's settings for this gateway.env (file and helper steps are stand-ins). @param {string} envText @returns {string} */
function written(envText) {
  const stubs = 'GATEWAY_KEY_FILE=$GATEWAY_ENV_FILE; GATEWAY_APP_KEY=app.key; ENV_FILE=app.env; NAME=x\n'
    + 'cmp() { return 0; }\ngateway_append() { echo "SET $2=$3"; }\n';
  return runGateway(envText, `${stubs}${fnGateway('gateway_key')}\ngateway_key`).out;
}

test('gateway_key writes the address of the app only from a valid host and port', SKIP_GATEWAY, () => {
  assert.match(written('GATEWAY_SYNC_PORT=4101\n'), /SET GATEWAY_URL=http:\/\/127\.0\.0\.1:4101$/m);
  assert.match(written('GATEWAY_SYNC_PORT=80/../admin\n'), /SET GATEWAY_URL=http:\/\/127\.0\.0\.1:3101$/m);
  const bad = written('GATEWAY_SYNC_HOST=a;b\n');
  assert.match(bad, /sieht nicht gültig aus/);
  assert.doesNotMatch(bad, /SET GATEWAY_URL/);
});

test('the guest port shown at the end of the installation is a number, else the default', SKIP_GATEWAY, () => {
  const line = SCRIPT_GATEWAY.split('\n').find((l) => l.trim().startsWith('GATEWAY_PORT_SHOWN="$(gateway_value GATEWAY_PORT)"')) || '';
  /** Port the installer shows for this gateway.env. @returns {string} */
  const shown = (/** @type {string} */ envText) => runGateway(envText, `${line.trim()}\necho "$GATEWAY_PORT_SHOWN"`).out.trim();
  assert.equal(shown('GATEWAY_PORT=4100\n'), '4100');
  assert.equal(shown('GATEWAY_PORT=4100;id\n'), '3100');
});
