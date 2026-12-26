// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// R32 E1a: scripts with English names (proxmox-install.sh, https-setup.sh); the old names ('proxmox-installieren.sh', 'https-einrichten.sh')
// stay as small redirects, pass the arguments on and record the use. Control check: without the redirect the file is missing.
// Run: node --test tests/unit/script-old-names-legacy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';
import { BASH } from './shell-probe.helpers.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** Read a file of the project. @param {string} rel Path from the root @returns {string} Content with LF */
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\r\n').join('\n'); }
const OPT = { skip: !BASH && 'kein bash' };
const PACKAGES = read('tools/build-packages.mjs');
const MARK = 'OLD_NAMES.files.proxmox_install), `';
const FROM = PACKAGES.indexOf(MARK) + MARK.length;
// the old file name comes from tools/legacy/flags.json (files.proxmox_install), not from a literal in build-packages.mjs
const PROXMOX_OLD = PACKAGES.slice(FROM, PACKAGES.indexOf('`);', FROM)).split('\\${').join('${').split('${OLD_NAMES.files.proxmox_install}').join('proxmox-installieren.sh');

/**
 * Place a redirect next to a stub target script and call it.
 * @param {string} oldName file name of the redirect
 * @param {string} oldText contents of the redirect
 * @param {string} newName file name of the target
 * @param {string[]} args arguments
 * @param {string} [oldFolder] Subfolder of the redirect (legacy/), the target is one level above
 * @returns {{ out: string, tsv: string }}
 */
function call(oldName, oldText, newName, args, oldFolder = '') {
  const dir = tempDir('lh-sk-').replace(/\\/g, '/');
  if (oldFolder) fs.mkdirSync(`${dir}/${oldFolder}`);
  const oldPath = `${dir}/${oldFolder ? `${oldFolder}/` : ''}${oldName}`;
  fs.writeFileSync(oldPath, oldText);
  fs.writeFileSync(`${dir}/${newName}`, '#!/usr/bin/env bash\necho "ZIEL $*"\n');
  fs.mkdirSync(`${dir}/data`);
  const r = spawnSync('bash', [oldPath, ...args], { timeout: 300000, encoding: 'utf8', env: { ...process.env, DATA_DIR: `${dir}/data` } });
  const tsv = `${dir}/data/legacy-names.tsv`;
  return { out: `${r.stdout}${r.stderr}`, tsv: fs.existsSync(tsv) ? fs.readFileSync(tsv, 'utf8') : '' };
}

// source guard: texts and contract. Which files exist under which name, what goes into the package and what git ignores; the forwarding itself is run below
test('Dateien: die neuen Namen sind die Skripte, die alten leiten weiter', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'tools/proxmox/proxmox-install.sh')));
  assert.ok(!fs.existsSync(path.join(ROOT, 'tools/proxmox/proxmox-installieren.sh')));
  assert.ok(fs.existsSync(path.join(ROOT, 'layerholm/https-setup.sh')));
  assert.ok(!fs.existsSync(path.join(ROOT, 'layerholm/https-einrichten.sh')), 'the old name lives in legacy/ (copied with the whole folder)');
  assert.match(read('tools/package-contents.mjs'), /'https-setup\.sh',\s*'https-ddnss\.sh', 'start-windows\.cmd'/);
  assert.match(read('.gitignore'), /^\/proxmox-install\.sh\n\/proxmox-installieren\.sh$/m);
});

test('https-ddnss.sh ruft https-setup.sh mit dem Anbieter ddnss auf', OPT, () => {
  assert.match(call('https-ddnss.sh', read('layerholm/https-ddnss.sh'), 'https-setup.sh', []).out, /^ZIEL ddnss$/m);
});

test('https-einrichten.sh: gibt Angaben an https-setup.sh weiter und vermerkt den alten Namen', OPT, () => {
  const r = call('https-einrichten.sh', read('layerholm/legacy/https-einrichten.sh'), 'https-setup.sh', ['duckdns'], 'legacy');
  assert.match(r.out, /ZIEL duckdns/);
  assert.match(r.out, /https-einrichten\.sh heißt jetzt https-setup\.sh/);
  assert.match(r.tsv, /Z\thttps-einrichten\.sh\thttps-setup\.sh\n$/);
});

test('proxmox-installieren.sh (aus build-packages): ruft proxmox-install.sh daneben auf, lädt es sonst aus dem Release', OPT, () => {
  // source guard: false hit. The text taken out of build-packages.mjs is run right below; this only reports that the cut went wrong
  assert.match(PROXMOX_OLD, /^#!\/usr\/bin\/env bash/);
  const r = call('proxmox-installieren.sh', PROXMOX_OLD, 'proxmox-install.sh', ['--x']);
  assert.match(r.out, /ZIEL --x/);
  assert.match(r.out, /proxmox-installieren\.sh heißt jetzt proxmox-install\.sh/);
});

test('proxmox-installieren.sh ohne proxmox-install.sh daneben: lädt das Skript aus dem letzten Release und reicht die Angaben weiter', OPT, () => {
  const dir = tempDir('lh-sk-');
  fs.writeFileSync(path.join(dir, 'proxmox-installieren.sh'), PROXMOX_OLD);
  // stand-in for wget: notes the address and answers with a small script
  fs.writeFileSync(path.join(dir, 'wget'), '#!/usr/bin/env bash\necho "$2" > "$(dirname "$0")/address"\necho \'echo "RELEASE $*"\'\n', { mode: 0o755 });
  const r = spawnSync('bash', ['-c', 'export PATH="$PWD:$PATH" && bash proxmox-installieren.sh --x'], { cwd: dir, timeout: 300000, encoding: 'utf8' });
  assert.match(r.stdout, /^RELEASE --x$/m, `${r.stdout}${r.stderr}`);
  assert.equal(fs.readFileSync(path.join(dir, 'address'), 'utf8').trim(), 'https://github.com/layerholm/layerholm/releases/latest/download/proxmox-install.sh');
});

test('Gegenprobe: ohne Weiterleitung (Ziel allein) steht kein Hinweis und kein Vermerk da', OPT, () => {
  const r = call('https-setup.sh', '#!/usr/bin/env bash\necho "ZIEL $*"\n', 'andere.sh', ['duckdns']);
  assert.doesNotMatch(r.out, /heißt jetzt/);
  assert.equal(r.tsv, '');
});
