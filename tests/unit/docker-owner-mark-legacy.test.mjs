// german-all: allow legacy names (old name of the owner marker, written by the real previous version)
// The marker of the owner of the Docker data folder (docker-entrypoint.sh): the start takes over the one of earlier versions, so it does not walk the
// whole data folder again. Producer is the ownership part of the REAL previous version (git commit b660c91f), reader the part of this version.
// The previous part runs again in between (way back), with another owner: its marker counts.
// Run: node --test tests/unit/docker-owner-mark-legacy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, SKIP, slash, read, environment } from './docker-entrypoint.helpers.mjs';

const PREVIOUS = 'b660c91f';
const git = spawnSync('git', ['-c', 'safe.directory=*', 'show', `${PREVIOUS}:layerholm/docker-entrypoint.sh`], { timeout: 300000, encoding: 'utf8', cwd: import.meta.dirname });
const OLD = git.status === 0 ? git.stdout.replace(/\r\n/g, '\n') : '';

/** The ownership part of an entrypoint: from the marker to the line that writes it. @param {string} script */
function part(script) {
  const from = script.indexOf('  OWNER_MARK="$DATA_DIR/'), to = script.indexOf('\n', script.indexOf('[ -L "$OWNER_MARK" ] ||', from));
  assert.ok(from > 0 && to > from, 'ownership part found');
  const table = slash(path.join(import.meta.dirname, '..', '..', 'layerholm', 'legacy', 'aliases-p1.tsv'));
  return script.slice(from, to).replaceAll('/app/legacy/aliases-p1.tsv', `'${table}'`);
}

/**
 * Run the part for an app user with this number; returns the arguments of the walk through the data folder.
 * @param {ReturnType<typeof environment>} u
 * @param {string} script entrypoint
 * @param {number} uid
 * @returns {string}
 */
function start(u, script, uid) {
  fs.writeFileSync(path.join(u.bin, 'id'), `#!/bin/sh\necho ${uid}\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(u.bin, 'find'), `#!/bin/sh\necho "find $*" >> '${slash(u.log)}'\n`, { mode: 0o755 });
  fs.rmSync(u.log, { force: true });
  const file = path.join(u.tmp, 'owner.sh');
  const bin = slash(u.bin);
  const lines = ['set -e', 'APP_GROUP=layerholm', 'GATEWAY_DIR=/nowhere', `export PATH='${bin}':"$PATH"`,
    `if command -v cygpath >/dev/null; then export PATH="$(cygpath -u '${bin}'):$PATH"; fi`, part(script)];
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
  const r = spawnSync('bash', [file], { encoding: 'utf8', env: { ...process.env, DATA_DIR: slash(u.data) }, timeout: 300000 });
  assert.equal(r.status, 0, r.stderr);
  return read(u.log).split('\n').find((line) => line.startsWith('find ')) ?? '';
}

test('the marker of the previous version is taken over, and after a way back its newer content counts', { skip: SKIP.skip || (!OLD && `no git or commit ${PREVIOUS}`) }, () => {
  const u = environment();
  /** @returns {string} the marker files */
  function marks() {
    return fs.readdirSync(u.data).filter((n) => n.startsWith('.layerholm')).sort().join();
  }
  assert.doesNotMatch(start(u, OLD, 1000), /-maxdepth/, 'first start: the whole tree');
  assert.equal(marks(), '.layerholm-besitzer');
  assert.match(start(u, SCRIPT, 1000), /-maxdepth 2/, 'update: only the top levels, the marker is taken over');
  assert.equal(marks(), '.layerholm-owner');
  // way back with another PUID, then the second update with the first one again: the files in the depth belong to 2000 now
  start(u, OLD, 2000);
  assert.equal(marks(), '.layerholm-besitzer,.layerholm-owner');
  assert.doesNotMatch(start(u, SCRIPT, 1000), /-maxdepth/, 'the whole tree again');
  assert.equal(marks(), '.layerholm-owner');
});
