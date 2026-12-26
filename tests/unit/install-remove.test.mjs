// Unit test R27 and R28: install.sh does not set up a second Samba share if port 445 is already taken, and removes Layerholm
// again with  --remove [--keep-data]  (services, service files, program, Samba section and user "druck", Caddyfile of Layerholm,
// data and user). Pure bash stubs in a practice folder (ROOT_DIR): systemctl, id, userdel, smbpasswd and ss are functions in the test script,
// no real systemd, apt or samba. Control check: INSTALL_SH=<old install.sh> → the test is red (the sections are missing).
// Checking on a fresh Debian: commands in the report r12-betrieb-bericht.md. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import '../legacy/alias-file.mjs';
import { OLD_FOLDER_SUFFIXES } from '../legacy/german-data.mjs';
import { OLD_GW_SERVICE, OLD_GW_UNIT_BEFORE_RENAME, OLD_GW_UNIT_BEFORE_ROLLBACK, OLD_GW_ENV_BEFORE_RENAME, OLD_GW_ENV_BEFORE_ROLLBACK, OLD_GW_NAME,
  OLD_ENV_BEFORE_RENAME, OLD_ENV_BEFORE_ROLLBACK } from '../legacy/german-data-slice2.mjs';
import { OLD_GATEWAY_FOLDER, OLD_SUFFIX_RENAME, OLD_SUFFIX_ROLLBACK, OLD_SUFFIX_PRINTFILES } from '../legacy/old-file-names.mjs';
import { OLD_GATEWAY_DB } from '../legacy/old-folder-names.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { BASH } from './shell-probe.helpers.mjs';

const SOURCE = process.env.INSTALL_SH || fileURLToPath(new URL('../../layerholm/install.sh', import.meta.url));
const SCRIPT = fs.readFileSync(SOURCE, 'utf8').split('\r\n').join('\n');
const R0 = SCRIPT.indexOf('# ---- Samba check and removal');
const R1 = SCRIPT.indexOf('# ---- End Samba check and removal');
if (R0 < 0 || R1 < 0) throw new Error('install.sh: Bereich „Samba-Prüfung und Entfernen“ fehlt (R27, R28)');
/** A function of install.sh. @param {string} name @returns {string} */
const shellFunction = (name) => SCRIPT.match(new RegExp(`^${name}\\(\\) \\{[\\s\\S]*?\\n\\}\\n`, 'm'))?.[0] ?? '';
const REGION = shellFunction('alias_old') + shellFunction('folder_old_name') + shellFunction('env_value') + SCRIPT.slice(R0, R1);
/** Program folder of the repository: the data-entries lists are read from there */
const PROGRAM = fileURLToPath(new URL('../../layerholm', import.meta.url));
/** Old and new folders next to the program folder: --remove takes both away */
const VERSION_FOLDERS = Object.entries(OLD_FOLDER_SUFFIXES).flatMap(([now, before]) => [`opt/layerholm${now}`, `opt/layerholm${before}`]);
/** Service files of an installation with the old and the new service name (R32 E1a) including the copies made when switching. */
const UNITS = ['layerholm.service', 'layerholm-gateway.service', OLD_GW_SERVICE, OLD_GW_UNIT_BEFORE_RENAME,
  OLD_GW_UNIT_BEFORE_ROLLBACK, OLD_GW_SERVICE + '.before-rename', 'layerholm-gateway.service.before-rollback'];
/** Path with forward slashes. @param {string} p @returns {string} */
const slash = (/** @type {string} */ p) => p.replace(/\\/g, '/');

