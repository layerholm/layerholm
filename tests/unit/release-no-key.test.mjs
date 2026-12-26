// A build for a release must not go out without the public key of the update helper (S13B-6). The real build tool is run; it has to stop
// before its checks. No key is created here.
// Run: node --test tests/unit/release-no-key.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { ROOT, SIGNERS, WITHOUT_KEY, keyLines, releaseKeyProblem } from '../../tools/release-keys.mjs';

const EMPTY = '# no key yet\n\n';
const WITH_KEY = 'layerholm-release namespaces="layerholm-release" ssh-ed25519 AAAA test\n';
const HAS_KEY = keyLines(fs.readFileSync(SIGNERS, 'utf8')).length > 0;

test('release build without a key stops; a key, the switch or a test build let it go on', () => {
  assert.match(releaseKeyProblem('v2026.12.24', EMPTY, []), /not built[\s\S]*--without-key/);
  assert.equal(releaseKeyProblem('v2026.12.24', WITH_KEY, []), '');
  assert.equal(releaseKeyProblem('v2026.12.24', EMPTY, [WITHOUT_KEY]), '');
  assert.equal(releaseKeyProblem(undefined, EMPTY, []), '', 'a build without a release name stays possible');
});

test('build-packages.mjs itself refuses the release build before it does anything', { skip: HAS_KEY && 'the repository has a key' }, () => {
  const version = path.join(ROOT, 'layerholm', 'VERSION');
  const before = fs.existsSync(version) ? fs.readFileSync(version, 'utf8') : null;
  // LAYERHOLM_NO_TS: should the build tool ever go on here, its required type check stops it before it writes anything
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'build-packages.mjs')], { timeout: 300000, encoding: 'utf8',
    env: { ...process.env, LAYERHOLM_RELEASE: 'v2026.12.24', LAYERHOLM_NO_TS: '1' } });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /No public key in layerholm\/helper\/release-signers/);
  // source guard: VERSION is what the build would write first; unchanged content shows that it did nothing
  assert.equal(fs.existsSync(version) ? fs.readFileSync(version, 'utf8') : null, before);
});
