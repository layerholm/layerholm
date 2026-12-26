// The package build stops on a red check: the whole output of the failed step appears, also for a tsc that dies without a type message.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';
import { redOutput } from '../../tools/check.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** Run the type check with a stand-in for tsc. @param {string} program text of the stand-in @returns {string} everything it printed */
function typeCheck(program) {
  const ts = tempDir('lh-ts-');
  fs.mkdirSync(path.join(ts, 'typescript', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(ts, 'typescript', 'bin', 'tsc'), program);
  const r = spawnSync(process.execPath, ['tools/type-check.mjs', '--only', 'browser'], { cwd: ROOT, encoding: 'utf8', timeout: 300000, env: { ...process.env, LAYERHOLM_TS: ts } });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  return r.stdout + r.stderr;
}

test('a tsc that crashes: exit status, free memory and its whole output are printed', () => {
  const out = typeCheck("console.log('cause in the first line'); for (let i = 0; i < 80; i++) console.log('  at frame ' + i); process.exit(1);");
  assert.match(out, /tsc ended with 1 \(free memory \d+ MB\):\ncause in the first line\n/);
  assert.match(out, /at frame 79/);
});

test('a tsc that ends without a word: the message says so', () => {
  assert.match(typeCheck('process.exit(1);'), /tsc ended with 1 \(free memory \d+ MB\):\n\(no output: /);
});

test('the package build prints the whole output of red steps, not only the last lines', () => {
  const lines = Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n');
  const text = redOutput({ red: ['types'], results: { types: { out: lines }, code: { out: 'green' } } });
  assert.ok(text.startsWith('--- types ---\nline 0\n') && text.endsWith('line 99') && !text.includes('green'));
  // source guard: the build stops at its own top level and cannot be imported
  assert.match(fs.readFileSync(path.join(ROOT, 'tools', 'build-packages.mjs'), 'utf8'), /console\.error\(redOutput\(chain\)\);/);
});
