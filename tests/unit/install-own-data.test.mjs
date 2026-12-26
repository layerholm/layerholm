// install.sh: an update with an own DATA_DIR works on that folder and never creates the default one

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';
import { BASH } from './shell-probe.helpers.mjs';

// The script's own lines run in bash in a practice folder: the functions, the call before the package step, the folder step
// (data_dirs_prepare), "mkdir … $DATA_DIR", the ownership step and the service file. chown and stat are stubs.

const SCRIPT = fs.readFileSync(process.env.INSTALL_SH || new URL('../../layerholm/install.sh', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SKIP = { skip: !BASH && 'kein bash' };

/** From the first mark up to the second one (both must exist). @param {string} from @param {string} to @returns {string} */
function part(from, to) {
  const a = SCRIPT.indexOf(from), b = SCRIPT.indexOf(to, a);
  // source guard: precondition only: the lines must be found in install.sh to be cut out; the tests below run them in bash
  assert.ok(a >= 0 && b > a, `install.sh: „${from}“ … „${to}“ fehlt`);
  return SCRIPT.slice(a, b);
}

/** The sections of the script that an install or update runs, on a root folder. @param {string} root @returns {string} */
function scriptFor(root) {
  return `set -euo pipefail
ROOT_DIR='${root}'; NAME=layerholm; APP_DIR="$ROOT_DIR/opt/layerholm"; DATA_DIR="$ROOT_DIR/var/lib/layerholm"; ENV_FILE="$ROOT_DIR/etc/env"
OLD_PRINT_DIR=""; OLD_LIB_DIR=""; UNIT_FILE="$ROOT_DIR/etc/app.service"; UNIT_OLD="$UNIT_FILE.old"; DATA_DIR_REFUSED=""
GW_NAME_OLD=old; GATEWAY_NAME=layerholm-gateway; GW_APP_KEY_OLD=old.key; GW_KEY_OLD=old.key
chown() { echo "chown $*" >> "$ROOT_DIR/owner.log"; }
chmod() { echo "chmod $*" >> "$ROOT_DIR/owner.log"; }
stat() { echo 0; }
user_home_follow() { :; }
${part('# env_value <name>', '# healthy_target_read')}
${part('gw_names_set() {', '# gw_name_present:')}
${part('# data_dir_adopt:', '# own_entry <list>')}
${part('data_dir_install\ngw_names_set', 'echo "==> Pakete prüfen"')}
${part('data_dirs_prepare() {', '# ---- End rename data folders')}
data_dirs_prepare
${part('mkdir -p "$APP_DIR" "$DATA_DIR"', 'if [ "$SRC_DIR"')}
${part('data_dirs_owner\n', 'if [ ! -f "$ENV_FILE" ]')}
${part('echo "==> Dienst einrichten"', 'systemctl daemon-reload')}
echo "KEY=$GATEWAY_APP_KEY"
`;
}

/**
 * Run the folder steps of an update in a practice folder.
 * @param {(root: string) => string|null} envLine DATA_DIR line of the settings file
 * @param {(root: string) => void} [before] prepare folders
 * @returns {{ root: string, status: number|null, out: string, unit: string }}
 */
function update(envLine, before = () => {}) {
  const root = tempDir('lh-own-').replace(/\\/g, '/');
  fs.mkdirSync(`${root}/etc`, { recursive: true });
  before(root);
  fs.writeFileSync(`${root}/etc/env`, `PORT=3000\n${envLine(root) ?? ''}\n`);
  fs.writeFileSync(`${root}/run.sh`, scriptFor(root));
  const r = spawnSync('bash', [`${root}/run.sh`], { timeout: 300000, encoding: 'utf8' });
  /** Text of a file, empty if missing. */
  const read = (/** @type {string} */ f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
  return { root, status: r.status, out: `${r.stdout}${r.stderr}\n${read(`${root}/owner.log`)}`, unit: read(`${root}/etc/app.service`) };
}

const DEFAULT = 'var/lib/layerholm';

test('own DATA_DIR: the update creates no default folder and works on the own one', SKIP, () => {
  const r = update((root) => `DATA_DIR=${root}/srv/own`, (root) => fs.mkdirSync(`${root}/srv/own`, { recursive: true }));
  assert.equal(r.status, 0, r.out);
  assert.equal(fs.existsSync(`${r.root}/${DEFAULT}`), false, 'the default data folder was created');
  assert.ok(fs.existsSync(`${r.root}/srv/own/printfiles`) && fs.existsSync(`${r.root}/srv/own/backups`), r.out);
  assert.ok(!(/^ReadWritePaths=(.*)$/m.exec(r.unit)?.[1] ?? '').includes(DEFAULT), r.unit);
  assert.match(r.out, new RegExp(`KEY=${r.root}/srv/own/gateway-key.json`), 'the key copy of the gateway goes into the own folder');
  assert.doesNotMatch(r.out, new RegExp(`chown -R layerholm:layerholm ${r.root}/srv`), 'an own folder is not taken over as a whole');
});

test('own DATA_DIR that does not exist yet (quoted): it is created, the default one is not', SKIP, () => {
  const r = update((root) => `DATA_DIR="${root}/mnt/disk/lh/"`);
  assert.equal(r.status, 0, r.out);
  assert.ok(fs.existsSync(`${r.root}/mnt/disk/lh/printfiles`) && !fs.existsSync(`${r.root}/${DEFAULT}`), r.out);
});

test('DATA_DIR on a system folder or relative: stop before anything is created', SKIP, () => {
  for (const value of ['/srv', 'data']) {
    const r = update((root) => `DATA_DIR=${value === 'data' ? value : `${root}${value}`}`, (root) => fs.mkdirSync(`${root}/srv`, { recursive: true }));
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /FEHLER: DATA_DIR .* Nichts wurde geändert/);
    assert.equal(fs.existsSync(`${r.root}/var`), false);
    assert.deepEqual(fs.readdirSync(path.join(r.root, 'srv')), []);
  }
});

test('default folder (no line, empty line or written out): as before, taken over as a whole', SKIP, () => {
  for (const line of [() => null, () => 'DATA_DIR=', (/** @type {string} */ root) => `DATA_DIR=${root}/${DEFAULT}`]) {
    const r = update(line);
    assert.equal(r.status, 0, r.out);
    assert.ok(fs.existsSync(`${r.root}/${DEFAULT}/printfiles`), r.out);
    assert.match(r.out, new RegExp(`chown -R layerholm:layerholm ${r.root}/${DEFAULT}\\n`));
    assert.match(r.out, new RegExp(`chmod 750 ${r.root}/${DEFAULT}\\n`));
  }
});

/** Write paths of the app service for this data folder (fixed paths: a practice folder may contain spaces). @param {string} data */
function writePaths(data) {
  const root = tempDir('lh-own-wp-').replace(/\\/g, '/');
  fs.writeFileSync(`${root}/run.sh`, `set -euo pipefail
NAME=layerholm; APP_DIR=/opt/layerholm; DATA_DIR='${data}'; PRINT_DIR="$DATA_DIR/printfiles"
ENV_FILE='${root}/none'; UNIT_FILE='${root}/app.service'; UNIT_OLD="$UNIT_FILE.old"
${part('# env_value <name>', '# healthy_target_read')}
${part('echo "==> Dienst einrichten"', 'systemctl daemon-reload')}
`);
  const r = spawnSync('bash', [`${root}/run.sh`], { timeout: 300000, encoding: 'utf8' });
  return { out: r.stdout, line: /^ReadWritePaths=(.*)$/m.exec(fs.readFileSync(`${root}/app.service`, 'utf8'))?.[1] ?? '' };
}

test('write paths of the service: the own data folder; one with a space outside /mnt and /media only gets a note', SKIP, () => {
  assert.deepEqual(writePaths('/srv/own').line.split(' ').sort(), ['-/media', '-/mnt', '-/srv/own', '-/srv/own/printfiles']);
  const spaced = writePaths('/srv/my data');
  assert.deepEqual(spaced.line.split(' ').sort(), ['-/media', '-/mnt']);
  assert.match(spaced.out, /„\/srv\/my data“ enthält ein Leerzeichen/);
});

test('the gateway service closes the own data folder and starts without the default one', SKIP, () => {
  const root = tempDir('lh-own-gw-').replace(/\\/g, '/');
  fs.writeFileSync(`${root}/u.service`, '[Service]\nInaccessiblePaths=/var/lib/layerholm\n');
  const script = `ROOT_DIR=''; DATA_DIR=/mnt/lh\n${part('gateway_hide_data() {', '# gateway_service_file')}\ngateway_hide_data '${root}/u.service'\n`;
  fs.writeFileSync(`${root}/run.sh`, script);
  spawnSync('bash', [`${root}/run.sh`], { timeout: 300000, encoding: 'utf8' });
  assert.match(fs.readFileSync(`${root}/u.service`, 'utf8'), /^InaccessiblePaths=-\/mnt\/lh -\/var\/lib\/layerholm$/m);
});
