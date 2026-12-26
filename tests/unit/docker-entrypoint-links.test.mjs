// sec13b-4: the container start never follows a link at PRINTFILES_DIR or the gateway folder as root. The root part of docker-entrypoint.sh
// runs on a practice folder with stand-ins for id, adduser, chown, chmod and su-exec. Counterproof: ENTRYPOINT_SH=<old script> → red.
// Run: node --test tests/unit/docker-entrypoint-links.test.mjs   (without bash the tests are skipped)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { environment, slash, SKIP } from './docker-entrypoint.helpers.mjs';

const FILE = process.env.ENTRYPOINT_SH || new URL('../../layerholm/docker-entrypoint.sh', import.meta.url);
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n');
const PART = SOURCE.slice(SOURCE.indexOf('# ---- Old names of folders'), SOURCE.indexOf('\n', SOURCE.indexOf('# ---- End old names')))
  + SOURCE.slice(SOURCE.indexOf('# ---- Guest gateway (M5)'));

/** Run the root part with PRINTFILES_DIR. @param {ReturnType<typeof environment>} u @param {string} printfiles */
function start(u, printfiles) {
  for (const [n, body] of Object.entries({ id: 'case "$1" in -gn) echo layerholm ;; -u) [ -n "${2:-}" ] && echo 1000 || echo 0 ;; -g) echo 1000 ;; esac',
    adduser: 'exit 0', addgroup: 'exit 0' })) fs.writeFileSync(path.join(u.bin, n), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const script = path.join(u.tmp, 'start.sh');
  fs.writeFileSync(script, `set -e\nPUID=1000\nPGID=1000\nexport PATH='${slash(u.bin)}':"$PATH"\nPATH="$(cd '${slash(u.bin)}' && pwd):$PATH"\nset -- true\n${PART}\n`);
  return spawnSync('bash', [script], { encoding: 'utf8', timeout: 300000,
    env: { ...process.env, DATA_DIR: slash(u.data), PRINTFILES_DIR: slash(printfiles), GATEWAY_ENABLED: '0', NODE_OPTIONS: '' } });
}

test('a link at PRINTFILES_DIR, or above it, stops the start before anything is created at its target', SKIP, () => {
  for (const below of ['', 'sub']) {
    const u = environment();
    const target = path.join(u.tmp, 'foreign');
    fs.mkdirSync(path.join(target, 'sub'), { recursive: true });
    const link = path.join(u.tmp, 'share');
    fs.symlinkSync(target, link, 'junction');
    const r = start(u, path.join(link, below));
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /ist eine Verknüpfung/);
    assert.deepEqual(fs.readdirSync(target), ['sub'], 'nothing created at the target');
    assert.deepEqual(fs.readdirSync(path.join(target, 'sub')), []);
    const log = fs.existsSync(u.log) ? fs.readFileSync(u.log, 'utf8') : '';
    assert.doesNotMatch(log, /foreign|share/, 'no chown or chmod there');
  }
});

test('a real print folder is prepared as before', SKIP, () => {
  const u = environment();
  const r = start(u, path.join(u.data, 'printfiles'));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.existsSync(path.join(u.data, 'printfiles', 'Drucke')));
});

test('a link as gateway folder: nothing is created or changed there and the gateway does not start', SKIP, () => {
  const u = environment();
  const target = path.join(u.tmp, 'foreign');
  fs.mkdirSync(target);
  fs.symlinkSync(target, path.join(u.data, 'gateway'), 'junction');
  const script = path.join(u.tmp, 'gw.sh');
  const region = SOURCE.slice(SOURCE.indexOf('gateway_prepare() {'), SOURCE.indexOf('# gateway_app_side'));
  const fakes = 'chown() { echo "chown $*"; }; chmod() { echo "chmod $*"; }; su-exec() { echo "su-exec $*"; }';
  fs.writeFileSync(script, `GATEWAY_DIR='${slash(u.data)}/gateway'; GATEWAY_PROG=/nowhere\n${fakes}\n${region}\ngateway_prepare\n`);
  const r = spawnSync('bash', [script], { encoding: 'utf8', timeout: 300000 });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /^(chown|chmod|su-exec)/m);
});