/** Head of the test script: variables as in install.sh and stubs for systemctl, smbpasswd, userdel, id and ss. @param {string} w Practice folder @returns {string} */
const HEAD = (/** @type {string} */ w) => `set -euo pipefail
ALIAS_TABLE='${slash(process.env.LEGACY_ALIAS_FILE)}'
ROOT_DIR='${w}'
SRC_DIR='${slash(PROGRAM)}'; OLD_PRINT_DIR=druckdateien
NAME=layerholm; GATEWAY_NAME=layerholm-pforte; GW_NAME_NEW=layerholm-gateway; GW_NAME_OLD=layerholm-pforte; GW_SERVICE_OLD=layerholm-pforte; GATEWAY_SERVICE=layerholm-gateway
GW_FOLDER_OLD=pforte; GW_ENV_OLD=pforte.env   # old names: install.sh reads them from legacy/aliases-p1.tsv
SFX_RENAME=.before-rename; SFX_ROLLBACK=.before-rollback; SFX_REMOVE=.before-remove; SFX_PRINTFILES=.before-printfiles
SFX_RENAME_OLD=.vor-umbenennung; SFX_ROLLBACK_OLD=${OLD_SUFFIX_ROLLBACK}; SFX_REMOVE_OLD=.vor-entfernen; SFX_PRINTFILES_OLD=.vor-printfiles
APP_DIR="$ROOT_DIR/opt/layerholm"; DATA_DIR="$ROOT_DIR/var/lib/layerholm"; ENV_FILE="$ROOT_DIR/etc/default/layerholm"
NEW_DIR="$APP_DIR.new"; OLD_DIR="$APP_DIR.old"; PREVIOUS_DIR="$APP_DIR.previous"; FAILED_DIR="$APP_DIR.failed"
UNIT_FILE="$ROOT_DIR/etc/systemd/system/$NAME.service"; UNIT_OLD="$APP_DIR.service.old"; UPDATE_LOG="$ROOT_DIR/var/log/layerholm-update-fehler.log"
GATEWAY_DIR="$ROOT_DIR/var/lib/$GATEWAY_NAME"; GATEWAY_UNIT="$ROOT_DIR/etc/systemd/system/$GATEWAY_SERVICE.service"
CADDYFILE="$ROOT_DIR/etc/caddy/Caddyfile"
LOG="$ROOT_DIR/calls.log"; USERS_FILE="$ROOT_DIR/users.txt"; PORTS="$ROOT_DIR/ports.txt"
# Attrappen: schreiben nur ins Protokoll bzw. in die Benutzerliste
systemctl() { echo "systemctl $*" >> "$LOG"; }
smbpasswd() { echo "smbpasswd $*" >> "$LOG"; }
userdel() { echo "userdel $*" >> "$LOG"; grep -vx "$1" "$USERS_FILE" > "$USERS_FILE.new" || true; mv "$USERS_FILE.new" "$USERS_FILE"; }
id() { [ "\${1:-}" = "-u" ] && { echo 0; return; }; grep -qx "$1" "$USERS_FILE"; }
ss() { cat "$PORTS"; }
dpkg-query() { grep -qx "$3" "$ROOT_DIR/packages.txt" && echo 'install ok installed'; }
`;

/**
 * Practice folder with an installed Layerholm setup.
 * @param {{ foreignShare?: boolean, foreignCaddy?: boolean, port445?: boolean, withoutOrig?: boolean }} [opt]
 * @returns {string} Folder (with forward slashes)
 */
function plant(opt = {}) {
  const w = slash(tempDir('lh-entf-'));
  /** Create a file in the practice folder. @param {string} rel @param {string} content */
  const write = (rel, content) => { fs.mkdirSync(path.dirname(`${w}/${rel}`), { recursive: true }); fs.writeFileSync(`${w}/${rel}`, content); };
  write('opt/layerholm/server.js', '// now');
  for (const p of VERSION_FOLDERS) write(p.includes('.service.') ? p : `${p}/server.js`, '// kept');
  write('packages.txt', 'nodejs\npython3\nsmbclient\nsamba\nclamav\nclamav-freshclam\ntesseract-ocr\ntesseract-ocr-deu\navahi-daemon\ncaddy\nfonts-dejavu-core\ncurl\n');
  write('etc/apt/sources.list.d/nodesource.sources', 'x');
  write('var/lib/layerholm/layerholm.db', 'DB'); write('var/lib/layerholm-pforte/pforte.db', 'PDB');
  write('etc/default/layerholm', 'PORT=3000\nSMB_PASSWORD=geheim\n');
  for (const u of UNITS) write(`etc/systemd/system/${u}`, '[Service]');
  write('etc/samba/smb.conf', '[global]\n   workgroup = WORKGROUP\n\n[printers]\n   path = /var/spool/samba\n'
    + (opt.foreignShare ? '\n[eigene]\n   path = /srv/eigene\n' : '')
    + '\n[druckdateien]\n   comment = Druckdateien für Layerholm\n   path = /var/lib/layerholm/druckdateien\n   valid users = druck\n'
    + (opt.foreignShare ? '\n[nachher]\n   path = /srv/nachher\n' : ''));
  write('etc/caddy/Caddyfile', opt.foreignCaddy ? '# eigener Caddyfile\nexample.org {\n}\n' : '# layerholm-proxy – nach Änderung: systemctl reload caddy\n:80 {\n}\n');
  if (!opt.withoutOrig && !opt.foreignCaddy) write('etc/caddy/Caddyfile.orig', '# ursprünglicher Caddyfile\n');
  write('users.txt', 'layerholm\nlayerholm-pforte\ndruck\nroot\n');
  write('ports.txt', opt.port445 ? 'LISTEN 0 50 0.0.0.0:445 0.0.0.0:*\nLISTEN 0 4096 0.0.0.0:22 0.0.0.0:*\n' : 'LISTEN 0 4096 0.0.0.0:22 0.0.0.0:*\n');
  return w;
}

