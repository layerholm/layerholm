// An aborted update puts the previous version back even when nobody can read the output any more (S13B-1), and root never writes into what the app
// put into its own folder (S13B-5). The functions come from install.sh and docker-entrypoint.sh; roll_back, systemctl and chown are stubs.
// The same ways with real systemd and a cut SSH connection are not part of this file (test container).
// Run: node --test tests/unit/install-abort.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BASH, REGION, SCRIPT, bashRun, bashText, content, run, slash, versionCreate } from './install-swap.helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

const SKIP = { skip: !BASH && 'kein bash' };
const ENTRYPOINT = fs.readFileSync(new URL('../../layerholm/docker-entrypoint.sh', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/**
 * A practice tree with a previous version in app.old.
 * @returns {{ tmp: string, head: string, log: () => string }}
 */
function world() {
  const tmp = tempDir('lh-ab-');
  fs.mkdirSync(path.join(tmp, 'app.old'));
  fs.writeFileSync(path.join(tmp, 'app.old', 'VERSION'), 'alt');
  fs.mkdirSync(path.join(tmp, 'app'));
  const t = slash(tmp);
  const head = ['set -euo pipefail', `APP_DIR='${t}/app'; DATA_DIR='${t}'; NAME=layerholm; ENV_FILE='${t}/env'; ROOT_DIR='${t}'`,
    `systemctl() { echo "$*" >> '${t}/calls'; }`, REGION,
    // the stub says something first, as the real one does: a line that fails must not end it
    `roll_back() { echo "rolling back"; echo "rolled back" >> '${t}/calls'; }`,
    `healthy_target_read() { :; }; after_start() { echo "checking"; echo "checked" >> '${t}/calls'; }; HEALTH_PORT=3000`,
    'SWAP_ITEMS="VERSION"; OLD_DIR="$APP_DIR.old"; gw_folder() { :; }; previous_hand_back() { :; }'].join('\n');
  return { tmp, head, log: () => (fs.existsSync(path.join(tmp, 'calls')) ? fs.readFileSync(path.join(tmp, 'calls'), 'utf8') : '') };
}

// the reader is gone (SSH connection cut, pipe closed) and SIGPIPE is ignored, as under systemd; the output closed altogether
const LOST = { 'a broken pipe': "trap '' PIPE; exec > >(true) 2>&1; sleep 1", 'a closed output': "trap '' PIPE; exec >&- 2>&-" };

for (const [label, lose] of Object.entries(LOST)) {
  test(`abort by a signal with ${label}: the previous version comes back`, SKIP, () => {
    const w = world();
    bashText(`${w.head}\nUPDATE_RUNNING=1\ntrap abort_rollback HUP TERM INT\n${lose}\nkill -HUP $$\nsleep 1`);
    assert.match(w.log(), /rolled back/, w.log());
  });

  test(`failing line after the swap with ${label}: the new version is still checked`, SKIP, () => {
    const w = world();
    bashText(`${w.head}\nUPDATE_RUNNING=1\ntrap end_check EXIT\n${lose}\nfalse`);
    assert.match(w.log(), /checked/, w.log());
  });

  test(`abort between stop and swap with ${label}: the program files and the service come back`, SKIP, () => {
    const w = world();
    const moved = `change_begin swap\nmkdir -p "$APP_DIR"\n${lose}\nkill -TERM $$\nsleep 1`;
    bashText(`${w.head}\n${moved}`);
    assert.equal(fs.existsSync(path.join(w.tmp, 'app', 'VERSION')), true, 'program part is back');
    assert.match(w.log(), /start layerholm/);
  });
}

test('a signal during the way back does not cut it short, and the output is kept in the log file', SKIP, () => {
  const w = world();
  bashText(`${w.head}\nUPDATE_LOG='${slash(w.tmp)}/u.log'; RUN_LOG='${slash(w.tmp)}/run.log'\n`
    + `roll_back() { kill -TERM $$; kill -HUP $$; echo "rolled back" >> '${slash(w.tmp)}/calls'; }\n`
    + 'UPDATE_RUNNING=1\ntrap abort_rollback HUP TERM INT\nkill -HUP $$\nsleep 1');
  assert.match(w.log(), /rolled back/);
  assert.match(fs.readFileSync(path.join(w.tmp, 'run.log'), 'utf8'), /ABBRUCH während des Updates/);
});

/**
 * The shell function `name` of a script.
 * @param {string} script
 * @param {string} name
 * @returns {string}
 */
function shellFunction(script, name) {
  const from = script.indexOf(`\n${name}() {`) + 1;
  assert.ok(from > 0, `function ${name} is missing`);
  return script.slice(from, script.indexOf('\n}\n', from) + 3);
}

// install without the owner switches (the users do not exist on the test machine)
const NO_OWNER_INSTALL = 'install() { local a=(); while [ $# -gt 0 ]; do case "$1" in -o|-g) shift 2 ;; *) a+=("$1"); shift ;; esac; done;\n'
  + 'command install "${a[@]}"; }\n';

test('key copy for the app: a folder at its place is removed, nothing is written into it (install.sh)', SKIP, () => {
  const tmp = tempDir('lh-ak-');
  const t = slash(tmp);
  fs.writeFileSync(path.join(tmp, 'key'), 'secret');
  fs.mkdirSync(path.join(tmp, 'gateway-key.json'));
  const r = bashText('set -euo pipefail\nNAME=layerholm\n' + NO_OWNER_INSTALL
    + `${shellFunction(SCRIPT, 'app_key_put')}\napp_key_put '${t}/key' '${t}/gateway-key.json'\n`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.statSync(path.join(tmp, 'gateway-key.json')).isFile(), 'the key lies where the app reads it');
  assert.equal(fs.readFileSync(path.join(tmp, 'gateway-key.json'), 'utf8'), 'secret');
});

test('key copy for the app: the same in the container start (docker-entrypoint.sh)', SKIP, () => {
  const tmp = tempDir('lh-ak-');
  const t = slash(tmp);
  fs.mkdirSync(path.join(tmp, 'gateway'));
  fs.writeFileSync(path.join(tmp, 'gateway', 'sync-key.json'), 'secret');
  fs.mkdirSync(path.join(tmp, 'gateway-key.json'));
  const r = bashText(`set -e\nDATA_DIR='${t}'; GATEWAY_DIR='${t}/gateway'; PRINTFILES_DIR='${t}/print'; APP_GROUP=g\n`
    + 'chmod() { :; }\n' + NO_OWNER_INSTALL
    + `${shellFunction(ENTRYPOINT, 'gateway_app_side')}\ngateway_app_side\n`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.statSync(path.join(tmp, 'gateway-key.json')).isFile());
});

test('setup code on the screen: only a plain file is read', () => {
  // source guard: the line runs at the end of a whole installation, and a planted link cannot be made on every test machine
  assert.match(SCRIPT, /if \[ -f "\$DATA_DIR\/setup-code\.txt" \] && \[ ! -L "\$DATA_DIR\/setup-code\.txt" \]/);
});

// name of the gateway folder before the rename, from the table of old names (as install.sh reads it)
const OLD_GATEWAY = /^dir\t(\S+)\tgateway\t/m.exec(fs.readFileSync(new URL('../../layerholm/legacy/aliases-p1.tsv', import.meta.url), 'utf8'))?.[1] ?? '';

/**
 * The state after a kill -9 between the swap and the start check: the new version in the program folder (with a folder the old one does not
 * have), the old one complete in .old with its mark, and the version before that in .previous.
 * @returns {{ tmp: string, src: string, app: string }}
 */
function killed() {
  const tmp = tempDir('lh-ak-');
  const src = path.join(tmp, 'src'), app = path.join(tmp, 'app');
  versionCreate(src, 'new', true, false);
  versionCreate(app, 'new', true, false);
  versionCreate(`${app}.old`, 'old', true, false);
  versionCreate(`${app}.previous`, 'earlier', true, false);
  fs.mkdirSync(path.join(app, 'gateway'));
  fs.mkdirSync(path.join(`${app}.old`, OLD_GATEWAY));
  fs.writeFileSync(path.join(`${app}.old`, '.moved'), 'server.js package.json public lib shared legacy VERSION LICENSE THIRD-PARTY.md ' + `${OLD_GATEWAY} gateway\n`);
  return { tmp, src, app };
}

test('next run after a kill: the parts only the new version has do not stay in the old one (bt13-2)', SKIP, () => {
  const w = killed();
  const r = bashRun({ real: true }, w.tmp, w.src, w.app);
  assert.equal(r.status, 0, r.outText);
  // source guard: these look at the practice folder after the run; the guard takes the folder name read from the table for a source file
  assert.equal(fs.existsSync(path.join(w.app, 'gateway')), false, 'the new gateway folder is gone');
  // source guard: as above
  assert.ok(fs.existsSync(path.join(w.app, OLD_GATEWAY)), 'the old one is back');
});

test('--rollback after a kill goes back one version, not two (bt13-1)', SKIP, () => {
  const w = killed();
  process.env.ROOT_DIR = slash(w.tmp);   // the script sets it at its top, the extracted sections do not
  let r;
  try { r = bashRun({ real: true, start: 'back' }, w.tmp, w.src, w.app); } finally { delete process.env.ROOT_DIR; }
  assert.equal(r.status, 0, r.outText);
  assert.equal(content(w.app, 'VERSION'), 'old', r.outText);
  assert.equal(content(`${w.app}.previous`, 'VERSION'), 'earlier', 'the version before stays for another --rollback');
});

/**
 * A fake command in front of the real one for the runs of `work`.
 * @param {string} name
 * @param {string} body shell lines
 * @param {() => void} work
 */
function withFake(name, body, work) {
  const dir = tempDir('lh-fk-');
  fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  process.env.LH_FAKE_BIN = dir;
  try { work(); } finally { delete process.env.LH_FAKE_BIN; }
}

test('full disk: a German message before anything is stopped, nothing half copied stays (bt13-3)', SKIP, () => {
  withFake('df', 'echo "head"; echo "x 100 99 2048 99% /"', () => {
    const r = run({});
    assert.equal(r.status, 1, r.outText);
    assert.match(r.outText, /FEHLER: Zu wenig Speicherplatz .*2 MB frei/);
    assert.equal(r.log, '', 'no service was stopped');
    assert.equal(fs.existsSync(`${r.app}.new`) || fs.existsSync(`${r.app}.old`), false);
    assert.equal(content(r.app, 'server.js'), 'old');
  });
});

test('the way back gives the data folder to the app again (bt13-4)', SKIP, () => {
  const w = world();
  const calls = slash(path.join(w.tmp, 'calls'));
  const t = slash(w.tmp);
  bashText([`set -euo pipefail\nAPP_DIR='${t}/app'; DATA_DIR='${t}'; NAME=layerholm; ENV_FILE='${t}/env'; SWAP_ITEMS=VERSION`,
    `systemctl() { :; }`, REGION, `chown() { echo "chown $*" >> '${calls}'; }\ngw_folder() { :; }`,
    'names_back_auto() { :; }; env_file_back() { :; }; data_paths_back() { :; }; previous_hand_back() { :; }\nroll_back\n'].join('\n'));
  assert.match(w.log(), /chown -R layerholm:layerholm /);
});
