// What someone sees at the first installation: install.sh takes the clone as it is (version written), no locale warnings, the setup code at the
// very end (install.sh and proxmox-install.sh), the Windows start moves the library with -Data and names the right switch for a taken port,
// and the guides say the current menu names, the download place and the autostart of the container. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import '../legacy/alias-file.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { BASH } from './shell-probe.helpers.mjs';
import { versionRead } from '../../layerholm/lib/core/version.js';
import { portProblem } from '../../layerholm/shared/port-open.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** A text of the repository with LF. @param {string} rel @returns {string} */
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const INSTALL = read('layerholm/install.sh');
/** Path with forward slashes. @param {string} p @returns {string} */
const slash = (p) => p.replace(/\\/g, '/');
const opts = { skip: !BASH && 'no bash' };

/** Run a bash script text. @param {string} text @returns {{ status: number|null, stdout: string, stderr: string, dir: string }} */
function bash(text) {
  const dir = slash(tempDir('lh-first-'));
  fs.writeFileSync(`${dir}/run.sh`, text);
  const r = spawnSync('bash', [`${dir}/run.sh`], { timeout: 300000, encoding: 'utf8', cwd: dir });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, dir };
}

// source guard: the step is cut out of install.sh and run; the positions only find it
test('install.sh from a clone or source ZIP writes the version file of the new program', opts, () => {
  const src = slash(tempDir('lh-src-')), target = slash(tempDir('lh-new-'));
  for (const f of ['server.js', 'lib/core/version.js', 'lib/core/update-release.js', 'shared/cut-text.js']) {
    fs.mkdirSync(path.dirname(`${src}/${f}`), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'layerholm', f), `${src}/${f}`);
  }
  fs.writeFileSync(`${src}/package.json`, '{"type":"module"}');
  const from = INSTALL.indexOf('    { if [ -f "$SRC_DIR/lib/core/version.js" ]');
  assert.ok(from > 0, 'install.sh writes no version');
  const step = INSTALL.slice(from, INSTALL.indexOf('fi; } &&', from) + 'fi; }'.length);
  const r = bash(`set -eu\nSRC_DIR='${src}'; NEW_DIR='${target}'\n${step}\n`);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(`${target}/VERSION`, 'utf8').trim(), versionRead(src));
});

// source guard: https-setup.sh cannot run without a real server
test('install.sh and https-setup.sh set a language every Debian knows', opts, () => {
  const dir = slash(tempDir('lh-lang-'));
  const r = bash(`export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8\nid() { printf %s "\${LANG:-} \${LC_ALL:-}" > '${dir}/lang'; echo 1000; }\nexport -f id\n`
    + `bash '${slash(ROOT)}layerholm/install.sh' || true\n`);
  assert.equal(fs.readFileSync(`${dir}/lang`, 'utf8'), 'C.UTF-8 C.UTF-8', r.stdout + r.stderr);
  assert.match(read('layerholm/https-setup.sh'), /^export LANG=C\.UTF-8 LC_ALL=C\.UTF-8 /m);
});

