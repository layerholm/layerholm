// Package 1 (names in the scripts): the old names of switches, provider names, keys and folders live in layerholm/legacy/aliases-p1.tsv, not in the scripts.
// Every test has a counter-proof: without its row in the table (or without the table) the old name no longer works.
// Run: node --test tests/unit/script-legacy-p1.test.mjs   (without bash or PowerShell the matching tests are skipped)
// german-all: allow legacy names (the tests call the scripts with the old German names on purpose)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { legacyNamesOf } from '../../layerholm/lib/library/library-legacy.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { BASH, PS } from './shell-probe.helpers.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TABLE = path.join(ROOT, 'layerholm', 'legacy', 'aliases-p1.tsv');

/** @param {string} p path @returns {string} with forward slashes (for bash) */
const slash = (p) => p.replace(/\\/g, '/');
/** @returns {string} a new empty folder */
const tmpDir = () => tempDir('lh-p1-');
/**
 * The table without the rows of one kind and old name.
 * @param {string} kind kind column
 * @param {string} old old name column
 * @returns {string} table text
 */
function without(kind, old) {
  return fs.readFileSync(TABLE, 'utf8').split(/\r?\n/).filter((l) => !l.startsWith(`${kind}\t${old}\t`)).join('\n');
}
/**
 * Folder with a copy of a script and a legacy/ folder holding the given table.
 * @param {string} script path of the script in the repository
 * @param {string|null} table table text, or null for no table at all
 * @param {string} [tableName] file name of the table
 * @returns {string} path of the copied script
 */
function copyWithTable(script, table, tableName = 'aliases-p1.tsv') {
  const dir = tmpDir();
  const target = path.join(dir, path.basename(script));
  fs.copyFileSync(path.join(ROOT, script), target);
  if (table !== null) { fs.mkdirSync(path.join(dir, 'legacy')); fs.writeFileSync(path.join(dir, 'legacy', tableName), table); }
  return target;
}

// ---- install.sh: switches, environment variable, previous-version switches, values ----
const INSTALL = fs.readFileSync(path.join(ROOT, 'layerholm', 'install.sh'), 'utf8').replace(/\r\n/g, '\n');
const ALIAS_BLOCK = INSTALL.slice(INSTALL.indexOf('# Old names of package 1'), INSTALL.indexOf('\nalias_env\n'));

/**
 * Run helpers of install.sh against a table.
 * @param {string} table table text
 * @param {string} code shell code after the helpers
 * @returns {string} output
 */
function helpers(table, code) {
  const dir = tmpDir();
  const file = path.join(dir, 'aliases.tsv');
  fs.writeFileSync(file, table);
  const r = spawnSync('bash', ['-c', `set -euo pipefail\n${ALIAS_BLOCK}\n${code}`], { timeout: 300000, encoding: 'utf8', env: { ...process.env, LEGACY_ALIAS_FILE: slash(file) } });
  return `${r.stdout}${r.stderr}`.trim();
}

test('install.sh: the old switches map to the new ones through the table (kind flag)', { skip: !BASH && 'no bash' }, () => {
  const table = fs.readFileSync(TABLE, 'utf8');
  for (const [old, now] of [['--zurueck', '--rollback'], ['--entfernen', '--remove'], ['--daten-behalten', '--keep-data'], ['--ja', '--yes']]) {
    assert.equal(helpers(table, `alias_new flag ${old}`), now, old);
    assert.equal(helpers(table, `alias_new flag ${now}`), now, `${now} stays`);
    // counter-proof: without the row the old name stays what it is, so install.sh would not know it
    assert.equal(helpers(without('flag', old), `alias_new flag ${old}`), old, `without the row ${old} stays`);
  }
});

test('install.sh: the switches of an older names tool come from the table (--vorige, --pruefen)', { skip: !BASH && 'no bash' }, () => {
  const table = fs.readFileSync(TABLE, 'utf8');
  assert.equal(helpers(table, 'alias_old flag --previous'), '--vorige');
  assert.equal(helpers(table, 'alias_old flag --check'), '--pruefen');
  assert.equal(helpers(without('flag', '--vorige'), 'alias_old flag --previous'), '', 'counter-proof: no row, no old name');
});

