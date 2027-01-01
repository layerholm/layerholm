// tools/code-check.mjs: what has to be fixed stands first; the functions that are exempt follow after the sums.
// Run: node --test tests/unit/code-check-order.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const STEPS = Array.from({ length: 30 }, (_, i) => `  const v${i} = 0;`).join('\n');

test('a real violation is printed before the sums, an exempt factory after them', () => {
  const root = tempDir('code-order-'), file = path.join(root, 'layerholm', 'lib', 'util', 'sample.js');
  fs.cpSync(path.join(ROOT, 'tools'), path.join(root, 'tools'), { recursive: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const factory = `/** A factory. */\nexport function createSample() {\n  /** One. */\n  function one() {\n${STEPS}\n  }\n  return { one };\n}\n`;
  fs.writeFileSync(file, `${factory}\n/** Too long. */\nexport function tooLong() {\n${STEPS}\n}\n`);
  const r = spawnSync(process.execPath, [path.join(root, 'tools', 'code-check.mjs'), file], { encoding: 'utf8', timeout: 60000 });
  /** Number of the first output line that fits. @param {RegExp} re @returns {number} */
  function at(re) {
    return r.stdout.split('\n').findIndex((line) => re.test(line));
  }
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(at(/tooLong – /) >= 0 && at(/tooLong – /) < at(/functions measured/), r.stdout);
  assert.ok(at(/createSample – .*\[/) > at(/functions measured/), r.stdout);
});