test('install.sh: the setup code and the address are the last lines', opts, () => {
  const from = INSTALL.indexOf('VERSION_TEXT="$(cat');
  const closing = INSTALL.slice(from, INSTALL.indexOf('\nfi\n', from) + 4);
  const data = slash(tempDir('lh-code-'));
  fs.writeFileSync(`${data}/setup-code.txt`, 'ABCD-1234\n');
  const r = bash(`set -eu\nAPP_DIR='${data}'; DATA_DIR='${data}'; NAME=x; PROXY_OK=0; PORT=3000; IP=10.0.0.1; SMB_PW=x; ENV_FILE=/e\n`
    + `GATEWAY_ENV_FILE='${data}/none'; GW_ENV_OLD=old.env; PREVIOUS_DIR='${data}'\nsystemctl() { return 0; }\nhostname() { echo werkstatt; }\n${closing}`);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split('\n').slice(-4);
  assert.match(lines[0], /^Einrichtungscode für das erste Konto: {2}ABCD-1234$/);
  assert.match(lines[1], /Adresse: {2}http:\/\/10\.0\.0\.1:3000$/);
  assert.match(lines[2], /Fertiger Link mit Einrichtungscode: {2}http:\/\/10\.0\.0\.1:3000\/#setup-code=ABCD-1234$/);
});

/** What install.sh prints at its end, as printf arguments */
const INSTALL_SAYS = [
  "'Fertig! Layerholm v9 läuft unter:  http://layerholm.local:3000'",
  "'                         sonst:  http://10.0.0.9:3000'",
  "'Daten liegen in: /var/lib/layerholm'",
  "'Einrichtungscode für das erste Konto:  ABCD-12342J'",
  "'   Adresse:  http://10.0.0.9:3000'",
  "'   Fertiger Link mit Einrichtungscode:  http://10.0.0.9:3000/#setup-code=ABCD-12342J'",
  "'   Der Browser fragt ihn beim ersten Öffnen.'",
].join(' ');

test('proxmox-install.sh: ends with address and setup code, only the characters of a code', opts, () => {
  const dir = slash(tempDir('lh-pve-'));
  fs.mkdirSync(`${dir}/layerholm`);
  fs.writeFileSync(`${dir}/layerholm/install.sh`, '# stand-in\n');
  assert.equal(spawnSync('tar', ['-czf', 'layerholm.tar.gz', 'layerholm'], { cwd: dir, timeout: 300000 }).status, 0);
  const stubs = `id() { echo 0; }\nsleep() { :; }\npveam() { [ "$1" = list ] && echo local:vztmpl/debian-12-standard_1_amd64.tar.zst; return 0; }
pvesm() { printf 'Name Type Status\\nlocal dir active\\n'; }\npvesh() { echo 105; }\nqm() { return 1; }\nip() { return 0; }
pct() { case "$1" in status) return 1 ;; exec) pct_exec "$*" ;; esac; return 0; }
pct_exec() { case "$1" in *'hostname -I'*) echo 10.0.0.9 ;; *install.sh*) printf '%s\\n' ${INSTALL_SAYS} ;; *setup-code*) printf 'ABCD-1234\\033[2J\\n' ;; esac; }
export -f id sleep pveam pvesm pvesh qm ip pct pct_exec`;
  const r = bash(`${stubs}\nYES=1 PACKAGE='${dir}/layerholm.tar.gz' bash '${slash(ROOT)}tools/proxmox/proxmox-install.sh' </dev/null\n`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const lines = r.stdout.trim().split('\n').slice(-7);
  assert.ok(lines.some((l) => /http:\/\/10\.0\.0\.9:3000/.test(l)), r.stdout);
  assert.ok(lines.includes('  Einrichtungscode:   ABCD-12342J'), r.stdout);
  assert.ok(lines.includes('  Fertiger Link mit Einrichtungscode:  http://10.0.0.9:3000/#setup-code=ABCD-12342J'), r.stdout);
  assert.doesNotMatch(r.stdout, /\u001b\[2J/);
  // address, code and link stand once: the lines of install.sh with them are left out, the rest of its output stays
  for (const once of [/Einrichtungscode( für das erste Konto)?: +ABCD/g, /#setup-code=/g, /Im Browser öffnen:/g]) assert.equal(r.stdout.match(once)?.length, 1, r.stdout);
  assert.doesNotMatch(r.stdout, /sonst: {2}http|läuft unter|Adresse:/);
  assert.match(r.stdout, /^ {4}Fertig! Layerholm v9 ist installiert\.$/m);
  assert.match(r.stdout, /^ {4}Daten liegen in: /m);
});

// source guard: the script starts the app, which cannot run here
test('start-windows.ps1: a taken port names the switch of the start script, the browser stays closed', () => {
  const error = /** @type {NodeJS.ErrnoException} */ (Object.assign(new Error('x'), { code: 'EADDRINUSE' }));
  const where = { port: 3000, host: '0.0.0.0', portName: 'PORT', hostName: 'HOST' };
  assert.match(portProblem(error, where), /stelle mit PORT einen anderen Port ein/);
  process.env.LAYERHOLM_STARTER = 'start-windows';
  try {
    assert.match(portProblem(error, where), /start-windows\.cmd -Port 3001/);
    assert.match(portProblem(error, { ...where, portName: 'HTTPS_PORT' }), /start-windows\.cmd -Setup/);
  } finally { delete process.env.LAYERHOLM_STARTER; }
  const script = read('layerholm/start-windows.ps1');
  assert.match(script, /\$env:LAYERHOLM_STARTER = 'start-windows'/);
  assert.match(script, /if \(-not \$NoBrowser -and -not \$taken\) \{ Start-Job/);
  assert.doesNotMatch(script, /den Port oben weiterleiten/);
  assert.match(script, /den HTTPS-Port in diesem Kasten weiterleiten/);
});

test('start-windows.ps1: -Data moves a library that lay inside the old data folder, an own one stays', { skip: process.platform !== 'win32' && 'Windows' }, () => {
  const source = read('layerholm/start-windows.ps1');
  const resolve = source.slice(source.indexOf('function Resolve-Target'), source.indexOf('# ---------- setup window'));
  const block = source.slice(source.indexOf('# Values on the command line take precedence'), source.indexOf('if ($Port) { $cfg.port'));
  const root = tempDir('lh-lib-');
  /** A path in the practice folder. @param {string} f @returns {string} */
  const d = (f) => path.join(root, f);
  /** Library after a later start with -Data. @param {string} library stored @returns {string} */
  const run = (library) => {
    fs.writeFileSync(d('r.ps1'), `\uFEFFfunction Get-OldName { '' }\n$Data = '${d('B')}'; $Library = ''; $known = $true\n`
      + `$cfg = @{ data = '${d('A')}'; library = '${library}' }\n${resolve}\n${block}\n$cfg.library\n`);
    return spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', d('r.ps1')], { encoding: 'utf8', timeout: 300000 }).stdout.trim();
  };
  assert.equal(run(d('A\\library')), d('B\\library'));
  assert.equal(run(d('models')), d('models'));
});

test('start-windows.ps1: the setup window moves the library along too', () => {
  // source guard: the window needs a desktop
  assert.match(read('layerholm/start-windows.ps1'), /\$inside = @\(.*\(Join-Path \$cfg\.data 'library'\)\) -contains/);
});

const GUIDES = ['README.md', 'docs/quickstart.md', 'docs/setup.md', 'docs/handbook.md', 'docs/introduction.md', 'layerholm/INSTALLATION.md',
  'layerholm/OPERATION.md', 'layerholm/LEGACY-NAMES.md',
  'homeassistant/layerholm/DOCS.md'];

// source guard: the guide texts are the thing under test
test('guides: Home Assistant apps (formerly add-ons) at the first mention, every old menu path next to the new one', () => {
  for (const file of GUIDES) {
    const text = read(file), first = text.indexOf('Add-on');
    assert.ok(first < 0 || text.slice(0, first).endsWith('früher ') || text.slice(0, first).endsWith('früher *'), `${file}: ${text.slice(first - 60, first + 20)}`);
    for (const line of text.split('\n').filter((l) => l.includes('Einstellungen › Add-ons'))) assert.match(line, /Einstellungen › Apps/, `${file}: ${line}`);
  }
});

// source guard: the guide text is the thing under test
test('INSTALLATION.md: where the files come from, and the container starts with the host', () => {
  const text = read('layerholm/INSTALLATION.md');
  assert.ok(text.indexOf('/releases/latest') >= 0 && text.indexOf('/releases/latest') < text.indexOf('\n## Windows'), 'download place before the ways');
  const operation = read('layerholm/OPERATION.md');
  assert.match(operation.slice(operation.indexOf('### Container in Proxmox von Hand'), operation.indexOf('### App in den Container')), /Beim Booten starten\*\* auf \*\*Ja/);
});