test('install.sh: an old value of a switch (ja, an) counts as on; without the rows it does not', { skip: !BASH && 'no bash' }, () => {
  const table = fs.readFileSync(TABLE, 'utf8');
  const call = 'gateway_on() { case "$(alias_new value "${1,,}")" in 1|true|yes|on) return 0 ;; esac; return 1; }; gateway_on ja && echo on || echo off';
  assert.equal(helpers(table, call), 'on');
  assert.equal(helpers(without('value', 'ja'), call), 'off', 'counter-proof');
});

test('install.sh: the old folder names of the data folder come from the table (kind dir)', { skip: !BASH && 'no bash' }, () => {
  const table = fs.readFileSync(TABLE, 'utf8');
  assert.equal(helpers(table, 'alias_old dir printfiles'), 'druckdateien');
  assert.equal(helpers(table, 'alias_old dir library'), 'bibliothek');
  assert.equal(helpers(without('dir', 'druckdateien'), 'alias_old dir printfiles'), '', 'counter-proof');
});

// ---- https-setup.sh: old provider name ----
/**
 * Run https-setup.sh with a provider name in an exercise folder.
 * @param {string} script script path
 * @param {string} provider provider name
 * @returns {{ status: number|null, out: string, caddyfile: string }}
 */
function httpsSetup(script, provider) {
  const dir = tmpDir();
  const crt = `${slash(dir)}/a.crt`, key = `${slash(dir)}/a.key`, cf = `${slash(dir)}/Caddyfile`;
  fs.writeFileSync(crt, '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n');
  fs.writeFileSync(key, '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n');
  fs.writeFileSync(cf, '');
  const stubs = 'caddy() { return 0; }; systemctl() { return 0; }; hostname() { echo 192.168.0.5; }; export -f caddy systemctl hostname; ';
  const r = spawnSync('bash', ['-c', `${stubs}bash "${slash(script)}" ${provider}`], { timeout: 300000,
    input: `neu.example.de\n${crt}\n${key}\n`, encoding: 'utf8', env: { ...process.env, LAYERHOLM_TEST: '1', CADDYFILE: cf, CERT_DIR: `${slash(dir)}/certs` },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}`, caddyfile: fs.readFileSync(cf, 'utf8') };
}

test('https-setup.sh: the old provider name dateien still works and says which name to use', { skip: !BASH && 'no bash' }, () => {
  const r = httpsSetup(copyWithTable('layerholm/https-setup.sh', fs.readFileSync(TABLE, 'utf8')), 'dateien');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /dateien ist veraltet, bitte files verwenden/);
  assert.match(r.caddyfile, /neu\.example\.de/);
});

test('https-setup.sh (counter-proof): without the row the old provider name is refused', { skip: !BASH && 'no bash' }, () => {
  const r = httpsSetup(copyWithTable('layerholm/https-setup.sh', without('arg', 'dateien')), 'dateien');
  assert.notEqual(r.status, 0, r.out);
  assert.doesNotMatch(r.caddyfile, /neu\.example\.de/);
});

// ---- gateway-https.sh: old switch '--trocken' ----
/**
 * Run gateway-https.sh in an exercise root with a settings file.
 * @param {string} script script path
 * @param {string} flag second argument
 * @returns {{ out: string, env: string }}
 */
function gatewayHttps(script, flag) {
  const root = tmpDir();
  const folder = path.join(root, 'var', 'lib', 'layerholm-gateway');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'gateway.env'), 'GATEWAY_ENABLED=1\n');
  const r = spawnSync('bash', [slash(script), 'gaeste.example.de', flag], { timeout: 300000,
    encoding: 'utf8', env: { ...process.env, LAYERHOLM_ROOT: slash(root), DATA_DIR: '' } });
  return { out: `${r.stdout}${r.stderr}`, env: fs.readFileSync(path.join(folder, 'gateway.env'), 'utf8') };
}
const GATEWAY_TABLE = fs.readFileSync(path.join(ROOT, 'layerholm', 'gateway', 'legacy', 'aliases-p1.tsv'), 'utf8');

// source guard: false hit. gateway-https.sh runs in bash (gatewayHttps); what is checked is its output and the settings file it wrote
test('gateway-https.sh: the old switch --trocken works as --dry-run and changes nothing', { skip: !BASH && 'no bash' }, () => {
  const r = gatewayHttps(copyWithTable('layerholm/gateway/gateway-https.sh', GATEWAY_TABLE), '--trocken');
  assert.match(r.out, /--trocken ist veraltet, bitte --dry-run verwenden/);
  assert.match(r.out, /Trockenlauf/);
  assert.equal(r.env, 'GATEWAY_ENABLED=1\n');
});

// source guard: false hit. gateway-https.sh runs in bash (gatewayHttps); what is checked is its output and the settings file it wrote
test('gateway-https.sh (counter-proof): without the row --trocken is no dry run and the file is changed', { skip: !BASH && 'no bash' }, () => {
  const table = GATEWAY_TABLE.split('\n').filter((l) => !l.startsWith('flag\t--trocken\t')).join('\n');
  const r = gatewayHttps(copyWithTable('layerholm/gateway/gateway-https.sh', table), '--trocken');
  assert.doesNotMatch(r.out, /Trockenlauf/);
  assert.match(r.env, /GATEWAY_PROXY=1/);
});

// ---- start-windows.ps1 / uninstall-windows.ps1: old switches and old keys in installation.json ----
/**
 * The head of a PowerShell script (parameters and the table lookup) up to the line where the script folder is read.
 * @param {string} rel script path in the repository
 * @returns {string} script text
 */
function head(rel) {
  const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  return text.slice(text.indexOf('param('), text.indexOf('$App = $PSScriptRoot'));
}
/**
 * Run a PowerShell script made of the head of a script, optional code and an output line.
 * @param {string} rel script path in the repository
 * @param {string|null} table table text, or null for none
 * @param {string} body code after the head
 * @param {string[]} args arguments
 * @returns {{ status: number|null, out: string }}
 */
function powershell(rel, table, body, args) {
  const dir = tmpDir();
  if (table !== null) { fs.mkdirSync(path.join(dir, 'legacy')); fs.writeFileSync(path.join(dir, 'legacy', 'aliases-p1.tsv'), table); }
  const file = path.join(dir, 'probe.ps1');
  fs.writeFileSync(file, `${head(rel)}\n${body}\n`);
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, ...args], { timeout: 300000, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
const START_OUT = 'Write-Output "Data=$Data|Library=$Library|Port=$Port|NoBrowser=$($NoBrowser.IsPresent)|NoDialog=$($NoDialog.IsPresent)|Setup=$($Setup.IsPresent)"';

test('start-windows.ps1: the old switches work through the table and the new ones run as before', { skip: !PS && 'no PowerShell' }, () => {
  const table = fs.readFileSync(TABLE, 'utf8');
  const old = powershell('layerholm/start-windows.ps1', table, START_OUT,
    ['-Daten', 'D:\\x', '-Bibliothek', 'E:\\y', '-KeinBrowser', '-KeinDialog', '-Einrichten', '-Port', '3005']);
  assert.match(old.out, /Data=D:\\x\|Library=E:\\y\|Port=3005\|NoBrowser=True\|NoDialog=True\|Setup=True/);
  assert.match(old.out, /Der Schalter -Daten ist veraltet|Data=/);
  const now = powershell('layerholm/start-windows.ps1', table, START_OUT, ['-Data', 'D:\\x', '-NoBrowser']);
  assert.match(now.out, /Data=D:\\x\|Library=\|Port=0\|NoBrowser=True\|NoDialog=False\|Setup=False/);
  const none = powershell('layerholm/start-windows.ps1', table, START_OUT, []);
  assert.match(none.out, /^Data=\|Library=\|Port=0\|NoBrowser=False\|NoDialog=False\|Setup=False\s*$/, 'a start without switches must not trip over the empty remaining arguments');
  const bare = powershell('layerholm/uninstall-windows.ps1', table, 'Write-Output "ok$($Yes.IsPresent)"', []);
  assert.match(bare.out, /okFalse/);
});

test('start-windows.ps1 (counter-proof): without the row the old switch is an error', { skip: !PS && 'no PowerShell' }, () => {
  const r = powershell('layerholm/start-windows.ps1', without('flag', '-KeinBrowser'), START_OUT, ['-KeinBrowser']);
  assert.match(r.out, /Unbekannter Parameter: -KeinBrowser/);
  const noTable = powershell('layerholm/start-windows.ps1', null, START_OUT, ['-Daten', 'D:\\x']);
  assert.match(noTable.out, /Unbekannter Parameter: -Daten/);
});

test('uninstall-windows.ps1: the old switches -Ja, -DatenBehalten, -NodeEntfernen work through the table', { skip: !PS && 'no PowerShell' }, () => {
  const out = 'Write-Output "Yes=$($Yes.IsPresent)|KeepData=$($KeepData.IsPresent)|RemoveNode=$($RemoveNode.IsPresent)"';
  const r = powershell('layerholm/uninstall-windows.ps1', fs.readFileSync(TABLE, 'utf8'), out, ['-Ja', '-DatenBehalten', '-NodeEntfernen']);
  assert.match(r.out, /Yes=True\|KeepData=True\|RemoveNode=True/);
  const none = powershell('layerholm/uninstall-windows.ps1', without('flag', '-Ja'), out, ['-Ja']);
  assert.match(none.out, /Unbekannter Parameter: -Ja/);
});

/**
 * The block of start-windows.ps1 that reads installation.json, run with a given file.
 * @param {string|null} table table text
 * @param {object} json content of installation.json
 * @returns {string} output
 */
function readInstallation(table, json) {
  const text = fs.readFileSync(path.join(ROOT, 'layerholm', 'start-windows.ps1'), 'utf8');
  const block = text.slice(text.indexOf('$dataDefault ='), text.indexOf('if (-not $cfg.library)'));
  const file = path.join(tmpDir(), 'installation.json');
  fs.writeFileSync(file, JSON.stringify(json));
  const out = 'Write-Output "data=$($cfg.data)|library=$($cfg.library)|port=$($cfg.port)|keys=$((@($cfg.Keys) | Sort-Object) -join \',\')"';
  const code = `$InfoFile = '${file}'\n$env:LOCALAPPDATA = 'C:\\default'\n${block}\n${out}`;
  return powershell('layerholm/start-windows.ps1', table, code, []).out;
}

test('start-windows.ps1: installation.json is read with the new and the old keys; an old key was written later and wins; '
  + 'only new keys are kept', { skip: !PS && 'no PowerShell' }, () => {
  const table = fs.readFileSync(TABLE, 'utf8');
  const keys = 'keys=autostart,cert,data,firewall,firewall_set,https_port,key,library,port';
  const fresh = readInstallation(table, { data: 'D:\\neu', library: 'E:\\neu', port: 3010 });
  assert.match(fresh, /data=D:\\neu\|library=E:\\neu\|port=3010/);
  assert.ok(fresh.includes(keys), fresh);
  const old = readInstallation(table, { daten: 'D:\\alt', bibliothek: 'E:\\alt', port: 3011 });
  assert.match(old, /data=D:\\alt\|library=E:\\alt\|port=3011/);
  assert.ok(old.includes(keys), 'the written state has only the new keys');
  const both = readInstallation(table, { data: 'D:\\neu', daten: 'D:\\alt' });
  assert.match(both, /data=D:\\alt\|/);
});

test('start-windows.ps1 (counter-proof): without the key rows the old keys are ignored and the default folder is used', { skip: !PS && 'no PowerShell' }, () => {
  const table = fs.readFileSync(TABLE, 'utf8').split('\n').filter((l) => !l.startsWith('json-key\t')).join('\n');
  const r = readInstallation(table, { daten: 'D:\\alt', bibliothek: 'E:\\alt' });
  assert.match(r, /data=C:\\default\\Layerholm\|/);
});

// ---- library-storage.js: updateInstallationJson writes the new key and drops the old one ----
// source guard: false hit. The cut-out function is run with new Function against a real installation.json; the assert only reports a failed cut
test('library-storage.js: installation.json bekommt library, der alte Schlüssel bibliothek verschwindet (sonst gewönne er beim Lesen)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'layerholm', 'lib', 'library', 'library-storage.js'), 'utf8');
  const start = src.indexOf('function updateInstallationJson(dst) {');
  assert.ok(start > 0, 'function not found');
  const body = src.slice(start, src.indexOf('\n  }\n', start) + 4);
  const dir = tmpDir();
  const file = path.join(dir, 'installation.json');
  fs.writeFileSync(file, JSON.stringify({ data: 'D:\\x', bibliothek: 'E:\\alt', port: 3000 }));
  const run = new Function('fs', 'path', 'APP_DIR', 'legacyNamesOf', `${body}\nreturn updateInstallationJson;`)(fs, path, dir, legacyNamesOf);
  run('F:\\neu');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { data: 'D:\\x', port: 3000, library: 'F:\\neu' });
  // counter-proof: the old code kept writing the old key
  const oldBody = body.replace('info.library = dst;', 'info.bibliothek = dst;').replace(/for \(const old of legacyNamesOf[^\n]*\n/, '');
  fs.writeFileSync(file, JSON.stringify({ port: 3000 }));
  new Function('fs', 'path', 'APP_DIR', 'legacyNamesOf', `${oldBody}\nreturn updateInstallationJson;`)(fs, path, dir, legacyNamesOf)('F:\\neu');
  assert.ok('bibliothek' in JSON.parse(fs.readFileSync(file, 'utf8')));
});

// ---- install.sh: the old names on disk come from the table; a missing row stops the script (never an empty name near rm or mv) ----
const NEED_BLOCK = INSTALL.slice(INSTALL.indexOf('# Old names on disk come from the table'), INSTALL.indexOf('GW_FILES="${GW_FILES# }"') + 'GW_FILES="${GW_FILES# }"'.length);
/**
 * Run the block of old names against a table.
 * @param {string} table table text
 * @returns {{ status: number|null, out: string }}
 */
function needRun(table) {
  const file = path.join(tmpDir(), 'aliases.tsv');
  fs.writeFileSync(file, table);
  const echo = 'echo "$GW_NAME_OLD|$GW_SERVICE_OLD|$GW_FOLDER_OLD|$GW_ENV_OLD|$SFX_RENAME_OLD|$GW_FILES"';
  const r = spawnSync('bash', ['-c', `set -euo pipefail\n${ALIAS_BLOCK}\n${NEED_BLOCK}\n${echo}`],
    { timeout: 300000, encoding: 'utf8', env: { ...process.env, LEGACY_ALIAS_FILE: slash(file) } });
  return { status: r.status, out: `${r.stdout}${r.stderr}`.trim() };
}

test('install.sh: the old gateway names and copy suffixes are read from the table', { skip: !BASH && 'no bash' }, () => {
  const r = needRun(fs.readFileSync(TABLE, 'utf8'));
  assert.equal(r.status, 0, r.out);
  assert.equal(r.out, 'layerholm-pforte|layerholm-pforte|pforte|pforte.env|.vor-umbenennung|gateway.db-wal:pforte.db-wal '
    + 'gateway.db-shm:pforte.db-shm gateway.db:pforte.db sync-key.json:sync-schluessel.json separation.json:trennung.json files:dateien');
});

test('install.sh (counter-proof): a missing row or a missing table stops the script with exit 1 and a clear message', { skip: !BASH && 'no bash' }, () => {
  for (const [kind, old] of [['dir', 'layerholm-pforte'], ['service', 'layerholm-pforte'], ['file', 'pforte.env'], ['suffix', '.vor-umbenennung'], ['file', 'dateien']]) {
    const r = needRun(without(kind, old));
    assert.equal(r.status, 1, `${kind} ${old}: ${r.out}`);
    assert.match(r.out, /FEHLER: In .* fehlt der alte Name zu/);
  }
  const none = spawnSync('bash', ['-c', `set -euo pipefail\n${ALIAS_BLOCK}\n${NEED_BLOCK}\necho weiter`],
    { timeout: 300000, encoding: 'utf8', env: { ...process.env, LEGACY_ALIAS_FILE: slash(path.join(tmpDir(), 'missing.tsv')) } });
  assert.equal(none.status, 1);
  assert.doesNotMatch(none.stdout, /weiter/);
});
