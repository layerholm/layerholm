// Build the packages:  node tools/build-packages.mjs
//   layerholm.tar.gz           for install.sh (Proxmox, Debian, Ubuntu, Raspberry Pi) and Docker (contains the Dockerfile)
//   layerholm-ha-addon.tar.gz  Home Assistant add-on (copy the folder "layerholm" to /addons/local; the folder name is the add-on id)
// Writes layerholm/VERSION first (release date [+ number of the day] + Git id, tools/version-text.mjs; set LAYERHOLM_RELEASE to the
// release name the package is built for) and the add-on version. A release build needs a public key in release-signers, or --without-key.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GATEWAY, addonConfig, packageCopy, gatewayFiles } from './package-contents.mjs';
import { check, redOutput } from './check.mjs';
import { versionLine } from './version-text.mjs';
import { SIGNERS, keyLines, releaseKeyProblem } from './release-keys.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'layerholm');
const GIT = process.env.GIT || (process.platform === 'win32' && fs.existsSync('C:/Program Files/Git/cmd/git.exe') ? 'C:/Program Files/Git/cmd/git.exe' : 'git');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
// The owner in the package is always root (0:0): GNU tar (e.g. from Git Bash) would write the Windows user number, an
// unprivileged container cannot set it when unpacking, tar aborts and install.sh does not run (30.11.2026, test container).
// --force-local: GNU tar would take "Z:..." for a remote machine ("Z") and abort
const OWNER = /GNU tar/.test(run('tar', ['--version'])) ? ['--owner=0', '--group=0', '--numeric-owner', '--force-local'] : ['--uid', '0', '--gid', '0'];

// A release without a signing key is stopped at once, before the slow checks
const noKey = releaseKeyProblem(process.env.LAYERHOLM_RELEASE, fs.readFileSync(SIGNERS, 'utf8'), process.argv.slice(2));
if (noKey) {
  console.error(noKey);
  process.exit(1);
}

// First the same chain as `node tools/check.mjs --no-tests` (feature switches, code rules, types, names, self test, Python syntax).
// TypeScript is required here: without it (or explicitly without it via LAYERHOLM_NO_TS=1) nothing passes silently (check run 8, J8-02).
const chain = await check({ noTests: true, required: ['types'] });
if (!chain.green) {
  console.error(redOutput(chain));
  console.error(`Check failed (${chain.red.join(', ')}): the package is not built.`);
  process.exit(1);
}

const version = versionLine();
const day = version.slice(0, 'YYYY-MM-DD'.length);
fs.writeFileSync(path.join(APP, 'VERSION'), `${version}\n`);
console.log(`Version: ${version}`);

// 1. Main package
// An empty data folder "data" with a note goes into the package: Synology (Container Manager) does not create the folder for
// "./data" in docker-compose.yml itself and would abort with "Bind mount failed ... does not exist".
// (Until R32 it was called "daten"; whoever has it enters "./daten:/data" and renames nothing: a `mv daten data` nested the data in data/daten.)
// The folder is only created in the build folder, never in the working tree: a data folder lying there stays out (positive list).
// The note is shown to users, so it stays German.
const DATA_NOTE = 'Datenordner von Layerholm (Docker/NAS): Datenbank, Sicherungen, Fotos, Bibliothek.\n'
  + 'Diesen Ordner nicht löschen und beim Update nicht ersetzen – er ist alles, was gesichert werden muss.\n'
  + 'Früher hieß er „daten“. Hast du ihn schon, benenne nichts um: Trage in docker-compose.yml „./daten:/data“ ein.\n';
