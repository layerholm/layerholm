// j13-9: a test script that uses sharedServer() and forgets s.stop() ends all the same. Before, it printed every OK line and then waited without a word.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';

const HELPERS = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'helpers.mjs')).href;

/** Run a script that starts a shared server. @param {string} rest lines after the start @returns {void} */
function endsByItself(rest) {
  const script = path.join(tempDir('lh-shared-'), 'script.mjs');
  fs.writeFileSync(script, `import { sharedServer } from '${HELPERS}';\nconst { s } = await sharedServer();\n${rest}\nconsole.log('ready', s.isReady);\n`);
  const run = spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 90000 });
  assert.equal(run.error, undefined, 'the script did not end in 90 s');
  assert.deepEqual([run.status, run.stdout.includes('ready true')], [0, true], run.stderr);
}

test('a script with sharedServer and without s.stop() ends by itself', () => endsByItself(''));

test('s.stop() of a shared server still waits for the end of the server', () => endsByItself('await s.stop();'));
