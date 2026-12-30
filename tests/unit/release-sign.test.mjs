// Signing a release (tools/release-sign.mjs): package and Windows setup in one call, and the helper's own signature check
// (tools/windows/update-helper/release-signature.mjs) against real signatures of ssh-keygen.
// Run: node --test tests/unit/release-sign.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir } from '../../tools/temp-run.mjs';
import { KEYGEN } from '../../tools/release-keys.mjs';
import { signatureFits, trustedKeys } from '../../tools/windows/update-helper/release-signature.mjs';
import { setupManifestRead, setupVersion } from '../../tools/windows/update-helper/setup-manifest.mjs';
import { signature, testKey } from '../update-helper-world.mjs';
import { setupBytes } from '../update-helper-windows-world.mjs';
import { SKIP } from '../update-helper-refused.mjs';

const TOOL = path.resolve(import.meta.dirname, '../../tools/release-sign.mjs');
const TAG = 'v2026.12.24-2';

/** A folder with package, setup and key as before signing. @param {{ setup?: Buffer|null }} [opt] */
function folder({ setup = setupBytes('2026-12-24-2 (def5678)') } = {}) {
  const root = tempDir('lh-sign-');
  const key = testKey(root);
  fs.mkdirSync(path.join(root, 'layerholm', 'helper'), { recursive: true });
  fs.writeFileSync(path.join(root, 'layerholm', 'VERSION'), '2026-12-24-2 (def5678)\n');
  fs.writeFileSync(path.join(root, 'layerholm', 'helper', 'release-signers'), `# test\n${key.line}\n`);
  assert.equal(spawnSync('tar', ['-czf', 'layerholm.tar.gz', 'layerholm'], { cwd: root, timeout: 60000 }).status, 0);
  if (setup) fs.writeFileSync(path.join(root, 'Layerholm-Setup.exe'), setup);
  /** Sign with these extra switches. @param {string[]} more */
  const sign = (...more) => spawnSync(process.execPath, [TOOL, '--key', key.file, '--release', TAG, '--package', path.join(root, 'layerholm.tar.gz'), ...more],
    { encoding: 'utf8', timeout: 60000 });
  return { root, key, sign, has: (/** @type {string} */ n) => fs.existsSync(path.join(root, n)) };
}

test('ein Aufruf signiert Paket und Setup', SKIP, () => {
  const f = folder();
  const r = f.sign();
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr, /NOT in the package/);
  const keys = trustedKeys(f.key.line);
  for (const name of ['layerholm-release.txt', 'layerholm-setup.txt']) {
    assert.ok(signatureFits(fs.readFileSync(path.join(f.root, name)), fs.readFileSync(path.join(f.root, `${name}.sig`), 'utf8'), keys), name);
  }
  const size = fs.statSync(path.join(f.root, 'Layerholm-Setup.exe')).size;
  assert.equal(setupManifestRead(fs.readFileSync(path.join(f.root, 'layerholm-setup.txt'), 'utf8'), TAG)?.size, size);
  assert.equal(fs.readFileSync(path.join(f.root, 'layerholm-release.txt'), 'utf8').split('\n').length, 5, 'Datei der Linux-Helfer hat weiter vier Zeilen');
});

test('ohne Setup oder mit einem Setup anderer Version wird nichts signiert', SKIP, () => {
  const none = folder({ setup: null });
  assert.match(none.sign().stderr, /Layerholm-Setup\.exe is missing/);
  assert.equal(none.has('layerholm-release.txt'), false);
  assert.equal(none.sign('--without-setup').status, 0);
  assert.deepEqual([none.has('layerholm-release.txt.sig'), none.has('layerholm-setup.txt')], [true, false]);
  const old = folder({ setup: setupBytes('2026-12-24 (def5678)') });
  assert.match(old.sign().stderr, /has version "2026-12-24 \(def5678\)", not v2026\.12\.24-2/);
  assert.equal(old.has('layerholm-release.txt'), false);
});

test('Signaturprüfung: nur unser Schlüssel, unser Zweck, genau diese Bytes', SKIP, () => {
  const root = tempDir('lh-sig-');
  const [ours, other] = [testKey(root, 'a'), testKey(root, 'b')];
  const text = 'layerholm-setup 1\n';
  const sig = signature(ours.file, root, text).toString('utf8');
  const keys = trustedKeys(`# x\n${other.line}\n${ours.line} comment\n`);
  assert.equal(keys.length, 2);
  assert.equal(signatureFits(Buffer.from(text), sig, keys), true);
  assert.equal(signatureFits(Buffer.from(`${text} `), sig, keys), false);
  assert.equal(signatureFits(Buffer.from(text), sig, trustedKeys(other.line)), false);
  assert.equal(signatureFits(Buffer.from(text), sig, []), false);
  const file = path.join(root, 'purpose');
  fs.writeFileSync(file, text);
  assert.equal(spawnSync(KEYGEN, ['-Y', 'sign', '-f', ours.file, '-n', 'git', file], { timeout: 60000 }).status, 0);
  assert.equal(signatureFits(Buffer.from(text), fs.readFileSync(`${file}.sig`, 'utf8'), keys), false, 'für einen anderen Zweck signiert');
  const lines = sig.trimEnd().split('\n'), raw = Buffer.from(lines.slice(1, -1).join(''), 'base64');
  for (let at = 0; at < raw.length; at += 1) {
    const changed = Buffer.from(raw);
    changed[at] ^= 1;
    assert.equal(signatureFits(Buffer.from(text), `${lines[0]}\n${changed.toString('base64')}\n${lines.at(-1)}\n`, keys), false, `Byte ${at}`);
  }
  assert.deepEqual(trustedKeys('layerholm-release ssh-ed25519 AAAA\nother namespaces="layerholm-release" ssh-ed25519 AAAA\n'), []);
});

test('Version aus den Dateieigenschaften', () => {
  assert.equal(setupVersion(setupBytes('2026-12-24-2 (def5678)')), '2026-12-24-2 (def5678)');
  assert.equal(setupVersion(Buffer.from('nothing')), '');
});
