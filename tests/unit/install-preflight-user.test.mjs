// sec13b question 5: the pre-check of install.sh starts the new, not yet running version as the app user, not as root. The functions of
// install.sh run with stand-ins for id, runuser, chown, node and curl. Counterproof: INSTALL_SH=<old install.sh> → red.
// Run: node --test tests/unit/install-preflight-user.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tempDir } from '../../tools/temp-run.mjs';

const SOURCE = process.env.INSTALL_SH || fileURLToPath(new URL('../../layerholm/install.sh', import.meta.url));
const SCRIPT = fs.readFileSync(SOURCE, 'utf8').split('\r\n').join('\n');
/** A function of install.sh. @param {string} name @returns {string} */
const shellFunction = (name) => SCRIPT.match(new RegExp(`^${name}\\(\\) \\{[\\s\\S]*?\\n\\}\\n`, 'm'))?.[0] ?? '';

/** Run one pre-check. @param {string} check function name @param {boolean} user does the user exist? @param {number} starts expected starts @returns {string[]} the calls */
function run(check, user, starts) {
  const dir = tempDir('lh-preflight-').replace(/\\/g, '/');
  const script = `set -euo pipefail
NAME=layerholm; NO_PROBE=0; LOG='${dir}/calls'
id() { ${user ? 'return 0' : 'return 1'}; }
chown() { :; }
chmod() { :; }
# exec runs a program, not a function: the stand-ins are files on the PATH. They keep running like the real program: one that
# ends between two checks looks like a crash. Only making the key is done at once
STAY='case "$*" in *--create-key*) ;; *) exec sleep 60 ;; esac'
mkdir -p '${dir}/bin'
printf '#!/bin/sh\\necho "as $2: $4 $5 $6" >> "%s"\\n%s\\n' "$LOG" "$STAY" > '${dir}/bin/runuser'
printf '#!/bin/sh\\ncase "$*" in *createServer*) echo 4999 ;; *) echo "root: node $*" >> "%s"; %s ;; esac\\n' "$LOG" "$STAY" > '${dir}/bin/node'
/bin/chmod +x '${dir}/bin/runuser' '${dir}/bin/node'
PATH="$(cd '${dir}/bin' && pwd):$PATH"
# healthy once every expected start is noted: on a busy computer the program starts later than after one second
curl() { [ "$(cat "$LOG" 2>/dev/null | wc -l)" -ge ${starts} ]; }
${shellFunction('probe_run')}${shellFunction(check)}
${check} '${dir}' >/dev/null
`;
  const r = spawnSync('bash', ['-c', script], { encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return fs.readFileSync(`${dir}/calls`, 'utf8').trim().split('\n');
}

for (const [check, starts] of /** @type {const} */ ([['preflight', 1], ['gateway_preflight', 2]])) {
  test(`${check}: the new program runs as the app user`, () => {
    const calls = run(check, true, starts);
    assert.equal(calls.length, starts, calls.join('\n'));
    assert.ok(calls.every((c) => c.startsWith('as layerholm: node ')), calls.join('\n'));
  });
}

test('without the user the pre-check still runs', () => {
  assert.match(run('preflight', false, 1).join('\n'), /^root: node .*server\.js$/);
});
