// tools/windows/build.ps1 takes node.exe and WinSW only with the SHA-256 written down next to their versions, and checks before
// anything of them is used. Run with two made-up files. Counter-check: without the check the script gets further and fails elsewhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';
import { read, PS_SKIP } from './windows-gateway.helpers.mjs';

test('build.ps1 stops at a file with another sum, before anything is staged', PS_SKIP, () => {
  const folder = tempDir('lh-build-sums-');
  for (const name of ['node.exe', 'WinSW-x64.exe', 'ISCC.exe']) fs.writeFileSync(path.join(folder, name), 'not the real program');
  const script = fileURLToPath(new URL('../../tools/windows/build.ps1', import.meta.url));
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Node', path.join(folder, 'node.exe'),
    '-WinSW', path.join(folder, 'WinSW-x64.exe'), '-Iscc', path.join(folder, 'ISCC.exe'), '-Out', folder],
  { encoding: 'utf8', timeout: 300000, env: { ...process.env, TEMP: folder, TMP: folder } });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr.replace(/\s+/g, ''), /SHA-256mismatchfornode\.exe/);
  assert.equal(fs.existsSync(path.join(folder, 'layerholm-windows-stage')), false);
});

// source guard: both inputs are in the list; a run with a real node.exe and a wrong WinSW needs the 90 MB runtime of the build PC
test('both programs have a sum, and the check stands before their first use', () => {
  const ps = read('tools/windows/build.ps1');
  assert.match(ps, /Path = \$Node; Sha256 = '[0-9a-f]{64}'/);
  assert.match(ps, /Path = \$WinSW; Sha256 = '[0-9a-f]{64}'/);
  assert.ok(ps.indexOf('Get-FileHash') < ps.indexOf('& $Node'));
});
