// Every fixed path in the program points at something that exists: in the source tree and in each package (main, Home Assistant add-on,
// Windows setup, Docker image). The mail reading pointed at a script that was not there, while every test used a stand-in for Python.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageCopy } from '../../tools/package-contents.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { checkTree } from './file-paths.helpers.mjs';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
/** Only the Linux installation sets up HTTPS: the old name of that script travels along in legacy/, its target does not. */
const LINUX_ONLY = 'legacy/https-einrichten.sh -> https-setup.sh';
/** @type {Record<string, string[]>} paths a package leaves out on purpose */
const PART_OF_ANOTHER_PACKAGE = { main: [], homeassistant: [LINUX_ONLY], windows: [LINUX_ONLY] };

test('source tree: every fixed path exists', () => {
  const { checked, missing } = checkTree(APP);
  assert.deepEqual(missing, []);
  for (const expected of ['ai/bridge.py', 'gateway/server.js', 'lib/core/data-names-cli.js', 'public', 'lib/backup/backup-worker.js']) {
    assert.ok(checked.includes(expected), `the search no longer finds ${expected}`);
  }
  assert.ok(checked.length > 300, `only ${checked.length} paths found`);
});

for (const target of /** @type {const} */ (['main', 'homeassistant', 'windows'])) {
  test(`package ${target}: every fixed path exists`, () => {
    const to = tempDir('lh-paths-');
    packageCopy(target, to);
    assert.deepEqual(checkTree(to).missing.filter((m) => !PART_OF_ANOTHER_PACKAGE[target].includes(m)), []);
  });
}

/** The image as the Dockerfile builds it. @param {string} to target folder */
function dockerImage(to) {
  const lines = fs.readFileSync(path.join(APP, 'Dockerfile'), 'utf8').split(/\r?\n/).filter((l) => /^COPY (?!.*licenses|LICENSE scale)/.test(l));
  for (const line of lines) {
    const parts = line.slice('COPY '.length).split(/\s+/), dest = parts.pop();
    if (!dest.startsWith('.')) continue; // the entry script goes to /usr/local/bin
    for (const source of parts.filter((p) => !p.endsWith('*') && fs.existsSync(path.join(APP, p)))) copyInto(to, source, dest);
  }
}

/** One source of a COPY line: a folder becomes the destination, a file keeps its name. @param {string} to @param {string} source @param {string} dest */
function copyInto(to, source, dest) {
  const from = path.join(APP, source);
  fs.cpSync(from, path.join(to, fs.statSync(from).isDirectory() ? dest : source), { recursive: true });
}

test('Docker image: every path that the program loads exists', () => {
  const to = tempDir('lh-paths-docker-');
  dockerImage(to);
  assert.deepEqual(checkTree(to).missing.filter((m) => m !== LINUX_ONLY), []);
});

test('counterproof: the wrong folder of the mail reading turns the check red', () => {
  const to = tempDir('lh-paths-broken-');
  packageCopy('main', to);
  const file = path.join(to, 'lib', 'ai', 'ai-queue.js');
  const code = fs.readFileSync(file, 'utf8');
  const broken = code.replace("'..', '..', 'ai'", "'..', 'ai'");
  assert.notEqual(broken, code);
  fs.writeFileSync(file, broken);
  assert.deepEqual(checkTree(to).missing, ['lib/ai/ai-queue.js -> lib/ai/bridge.py']);
});