// Content from the positive list (tools/package-contents.mjs, check run 7, A2-711), plus the guest gateway (layerholm/gateway, M5). The files are copied
// into a build folder and packed from there: so the archive holds exactly the files of the positive list.
const BUILD = path.join(ROOT, '.build-main');
fs.rmSync(BUILD, { recursive: true, force: true });
try {
  packageCopy('main', path.join(BUILD, path.basename(APP)));
  fs.mkdirSync(path.join(BUILD, path.basename(APP), 'data'), { recursive: true });
  fs.writeFileSync(path.join(BUILD, path.basename(APP), 'data', 'README.txt'), DATA_NOTE);
  run('tar', ['-czf', path.join(ROOT, 'layerholm.tar.gz'), ...OWNER, path.basename(APP)], { cwd: BUILD });
} finally {
  fs.rmSync(BUILD, { recursive: true, force: true });
}
console.log(`Guest gateway in the package: ${gatewayFiles(GATEWAY).length} files`);
console.log(`layerholm.tar.gz: ${(fs.statSync(path.join(ROOT, 'layerholm.tar.gz')).size / 1048576).toFixed(1)} MB`);
// The Proxmox one-liner belongs next to the package (it runs on the host, not in the container), with Linux line endings
fs.writeFileSync(path.join(ROOT, 'proxmox-install.sh'), fs.readFileSync(path.join(ROOT, 'tools', 'proxmox', 'proxmox-install.sh'), 'utf8').replace(/\r\n/g, '\n'));
console.log('proxmox-install.sh: placed next to it');
// The update helper installs only what is signed for the key in the package (tools/release-key.mjs, tools/release-sign.mjs)
if (keyLines(fs.readFileSync(SIGNERS, 'utf8')).length) console.log('Update helper: public key in the package. Sign the release: node tools/release-sign.mjs');
else console.warn('\n!! NO PUBLIC KEY in layerholm/helper/release-signers: installing updates on a click stays OFF for this package.\n'
  + '!! Create the key once with: node tools/release-key.mjs <folder outside the repository>\n');
// Old name (R32 E1a, valid until the version after next): the one-liner with the old script name loads the script with the new name (users type it
// by hand, so the forwarder keeps the old file name; table: tools/legacy/flags.json).
const OLD_NAMES = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'legacy', 'flags.json'), 'utf8'));
fs.writeFileSync(path.join(ROOT, OLD_NAMES.files.proxmox_install), `#!/usr/bin/env bash
# Old name of proxmox-install.sh: calls the new script (when it is not next to it, it is loaded from the release).
echo "Hinweis: ${OLD_NAMES.files.proxmox_install} heißt jetzt proxmox-install.sh (der alte Name gilt vorerst weiter)."
HERE="$(cd "$(dirname "\${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
if [ -n "$HERE" ] && [ -f "$HERE/proxmox-install.sh" ]; then exec bash "$HERE/proxmox-install.sh" "$@"; fi
exec bash -c "$(wget -qO- https://github.com/layerholm/layerholm/releases/latest/download/proxmox-install.sh)" proxmox-install.sh "$@"
`);

// 2. Home Assistant add-on: add-on files + program in ./app
const STAGE = path.join(ROOT, '.build-addon');
fs.rmSync(STAGE, { recursive: true, force: true });
const ADD = path.join(STAGE, 'layerholm');
fs.cpSync(path.join(ROOT, 'homeassistant', 'layerholm'), ADD, { recursive: true });
packageCopy('homeassistant', path.join(ADD, 'app'));
// Home Assistant shows CHANGELOG.md in the update dialog ("What's new?")
fs.copyFileSync(path.join(APP, 'CHANGELOG.md'), path.join(ADD, 'CHANGELOG.md'));
const cfgFile = path.join(ADD, 'config.yaml');
// Home Assistant offers an update only when the new number is LARGER. A Git id (985c80a) cannot be compared by size,
// so: date + running number (count of commits), year.month.number, e.g. 2026.11.231.
let build = 0;
try { build = Number(run(GIT, ['-c', `safe.directory=${ROOT.replace(/\\/g, '/')}`, '-C', ROOT, 'rev-list', '--count', 'HEAD'])) || 0; } catch { /* without Git */ }
const addonVersion = `${day.slice(0, 4)}.${Number(day.slice(5, 7))}.${build}`;
fs.writeFileSync(cfgFile, addonConfig(fs.readFileSync(cfgFile, 'utf8'), addonVersion));
run('tar', ['-czf', path.join(ROOT, 'layerholm-ha-addon.tar.gz'), ...OWNER, 'layerholm'], { cwd: STAGE });
fs.rmSync(STAGE, { recursive: true, force: true });
console.log(`layerholm-ha-addon.tar.gz: add-on version ${addonVersion}, ${(fs.statSync(path.join(ROOT, 'layerholm-ha-addon.tar.gz')).size / 1048576).toFixed(1)} MB`);