/**
 * Run a bash script: head, section from install.sh, then the command. stdin is not a console.
 * @param {string} w Practice folder
 * @param {string} command Call after the section
 * @param {NodeJS.ProcessEnv} [env] additional environment
 * @returns {import('node:child_process').SpawnSyncReturns<string>}
 */
function run(w, command, env = {}) {
  const f = `${w}/run.sh`;
  fs.writeFileSync(f, `${HEAD(w)}${REGION}\n${command}\n`);
  return spawnSync('bash', [f], { timeout: 300000, encoding: 'utf8', env: { ...process.env, ...env }, input: '' });
}
/** Is the file in the practice folder? @param {string} w @param {string} rel @returns {boolean} */
const da = (/** @type {string} */ w, /** @type {string} */ rel) => fs.existsSync(`${w}/${rel}`);
/** Read a file from the practice folder. @param {string} w @param {string} rel @returns {string} */
const read = (/** @type {string} */ w, /** @type {string} */ rel) => fs.readFileSync(`${w}/${rel}`, 'utf8');
/** Options for test(): skip without bash. */
const opts = { skip: !BASH && 'kein bash' };

test('--remove ohne Rückfrage-Möglichkeit und ohne --yes: nichts wird gelöscht (Gegenprobe zum Entfernen)', opts, () => {
  const w = plant();
  const r = run(w, 'remove_app 0 0');
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /Keine Rückfrage möglich/);
  for (const p of ['opt/layerholm/server.js', 'var/lib/layerholm/layerholm.db', 'etc/default/layerholm', 'etc/systemd/system/layerholm.service']) assert.ok(da(w, p), p);
  assert.match(read(w, 'etc/samba/smb.conf'), /\[druckdateien\]/);
  assert.equal(da(w, 'calls.log'), false, 'kein einziger Dienstbefehl');
});

