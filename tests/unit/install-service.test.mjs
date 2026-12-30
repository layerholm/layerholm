// install.sh: service file, output, note about old names and update helper

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';
import { fileURLToPath } from 'node:url';
import { BASH } from './shell-probe.helpers.mjs';

// ---------- install service hardening ----------
// bt11-11 (D6): The service file of the app is hardened without blocking USB, camera or printers on the LAN, and the write paths are right.
// The section "Dienst einrichten" (set up service) from install.sh runs for real in bash (with env_wert) and writes the service file into a practice folder.
// Control check: delete a hardening line from install.sh → test "hardened" red; ReadWritePaths without the paths from the settings file →
// test "write paths" red.
// On real Linux the hardening is unchecked (systemd-analyze security layerholm).

const SCRIPT = fs.readFileSync(new URL('../../layerholm/install.sh', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const ENV_A = SCRIPT.indexOf('# env_value <name>');
const ENV_E = SCRIPT.indexOf('# healthy_target_read');
const SERVICE_A = SCRIPT.indexOf('echo "==> Dienst einrichten"');
const SERVICE_E = SCRIPT.indexOf('systemctl daemon-reload', SERVICE_A);
if (ENV_A < 0 || ENV_E < 0 || SERVICE_A < 0 || SERVICE_E < 0) throw new Error('install.sh: Abschnitt „Dienst einrichten“ oder env_wert fehlt');
const SKIP = { skip: !BASH && 'kein bash' };

/**
 * Path with forward slashes (for bash).
 * @param {string} p
 * @returns {string}
 */
function slash(p) { return p.replaceAll('\\', '/'); }

/**
 * Runs the service section and returns the written service file.
 * @param {string} envText contents of the settings file
 * @returns {{ serviceName: string, outText: string, status: number|null }}
 */
function serviceWrite(envText) {
  const w = tempDir('lh-dh-');
  const envFile = path.join(w, 'env');
  fs.writeFileSync(envFile, envText);
  const target = path.join(w, 'layerholm.service');
  const script = `set -euo pipefail
NAME=layerholm; APP_DIR=/opt/layerholm; DATA_DIR=/var/lib/layerholm; PRINT_DIR=/var/lib/layerholm/druckdateien
ENV_FILE='${slash(envFile)}'; UNIT_FILE='${slash(target)}'; UNIT_OLD='${slash(target)}.old'
${SCRIPT.slice(ENV_A, ENV_E)}
${SCRIPT.slice(SERVICE_A, SERVICE_E)}
`;
  const f = path.join(w, 'run.sh');
  fs.writeFileSync(f, script);
  const r = spawnSync('bash', [slash(f)], { timeout: 300000, encoding: 'utf8' });
  return { serviceName: fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '', outText: r.stdout + r.stderr, status: r.status };
}

test('Dienstdatei der App ist gehärtet (D6) und sperrt weder USB noch Netz noch Rechte, die der Betrieb braucht', SKIP, () => {
  const r = serviceWrite('PORT=3000\n');
  assert.equal(r.status, 0, r.outText);
  for (const z of ['NoNewPrivileges=true', 'ProtectSystem=strict', 'ProtectHome=true', 'PrivateTmp=true', 'ProtectKernelTunables=true',
    'ProtectKernelModules=true', 'ProtectKernelLogs=true', 'RestrictSUIDSGID=true', 'LockPersonality=true']) {
    assert.match(r.serviceName, new RegExp(`^${z}$`, 'm'), `fehlt: ${z}`);
  }
  for (const forbidden of ['PrivateDevices', 'RestrictAddressFamilies', 'IPAddressDeny', 'CapabilityBoundingSet', 'PrivateNetwork', 'DevicePolicy']) {
    assert.doesNotMatch(r.serviceName, new RegExp(`^${forbidden}=`, 'm'), `${forbidden} würde USB, Kamera, Drucker im LAN oder Samba stören`);
  }
});

test('Schreibpfade: Datenordner und Druckordner, dazu Ordner aus der Einstellungsdatei; fehlende Ordner stoppen den Start nicht', SKIP, () => {
  const r = serviceWrite('PORT=3000\nPRINTFILES_DIR=/mnt/nas/druck\nLIBRARY_DIR="/srv/bibliothek"\n');
  assert.equal(r.status, 0, r.outText);
  const line = /^ReadWritePaths=(.*)$/m.exec(r.serviceName)?.[1] || '';
  assert.deepEqual(line.split(' ').sort(),
    ['-/media', '-/mnt', '-/mnt/nas/druck', '-/srv/bibliothek', '-/var/lib/layerholm', '-/var/lib/layerholm/druckdateien'], 'jeder Pfad mit „-“ davor');
});

test('Ordner mit Leerzeichen in der Einstellungsdatei: Hinweis statt kaputter Dienstdatei', SKIP, () => {
  const r = serviceWrite('PRINTFILES_DIR=/mnt/mein nas/druck\n');
  assert.equal(r.status, 0, r.outText);
  assert.match(r.outText, /PRINTFILES_DIR enthält ein Leerzeichen/);
  assert.doesNotMatch(r.serviceName, /mein nas/);
});

// ---------- install output ----------
// Unit test: install.sh no longer prints the password of the share "druckdateien" (03.12.2026). On update the output ends up in
// a log (update script with > /root/update.log) – there it was in plain text. Only passing it on is still allowed
// to smbpasswd through a pipe and appending it to the environment file.

const SCRIPT_OUTPUT = fs.readFileSync(new URL('../../layerholm/install.sh', import.meta.url), 'utf8').split(/\r?\n/);

// source guard: forbidden pattern over every line of install.sh, no output may name the share password; a whole installation cannot run here
test('install.sh: SMB-Passwort erscheint in keiner Ausgabe', () => {
  const outputs = SCRIPT_OUTPUT.map((z, i) => ({ z, n: i + 1 }))
    .filter(({ z }) => /\b(?:echo|printf)\b/.test(z) && /\$\{?SMB_PW\b|\$\{?SMB_PASSWORD\b/.test(z))
    .filter(({ z }) => !/\|\s*smbpasswd\b/.test(z) && !/>>\s*"\$ENV_FILE"/.test(z));
  assert.deepEqual(outputs.map((a) => `${a.n}: ${a.z.trim()}`), []);
});

// source guard: text shown at the end of a whole installation (how to read the password), which cannot run here
test('install.sh: der Weg zum Passwort wird genannt', () => {
  assert.ok(SCRIPT_OUTPUT.some((z) => /echo .*grep SMB_PASSWORD \$ENV_FILE/.test(z)), 'Hinweis „Passwort anzeigen: grep …“ fehlt');
});

// source guard: false hit: the asserted line is the output of the final message lines of install.sh, run in bash here
test('install.sh: die Schlussmeldung hat ohne Versionsdatei (Klon) keine doppelten Leerzeichen', { skip: !BASH && 'kein bash' }, () => {
  const from = SCRIPT_OUTPUT.findIndex((z) => z.startsWith('VERSION_TEXT="$(cat'));
  const end = SCRIPT_OUTPUT.slice(from).join('\n');
  const closing = end.slice(0, end.indexOf('\nfi\n') + 4); // the lines from the version to the end of the final message
  /** First line of the message for both proxy states. @param {string|null} version @returns {string[]} */
  const shown = (version) => ['1', '0'].map((proxy) => {
    const dir = tempDir('lh-out-').replace(/\\/g, '/');
    if (version) fs.writeFileSync(`${dir}/VERSION`, `${version}\n`);
    const head = `set -u\nAPP_DIR='${dir}'; NAME=x; PROXY_OK=${proxy}; PORT=3000; IP=10.0.0.1\nsystemctl() { return 0; }\nhostname() { echo werkstatt; }`;
    fs.writeFileSync(`${dir}/run.sh`, `${head}\n${closing}\n`);
    const r = spawnSync('bash', [`${dir}/run.sh`], { timeout: 300000, encoding: 'utf8' });
    return r.stdout.split('\n').find((z) => z.startsWith('Fertig!')) ?? r.stderr;
  });
  for (const line of shown(null)) assert.match(line, /^Fertig! Layerholm läuft unter: {2}http/);
  for (const line of shown('26.12.23')) assert.match(line, /^Fertig! Layerholm 26\.12\.23 läuft/);
});

// ---------- install note link ----------
// 'rel-sicher': The note about old names (legacy-names.tsv) runs in install.sh and gateway-https.sh as root in the folder of the app user.
// If a link is created there, neither appending nor chmod nor rewriting may hit the target. Counter-check: without the check the target changes.
// Usage: node --test tests/unit/install-service.test.mjs

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/**
 * Read script (LF).
 * @param {string} rel path from the root
 * @returns {string}
 */
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\r\n').join('\n'); }

/**
 * Creates a link; without the right to do so (Windows without developer mode) it gives false.
 * @param {string} target target
 * @param {string} link Path of the link
 * @returns {boolean} succeeded
 */
function tryLink(target, link) {
  try {
    fs.symlinkSync(target, link, 'file');
    return true;
  } catch (e) {
    if (/** @type {NodeJS.ErrnoException} */ (e).code === 'EPERM') return false;
    throw e;
  }
}

/**
 * Runs legacy_name_note from the script text; the target is outside the data folder.
 * @param {string} func Text of the function
 * @returns {{ ok: boolean, target: string }} ok = link could be created
 */
function runNote(func) {
  const tmp = tempDir('lh-note-link-').replace(/\\/g, '/');
  const data = `${tmp}/data`; fs.mkdirSync(data);
  const target = `${tmp}/target.txt`; fs.writeFileSync(target, 'root-datei\n');
  if (!tryLink(target, `${data}/legacy-names.tsv`)) return { ok: false, target: '' };
  spawnSync('bash', ['-c', `DATA_DIR='${data}'\n${func}\nlegacy_name_note alt neu`], { timeout: 300000, encoding: 'utf8' });
  return { ok: true, target: fs.readFileSync(target, 'utf8') };
}

const INSTALL = read('layerholm/install.sh');
const a = INSTALL.indexOf('legacy_name_write() {');
const FUNC = INSTALL.slice(a, INSTALL.indexOf('\n}\n', INSTALL.indexOf('legacy_name_note() {')) + 3);

test('install.sh: legacy_name_note schreibt nicht durch einen Link', { skip: !BASH && 'kein bash' }, (t) => {
  const r = runNote(FUNC);
  if (!r.ok) return t.skip('Links nicht anlegbar');
  assert.equal(r.target, 'root-datei\n');
});

test('install.sh: root writes the note of an old name as the owner of the data folder', { skip: !BASH && 'kein bash' }, () => {
  const tmp = tempDir('lh-note-owner-').replace(/\\/g, '/');
  fs.mkdirSync(`${tmp}/data`);
  /** Run as "root" with stand-ins. @param {string} owner owner of the folder @param {string} runuser stand-in for runuser */
  const run = (owner, runuser) => {
    const stubs = `id() { echo 0; }\nstat() { echo ${owner}; }\nchown() { :; }\n${runuser}`;
    spawnSync('bash', ['-c', `DATA_DIR='${tmp}/data'\n${stubs}\n${FUNC}\nlegacy_name_note alt neu`], { timeout: 300000, encoding: 'utf8' });
  };
  const note = `${tmp}/data/legacy-names.tsv`, used = `${tmp}/user.txt`;
  run('app', 'runuser() { return 1; }');
  assert.ok(!fs.existsSync(note), 'without the rights of the owner nothing is written');
  run('app', `runuser() { echo "$2" > '${used}'; shift 3; "$@"; }`);
  assert.equal(fs.readFileSync(used, 'utf8').trim(), 'app');
  assert.match(fs.readFileSync(note, 'utf8'), /\talt\tneu\n$/);
});

test('Gegenprobe: ohne die Link-Prüfung wird das Ziel beschrieben', { skip: !BASH && 'kein bash' }, (t) => {
  const old = FUNC.split('\n').filter((l) => !l.includes('[ -L "$f" ]')).join('\n');
  const r = runNote(old);
  if (!r.ok) return t.skip('Links nicht anlegbar');
  assert.notEqual(r.target, 'root-datei\n');
});

// ---------- install helper ----------
// install.sh and the update helper: set up only on request, kept and renewed by later updates, removed with its own switch, the
// installed helper without test hooks, the choices of the last run stored for the next one. The section of install.sh runs for
// real in a practice root (systemctl and apt-get are stand-ins). Also: stop_allowed stops the swap, chmod does not follow a link.

const APP = path.resolve(import.meta.dirname, '../../layerholm');
const SCRIPT_HELPER = fs.readFileSync(path.join(APP, 'install.sh'), 'utf8').replace(/\r\n/g, '\n');
/** One section of install.sh. @param {string} from @param {string} to @returns {string} */
const section = (from, to) => {
  const a = SCRIPT_HELPER.indexOf(from), b = SCRIPT_HELPER.indexOf(to, a);
  // source guard: precondition only, the section must be found to be cut out; the tests run it in bash
  assert.ok(a >= 0 && b > a, `Abschnitt fehlt: ${from}`);
  return SCRIPT_HELPER.slice(a, b);
};
const HELPER = section('# ---- Update helper ---', '# ---- End update helper');
const ENV = section('# env_value <name>', '# healthy_target_read');
const SKIP_HELPER = { skip: !BASH && 'kein bash' };
/** @param {string} p @returns {string} */
const slashHelper = (p) => p.replaceAll('\\', '/');
const KEY = 'layerholm-release namespaces="layerholm-release" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIO0 test';

/** A practice installation: root folder and the folder of the package. */
function world() {
  const root = tempDir('lh-ih-');
  const src = path.join(root, 'package');
  fs.cpSync(path.join(APP, 'helper'), path.join(src, 'helper'), { recursive: true });
  fs.mkdirSync(path.join(root, 'etc/default'), { recursive: true });
  fs.writeFileSync(path.join(root, 'etc/default/layerholm'), 'PORT=3000\nDATA_DIR=/var/lib/layerholm\n');
  return { root, src };
}

/**
 * Run a call of the section.
 * @param {{ root: string, src: string }} w
 * @param {string} call
 * @param {string} [vars]
 */
function run(w, call, vars = '') {
  const file = path.join(w.root, 'run.sh');
  fs.writeFileSync(file, `set -euo pipefail
ROOT_DIR='${slashHelper(w.root)}'; SRC_DIR='${slashHelper(w.src)}'; DATA_DIR="$ROOT_DIR/var/lib/layerholm"; ENV_FILE="$ROOT_DIR/etc/default/layerholm"
systemctl() { echo "$*" >> "$ROOT_DIR/systemctl.log"; }
apt-get() { echo "$*" >> "$ROOT_DIR/apt.log"; }
${ENV}
${HELPER}
${vars}
${call}
`);
  const r = spawnSync('bash', [slashHelper(file)], { timeout: 300000, encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
}
/** @param {{ root: string }} w @param {string} rel */
const readHelper = (w, rel) => (fs.existsSync(path.join(w.root, rel)) ? fs.readFileSync(path.join(w.root, rel), 'utf8') : '');

test('Einrichten: Helfer ohne Testhaken, Einheiten, Einstellungen dieses Laufs, ohne Schlüssel gemeldet', SKIP_HELPER, () => {
  const w = world();
  fs.writeFileSync(path.join(w.src, 'helper', 'release-signers'), '# no key\n');
  const r = run(w, 'helper_install', "NO_SAMBA=1; WITH_PROXY=0; NO_CLAMAV=x; NO_PROBE=1; PROBE_SECONDS=120");
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /ohne öffentlichen Schlüssel/);
  const script = readHelper(w, 'usr/local/lib/layerholm/update-helper.sh');
  assert.match(script, /^REPO=https:\/\/github\.com\/layerholm\/layerholm$/m);
  assert.doesNotMatch(script, /LAYERHOLM_HELPER|# >>> test hooks/);
  assert.equal(readHelper(w, 'usr/local/lib/layerholm/install-options'), 'DATA_DIR=/var/lib/layerholm\nNO_SAMBA=1\nWITH_PROXY=0\nPROBE_SECONDS=120\n');
  assert.match(readHelper(w, 'etc/systemd/system/layerholm-update.path'), /^PathExists=\/var\/lib\/layerholm\/update-request$/m);
  assert.match(readHelper(w, 'etc/systemd/system/layerholm-update.service'), /^ExecStart=\/usr\/local\/lib\/layerholm\/update-helper\.sh$/m);
  assert.equal(readHelper(w, 'var/lib/layerholm-update/helper.json'), '{"protocol":1,"key":false}\n');
  assert.match(readHelper(w, 'systemctl.log'), /enable --now layerholm-update\.path/);
});

test('Das Paket bringt den öffentlichen Schlüssel mit: der Helfer ist damit bereit', SKIP_HELPER, () => {
  const w = world(), r = run(w, 'helper_install');
  assert.match(r.out, /Update-Helfer eingerichtet\. In der App einschalten/);
  assert.equal(readHelper(w, 'var/lib/layerholm-update/helper.json'), '{"protocol":1,"key":true}\n');
  assert.doesNotMatch(readHelper(w, 'usr/local/lib/layerholm/release-signers'), /PRIVATE KEY/);
});

test('Schlüssel: kommt mit dem Paket, ein Paket ohne Schlüssel nimmt ihn nicht weg, ein neuer ersetzt ihn', SKIP_HELPER, () => {
  const w = world();
  const signers = path.join(w.src, 'helper', 'release-signers');
  fs.writeFileSync(signers, `# a\n${KEY}\n`);
  assert.equal(run(w, 'helper_install').status, 0);
  assert.equal(readHelper(w, 'var/lib/layerholm-update/helper.json'), '{"protocol":1,"key":true}\n');
  fs.writeFileSync(signers, '# no key\n');
  run(w, 'helper_install');
  assert.match(readHelper(w, 'usr/local/lib/layerholm/release-signers'), /AAAAC3NzaC1lZDI1NTE5AAAAIO0/);
  assert.equal(readHelper(w, 'var/lib/layerholm-update/helper.json'), '{"protocol":1,"key":true}\n');
  fs.writeFileSync(signers, `${KEY.replace('AIO0', 'AIO1')}\n`);
  run(w, 'helper_install');
  assert.match(readHelper(w, 'usr/local/lib/layerholm/release-signers'), /AIO1/);
  assert.doesNotMatch(readHelper(w, 'usr/local/lib/layerholm/release-signers'), /AIO0/);
});

test('Entfernen: Dateien, Einheiten und Auftrag weg, die Daten bleiben', SKIP_HELPER, () => {
  const w = world();
  run(w, 'helper_install');
  fs.mkdirSync(path.join(w.root, 'var/lib/layerholm'), { recursive: true });
  fs.writeFileSync(path.join(w.root, 'var/lib/layerholm/update-request'), 'v2026.12.24\n');
  fs.writeFileSync(path.join(w.root, 'var/lib/layerholm/layerholm.db'), 'db');
  const r = run(w, 'helper_present && echo da; helper_remove; helper_present || echo weg');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /da\nweg/);
  for (const gone of ['usr/local/lib/layerholm', 'var/lib/layerholm-update', 'etc/systemd/system/layerholm-update.path',
    'etc/systemd/system/layerholm-update.service', 'var/lib/layerholm/update-request']) assert.ok(!fs.existsSync(path.join(w.root, gone)), gone);
  assert.equal(readHelper(w, 'var/lib/layerholm/layerholm.db'), 'db');
});

/** The install.sh block that starts with this line, up to the next line "fi". @param {string} head @returns {string} */
const block = (head) => `${section(head, '\nfi\n')}\nfi\n`;

test('install.sh ruft den Helfer nur auf Wunsch oder wenn er schon da ist', SKIP_HELPER, () => {
  const call = block('if [ "${WITH_UPDATE_HELPER:-0}" = 1 ] || helper_present; then');
  /** Was helper_install called? @param {string} vars @returns {boolean} */
  const called = (vars) => {
    const w = world();
    const r = run(w, call, `helper_install() { echo INSTALLIERT; }\n${vars}`);
    assert.equal(r.status, 0, r.out);
    return r.out.includes('INSTALLIERT');
  };
  assert.equal(called(''), false, 'ohne Wunsch und ohne Helfer');
  assert.equal(called('WITH_UPDATE_HELPER=1'), true, 'auf Wunsch');
  assert.equal(called('helper_present() { true; }'), true, 'schon da');
});

test('--remove-update-helper und --remove entfernen den Helfer', SKIP_HELPER, () => {
  const only = block('if [ "${1:-}" = "--remove-update-helper" ]; then');
  const w = world();
  run(w, 'helper_install');
  const r = run(w, `set -- --remove-update-helper\n${only}echo NOCH-HIER`);
  assert.equal(r.status, 0, r.out);
  assert.doesNotMatch(r.out, /NOCH-HIER/, 'danach ist Schluss');
  assert.equal(fs.existsSync(path.join(w.root, 'usr/local/lib/layerholm')), false);

  const all = world();
  run(all, 'helper_install');
  const remove = section('remove_services() {', '\n}\n');
  const names = ['UNIT_FILE', 'GATEWAY_UNIT', 'UPDATE_LOG', 'NEW_DIR', 'OLD_DIR', 'PREVIOUS_DIR', 'FAILED_DIR', 'UNIT_OLD', 'APP_DIR'];
  const vars = [...names.map((n) => `${n}="$ROOT_DIR/x/${n}"`), 'NAME=layerholm; GATEWAY_SERVICE=g; GW_SERVICE_OLD=o; SFX_ROLLBACK=.a; SFX_ROLLBACK_OLD=.b',
    'SFX_RENAME=.c; SFX_RENAME_OLD=.d', 'service_off() { :; }; folder_old_name() { :; }'].join('\n');
  const gone = run(all, 'remove_services', `${vars}\n${remove}\n}`);
  assert.equal(gone.status, 0, gone.out);
  assert.equal(fs.existsSync(path.join(all.root, 'usr/local/lib/layerholm')), false);
  // source guard: order of the steps in install.sh (the helper is renewed only after the new version runs); a whole installation cannot run here
  assert.ok(SCRIPT_HELPER.indexOf('after_start "${HEALTH_PORT') < SCRIPT_HELPER.indexOf('helper_install ||'), 'erst wenn die neue Fassung läuft');
});

test('Vor dem Anhalten fragt install.sh den Helfer, von Hand fragt es nicht', SKIP_HELPER, () => {
  const w = world();
  const stop = section('# stop_allowed: the update helper', '# ---- End start check');
  const file = path.join(w.root, 's.sh');
  fs.writeFileSync(file, `set -u\n${stop}\nstop_allowed && echo a\nLAYERHOLM_BEFORE_STOP=false; stop_allowed || echo b\nLAYERHOLM_BEFORE_STOP=true; stop_allowed && echo c\n`);
  assert.equal(spawnSync('bash', [slashHelper(file)], { timeout: 300000, encoding: 'utf8' }).stdout, 'a\nb\nc\n');
  const swap = section('if [ "$SRC_DIR" != "$APP_DIR" ]; then', '\nfi\n');
  // source guard: order of the steps in the swap (preflight, ask the helper, stop); the block copies a whole installation and cannot run here
  assert.ok(swap.indexOf('stop_allowed; then') > swap.indexOf('preflight "$NEW_DIR"'), 'nach der Vorprobe');
  // source guard: order of the steps in the swap, as above
  assert.ok(swap.indexOf('stop_allowed; then') < swap.indexOf('gw_stop'), 'vor dem Anhalten');
});

test('Druckordner als Verknüpfung: install.sh ändert die Rechte des Ziels nicht', SKIP_HELPER, () => {
  const w = world();
  const [real, link] = [path.join(w.root, 'real'), path.join(w.root, 'linked')];
  fs.mkdirSync(real);
  fs.symlinkSync(real, link, 'junction');
  const line = /^\[ -L "\$PRINT_DIR" \].*$/m.exec(SCRIPT_HELPER)?.[0] ?? '';
  /** Calls of chmod for this print folder. @param {string} dir @returns {string} */
  const calls = (dir) => run(w, line, `PRINT_DIR='${slashHelper(dir)}'\nchmod() { echo "CHMOD $*"; }`).out;
  assert.match(calls(real), /CHMOD 775/);
  assert.doesNotMatch(calls(link), /CHMOD/);
});
