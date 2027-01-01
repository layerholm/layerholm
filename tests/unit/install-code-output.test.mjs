// The update helper writes the output of install.sh into a log that admins read. Every output line that can carry the set-up code has to be
// dropped by its filter: the lines of the closing block of install.sh and the line of the app (the script shows the service log when a version does not
// start). On Windows the helper keeps no output of the setup at all. Run: node --test tests/unit/install-code-output.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';
import { BASH } from './shell-probe.helpers.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** @param {string} rel @returns {string} text of the repository with LF */
const read = (rel) => fs.readFileSync(ROOT + rel, 'utf8').replace(/\r\n/g, '\n');
const INSTALL = read('layerholm/install.sh');
const FILTER = /\{ (grep --line-buffered -viE '[^']*') \|\| true; \}/.exec(read('layerholm/helper/update-helper.sh'))?.[1] ?? '';
const CODE = 'QX7K-93MD-2PZA';
const opts = { skip: !BASH && 'no bash' };

/** Output of the closing block of install.sh with a set-up code, unfiltered. @param {number} proxy @returns {string} */
function closing(proxy) {
  const from = INSTALL.indexOf('VERSION_TEXT="$(cat');
  const block = INSTALL.slice(from, INSTALL.indexOf('\nfi\n', from) + 4);
  const dir = tempDir('lh-out-').replace(/\\/g, '/');
  fs.writeFileSync(`${dir}/setup-code.txt`, `${CODE}\n`);
  return bash(`set -eu\nAPP_DIR='${dir}'; DATA_DIR='${dir}'; NAME=x; PROXY_OK=${proxy}; PORT=3000; IP=10.0.0.1; SMB_PW=x; ENV_FILE=/e\n`
    + `GATEWAY_ENV_FILE='${dir}/none'; PREVIOUS_DIR='${dir}'; GW_ENV_OLD=old.env\nsystemctl() { return 0; }\nhostname() { echo werkstatt; }\n${block}`);
}
/** Run a bash script text, its output. @param {string} text @param {string} [input] @returns {string} */
function bash(text, input) {
  const file = `${tempDir('lh-out-').replace(/\\/g, '/')}/run.sh`;
  fs.writeFileSync(file, text);
  const r = spawnSync('bash', [file], { encoding: 'utf8', input, timeout: 300000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
/** What the update log gets: the output behind the filter of the update helper. @param {string} output @returns {string} */
const logged = (output) => bash(`export LC_ALL=C\n${FILTER} || true\n`, output);

test('no line of install.sh with the set-up code reaches the log of the update helper', opts, () => {
  // source guard: without the filter found in the helper the checks below would prove nothing
  assert.ok(FILTER, 'the filter of the update helper was not found');
  for (const proxy of [0, 1]) {
    const output = closing(proxy);
    assert.ok(output.split('\n').filter((l) => l.includes(CODE)).length >= 2, output); // the code itself and the finished link
    assert.doesNotMatch(logged(output), new RegExp(CODE));
  }
});

test('the line of the app with the set-up code (service log in the output of install.sh) is dropped, too', opts, () => {
  const line = /console\.log\(`(Einrichtungscode[^`]*)`\)/.exec(read('layerholm/lib/auth/setup-code.js'))?.[1] ?? '';
  // source guard: the filter only helps if the app's own line really carries the code
  assert.ok(line.includes('${code}'));
  assert.doesNotMatch(logged(`Dez 31 layerholm node[1]: ${line.replace('${code}', CODE)}\n`), new RegExp(CODE));
});

test('counter-proof: a finished link without a word of the filter would be logged', opts, () => {
  assert.match(logged(`   Fertiger Link (Code schon drin):  http://10.0.0.1:3000/#setup-code=${CODE}\n`), new RegExp(CODE));
});

// source guard: the Windows setup cannot run here
test('Windows: the update helper keeps no output of the setup, and the silent run never starts the link with the code', () => {
  assert.match(read('tools/windows/update-helper/install.mjs'), /spawn\(setup, setupArguments\(root, log\),\n\s*\{ stdio: 'ignore'/);
  assert.match(read('tools/windows/update-helper/install.mjs'), /\['\/VERYSILENT'/);
  const iss = read('tools/windows/layerholm.iss');
  assert.match(iss, /^Filename: "\{code:BrowserTarget\}";.*skipifsilent/m);
  for (const line of iss.split('\n').filter((l) => /\bLog\(.*SetupCode/.test(l))) assert.match(line, /Length\(SetupCodeCached\)/); // only its length
});