test('--remove --yes: Dienste weg, Programm, Daten, Einstellungen, Samba-Abschnitt, Benutzer und Caddyfile von Layerholm entfernt', opts, () => {
  const w = plant();
  const r = run(w, 'remove_app 0 1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const log = read(w, 'calls.log');
  for (const d of ['layerholm-gateway', OLD_GW_NAME, 'layerholm', 'smbd', 'nmbd', 'caddy']) {
    assert.match(log, new RegExp(`systemctl disable --now ${d}\\n`), `${d} abgeschaltet`);
  }
  assert.match(log, /systemctl daemon-reload/);
  for (const p of ['opt/layerholm', ...VERSION_FOLDERS, 'var/lib/layerholm', `var/lib/${OLD_GATEWAY_FOLDER}`, 'etc/default/layerholm',
    ...UNITS.map((u) => `etc/systemd/system/${u}`)]) {
    assert.equal(da(w, p), false, `${p} entfernt`);
  }
  assert.doesNotMatch(read(w, 'etc/samba/smb.conf'), /druckdateien|valid users = druck/);
  assert.match(read(w, 'etc/samba/smb.conf'), /\[printers\]/, 'der Rest von smb.conf bleibt');
  assert.match(read(w, 'etc/samba/smb.conf.before-remove'), /\[druckdateien\]/, 'Kopie vorher');
  assert.equal(read(w, 'etc/caddy/Caddyfile'), '# ursprünglicher Caddyfile\n', 'der ursprüngliche Caddyfile kommt zurück');
  assert.match(read(w, 'etc/caddy/Caddyfile.before-remove'), /layerholm-proxy/);
  assert.equal(read(w, 'users.txt'), 'root\n', 'Benutzer layerholm, layerholm-pforte und druck entfernt, andere bleiben');
  assert.match(log, /smbpasswd -x druck/);
  assert.match(r.stdout, /Das bleibt auf dem Rechner/);
  assert.match(r.stdout, /apt-get purge samba/);
  assert.match(r.stdout, /Sicherungskopie: .*smb\.conf\.before-remove/);
});

test('--remove names the leftovers it does not touch, each with a command that removes it', opts, () => {
  const r = run(plant(), 'remove_app 0 1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /systemctl disable --now clamav-freshclam avahi-daemon\.socket avahi-daemon/, 'the services that keep running');
  assert.match(r.stdout, /rm -f \/etc\/apt\/sources\.list\.d\/nodesource\.\*/, 'the NodeSource source');
  assert.match(r.stdout, /\/etc\/apt\/preferences\.d\/nodejs \/etc\/apt\/preferences\.d\/nsolid \/usr\/share\/keyrings\/nodesource\.gpg && apt-get update/);
});

test('--remove names only packages that are there; Caddy only when Layerholm set it up', opts, () => {
  const w = plant({ foreignCaddy: true });
  fs.writeFileSync(`${w}/packages.txt`, 'nodejs\nsamba\ncaddy\n');
  fs.rmSync(`${w}/etc/apt/sources.list.d/nodesource.sources`);
  const out = run(w, 'remove_app 0 1').stdout;
  assert.match(out, /- Pakete: nodejs, samba\n {4}Entfernen: {2}apt-get purge samba && /);
  assert.doesNotMatch(out, /caddy|clamav-freshclam|tesseract|avahi-daemon\.socket|nodesource/, 'nothing that was never there');
  const bare = plant({ withoutOrig: true });
  fs.writeFileSync(`${bare}/packages.txt`, '');
  assert.doesNotMatch(run(bare, 'remove_app 0 1').stdout, /Pakete:|apt-get purge|Dienste laufen weiter/);
});

test('--remove --keep-data: Daten, Einstellungen und Benutzer bleiben, alles andere geht', opts, () => {
  const w = plant();
  const r = run(w, 'remove_app 1 1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const p of ['var/lib/layerholm/layerholm.db', 'var/lib/layerholm-pforte/pforte.db', 'etc/default/layerholm']) assert.ok(da(w, p), `${p} bleibt`);
  for (const p of ['opt/layerholm', ...['layerholm.service', OLD_GW_SERVICE, 'layerholm-gateway.service'].map((u) => `etc/systemd/system/${u}`)]) {
    assert.equal(da(w, p), false, `${p} entfernt`);
  }
  assert.equal(read(w, 'users.txt'), 'layerholm\nlayerholm-pforte\nroot\n', 'nur der Samba-Benutzer druck geht');
  assert.doesNotMatch(read(w, 'etc/samba/smb.conf'), /druckdateien/);
  assert.match(r.stdout, /Daten bleiben: /);
  assert.match(r.stdout, /Daten: .*var\/lib\/layerholm/, 'die Übersicht nennt die verbliebenen Daten');
});

test('--remove: andere Samba-Freigaben und ein fremder Caddyfile bleiben unberührt, smbd und caddy laufen weiter', opts, () => {
  const w = plant({ foreignShare: true, foreignCaddy: true });
  const before = read(w, 'etc/caddy/Caddyfile');
  const r = run(w, 'remove_app 0 1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const smb = read(w, 'etc/samba/smb.conf');
  assert.doesNotMatch(smb, /druckdateien/);
  assert.match(smb, /\[eigene\]\n {3}path = \/srv\/eigene/);
  assert.match(smb, /\[nachher\]\n {3}path = \/srv\/nachher/, 'auch der Abschnitt nach unserem bleibt');
  const log = read(w, 'calls.log');
  assert.doesNotMatch(log, /disable --now smbd/);
  assert.match(log, /systemctl restart smbd/);
  assert.doesNotMatch(log, /caddy/);
  assert.equal(read(w, 'etc/caddy/Caddyfile'), before);
  assert.equal(da(w, 'etc/caddy/Caddyfile.before-remove'), false);
});

test('--remove ohne ursprünglichen Caddyfile: der Caddyfile von Layerholm wird entfernt, die Kopie bleibt', opts, () => {
  const w = plant({ withoutOrig: true });
  run(w, 'remove_app 0 1');
  assert.equal(da(w, 'etc/caddy/Caddyfile'), false);
  assert.match(read(w, 'etc/caddy/Caddyfile.before-remove'), /layerholm-proxy/);
});

test('R27: Port 445 belegt und keine Freigabe von Layerholm → keine zweite Freigabe; sonst weiter wie bisher', opts, () => {
  /** Asks smb_foreign_taken in the practice folder. @param {string} w @param {NodeJS.ProcessEnv} [env] @returns {string} */
  const query = (/** @type {string} */ w, /** @type {NodeJS.ProcessEnv} */ env = {}) => run(w, 'smb_foreign_taken && echo BELEGT || echo FREI', env).stdout.trim();
  const used = plant({ port445: true });
  fs.writeFileSync(`${used}/etc/samba/smb.conf`, '[global]\n   workgroup = X\n[fremd]\n   path = /srv\n');
  assert.equal(query(used), 'BELEGT', 'fremder SMB-Server auf 445');
  assert.equal(query(used, { SMB_FORCE: '1' }), 'FREI', 'SMB_FORCE=1 erzwingt die Freigabe');
  const our = plant({ port445: true });
  assert.equal(query(our), 'FREI', 'Update: der laufende smbd ist unserer (Abschnitt [druckdateien] da)');
  assert.equal(query(plant({ port445: false })), 'FREI', 'Port 445 frei');
  const withoutSmbConf = plant({ port445: true }); fs.rmSync(`${withoutSmbConf}/etc/samba/smb.conf`);
  assert.equal(query(withoutSmbConf), 'BELEGT', 'ohne smb.conf, aber Port 445 belegt');
});

test('install.sh: die Samba-Einrichtung fragt smb_foreign_taken vor dem Installieren von samba, --remove kennt nur --keep-data und --yes', () => {
  const samba = SCRIPT.indexOf('elif smb_foreign_taken; then');
  assert.ok(samba > 0 && samba < SCRIPT.indexOf('apt-get install -y -qq samba'), 'Prüfung vor apt-get install samba');
  assert.match(SCRIPT, /SMB_FORCE=1 bash layerholm\/install\.sh/);
  assert.match(SCRIPT, /^if \[ "\$\{1:-\}" = "--remove" \]; then$/m);
  assert.match(SCRIPT, /--keep-data\) KEEP_DATA=1/);
  assert.match(SCRIPT, /Unbekannte Angabe: \$ARG/);
  assert.ok(SCRIPT.indexOf('"--remove"') < SCRIPT.indexOf('echo "==> Pakete prüfen"'), 'Entfernen läuft vor jedem apt-get');
  assert.doesNotMatch(SCRIPT.replace(/^#.*$/gm, '').replace(/^SMB_CONF=.*$/m, ''), /\/etc\/samba\/smb\.conf/, 'smb.conf nur über SMB_CONF (mit ROOT_DIR)');
});

test('install.sh: Einstellungsdatei höchstens 0640 (nie Gruppenschreiben, nichts für andere)', () => {
  assert.match(SCRIPT, /\[ -L "\$ENV_FILE" \] \|\| chmod g-w,o-rwx "\$ENV_FILE"/);
});

// Audit run 12, k12-3: The copy /etc/default/layerholm.vor-umbenennung (with SMB_PASSWORD) stayed behind after --remove and was in no list.
// Control check: install.sh without the rm of the copy → test "Kopie weg" (copy gone) red; without the line in the list of leftovers → test "Kopie bleibt" (copy stays) red.
test('k12-3: --remove löscht auch die Kopie vor-umbenennung (mit dem Samba-Passwort)', opts, () => {
  const w = plant();
  fs.writeFileSync(`${w}/etc/default/${OLD_ENV_BEFORE_RENAME}`, 'SMB_PASSWORD=geheim\n');
  const r = run(w, 'remove_app 0 1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(da(w, `etc/default/layerholm${OLD_SUFFIX_RENAME}`), false, 'Kopie weg');
  assert.match(r.stdout, /mit den Kopien \.before-rename und \.before-rollback/);
});

test('k12-3: --remove --keep-data: die Kopien bleiben und stehen in der Liste, dazu smb.conf.vor-printfiles', opts, () => {
  const w = plant();
  fs.writeFileSync(`${w}/etc/default/${OLD_ENV_BEFORE_RENAME}`, 'SMB_PASSWORD=geheim\n');
  fs.writeFileSync(`${w}/var/lib/${OLD_GATEWAY_FOLDER}/${OLD_GW_ENV_BEFORE_RENAME}`, 'PFORTE_AKTIV=1\n');
  fs.writeFileSync(`${w}/etc/samba/smb.conf${OLD_SUFFIX_PRINTFILES}`, '[global]\n');
  const r = run(w, 'remove_app 1 1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(da(w, `etc/default/layerholm${OLD_SUFFIX_RENAME}`), 'Kopie bleibt');
  assert.match(r.stdout, /Auch die Kopie bleibt: .*etc\/default\/layerholm\.vor-umbenennung/);
  assert.match(r.stdout, /Auch die Kopie bleibt: .*pforte\.env\.vor-umbenennung/);
  assert.match(r.stdout, /Sicherungskopie: .*smb\.conf\.vor-printfiles/);
  assert.match(r.stdout, / sowie die Kopien \.before-rename und \.before-rollback \(löschen/);
});

// Audit run 12 pass 2, k12d2-7 / bt12d2-2: The copy /etc/default/layerholm.vor-rueckweg (with SMB_PASSWORD, created by the way back) stayed behind after --remove.
// Counter-check: install.sh without `.vor-rueckweg` in remove_data → both tests red.
test('--remove löscht auch die Kopien in der neuen Schreibweise (.before-rename, .before-rollback)', opts, () => {
  const w = plant();
  fs.writeFileSync(`${w}/etc/default/layerholm.before-rename`, 'SMB_PASSWORD=geheim\n');
  fs.writeFileSync(`${w}/etc/default/layerholm.before-rollback`, 'SMB_PASSWORD=geheim\n');
  const r = run(w, 'remove_app 0 1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(da(w, 'etc/default/layerholm.before-rename'), false, 'Kopie weg');
  assert.equal(da(w, 'etc/default/layerholm.before-rollback'), false, 'Kopie weg');
});

test('k12d2-7: --remove löscht auch die Kopie vor-rueckweg (mit dem Samba-Passwort)', opts, () => {
  const w = plant();
  fs.writeFileSync(`${w}/etc/default/${OLD_ENV_BEFORE_ROLLBACK}`, 'SMB_PASSWORD=geheim\n');
  const r = run(w, 'remove_app 0 1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(da(w, `etc/default/layerholm${OLD_SUFFIX_ROLLBACK}`), false, 'Kopie weg');
});

test('k12d2-7: --remove --keep-data: die Kopien vor-rueckweg bleiben und stehen in der Liste', opts, () => {
  const w = plant();
  fs.writeFileSync(`${w}/etc/default/${OLD_ENV_BEFORE_ROLLBACK}`, 'SMB_PASSWORD=geheim\n');
  fs.writeFileSync(`${w}/var/lib/${OLD_GATEWAY_FOLDER}/${OLD_GW_ENV_BEFORE_ROLLBACK}`, 'GATEWAY_ENABLED=1\n');
  const r = run(w, 'remove_app 1 1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(da(w, `etc/default/layerholm${OLD_SUFFIX_ROLLBACK}`), 'Kopie bleibt');
  assert.ok(new RegExp(`Auch die Kopie bleibt: .*etc/default/layerholm\\${OLD_SUFFIX_ROLLBACK}`).test(r.stdout), r.stdout);
  assert.ok(new RegExp(`Auch die Kopie bleibt: .*pforte\\.env\\${OLD_SUFFIX_ROLLBACK}`).test(r.stdout), r.stdout);
});

// sec13b-1 and -3: --remove reads DATA_DIR from the settings file and deletes only what Layerholm created there.
// Counterproof: INSTALL_SH=<old install.sh> → the tests are red (the default folder is emptied, the foreign file goes).
test('--remove with another DATA_DIR in the settings deletes the data there, foreign files stay and the folder is named', opts, () => {
  const w = plant();
  for (const f of ['layerholm.db', 'photos/1.jpg', 'library/4/a.stl', 'library/own.stl', 'notes.txt']) {
    fs.mkdirSync(path.dirname(`${w}/srv/shop/${f}`), { recursive: true });
    fs.writeFileSync(`${w}/srv/shop/${f}`, 'x');
  }
  fs.writeFileSync(`${w}/etc/default/layerholm`, `PORT=3000\nDATA_DIR=${w}/srv/shop\nLIBRARY_DIR=/mnt/models\n`);
  const r = run(w, 'remove_app 0 1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of ['layerholm.db', 'photos', 'library/4']) assert.equal(da(w, `srv/shop/${f}`), false, `${f} deleted`);
  for (const f of ['notes.txt', 'library/own.stl']) assert.ok(da(w, `srv/shop/${f}`), `${f} stays`);
  assert.match(r.stdout, /Der Ordner .*srv\/shop bleibt/);
  assert.match(r.stdout, /Eigener Ordner \(LIBRARY_DIR\), bleibt liegen: \/mnt\/models/);
});

test('--remove: a foreign file in the default data folder and in the gateway folder survives', opts, () => {
  const w = plant();
  fs.writeFileSync(`${w}/var/lib/layerholm/notes.txt`, 'x');
  fs.writeFileSync(`${w}/var/lib/${OLD_GW_NAME}/notes.txt`, 'x');
  const r = run(w, 'remove_app 0 1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const d of ['layerholm', OLD_GW_NAME]) assert.ok(da(w, `var/lib/${d}/notes.txt`), d);
  for (const f of ['layerholm/layerholm.db', `${OLD_GW_NAME}/${OLD_GATEWAY_DB}`]) assert.equal(da(w, `var/lib/${f}`), false, f);
});

test('--remove never empties a system folder or acts on an empty DATA_DIR', opts, () => {
  for (const value of ['', '/', '/var/lib']) {
    const w = plant();
    fs.writeFileSync(`${w}/var/lib/layerholm.db`, 'x');
    fs.writeFileSync(`${w}/layerholm.db`, 'x');
    fs.writeFileSync(`${w}/etc/default/layerholm`, `DATA_DIR=${value}\n`);
    const r = run(w, 'remove_app 0 1');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /WARNUNG: DATA_DIR/, value);
    assert.ok(da(w, 'layerholm.db') && da(w, 'var/lib/layerholm.db'), `${value}: nothing there is touched`);
  }
});

test('the way back and the space check read DATA_DIR from the settings file', () => {
  assert.match(SCRIPT, /healthy_target_read\n {2}data_dir_adopt\n {2}restore_previous/);
  assert.match(SCRIPT, /live_data="\$\(data_dir_adopt; printf '%s' "\$DATA_DIR"\)"/);
});

test('--remove: a data folder that stays because of foreign files is not reported as deleted', opts, () => {
  const w = plant();
  fs.writeFileSync(`${w}/var/lib/layerholm/holiday.txt`, 'mine');
  const r = run(w, 'remove_app 0 1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const deleted = /Daten gelöscht: (.*?) \(mit den Kopien/.exec(r.stdout)?.[1] ?? '';
  assert.ok(!deleted.includes(`${w}/var/lib/layerholm,`) && !deleted.endsWith(`${w}/var/lib/layerholm`), r.stdout);
  assert.match(r.stdout, /Nicht gelöscht, liegt noch da: .*var\/lib\/layerholm/);
  assert.match(deleted, /etc\/default\/layerholm/);
});

test('--remove takes the memory settings of ClamAV along', opts, () => {
  const w = plant();
  fs.mkdirSync(`${w}/etc/systemd/system/clamav-freshclam.service.d`, { recursive: true });
  fs.writeFileSync(`${w}/etc/systemd/system/clamav-freshclam.service.d/layerholm-oom.conf`, '[Service]\n');
  assert.equal(run(w, 'remove_app 0 1').status, 0);
  assert.equal(da(w, 'etc/systemd/system/clamav-freshclam.service.d'), false);
});
