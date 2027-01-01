// AGPL-3.0 with additional terms: the license text stays untouched, NOTICE travels wherever LICENSE goes, the program names its license.
// source guard (file): license texts, packaging lists and file headers are texts that have to stay in step; nothing is built here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageCopy, packageFiles, gatewayFiles } from '../../tools/package-contents.mjs';
import { tempDir } from '../helpers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** A file of the repository, byte for byte. @param {string} f @returns {Buffer} */
const bytes = (f) => fs.readFileSync(path.join(ROOT, f));
/** The same as text with LF. @param {string} f @returns {string} */
const read = (f) => bytes(f).toString('utf8').replace(/\r\n/g, '\n');
/** sha256 of the text published by the FSF (https://www.gnu.org/licenses/agpl-3.0.txt) */
const AGPL_SHA256 = '0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0';
const FOLDERS = ['', 'layerholm/', 'layerholm/gateway/public/'];
/** White space does not matter when a paragraph is compared. @param {string} t @returns {string} */
const flat = (t) => t.replace(/\s+/g, ' ').trim();

test('LICENSE is the unchanged AGPL-3.0 text in every place', () => {
  for (const folder of FOLDERS) assert.equal(crypto.createHash('sha256').update(bytes(`${folder}LICENSE`)).digest('hex'), AGPL_SHA256, `${folder}LICENSE`);
});

test('NOTICE is the same everywhere and states license, attribution, origin, liability and the old versions', () => {
  for (const folder of FOLDERS) assert.equal(read(`${folder}NOTICE`), read('NOTICE'), `${folder}NOTICE`);
  const notice = flat(read('NOTICE'));
  for (const part of ['Copyright (C) 2026 Die Layerholm-Autoren', 'AGPL-3.0-only', 'section 7 b', '"Based on Layerholm, https://github.com/layerholm/layerholm"',
    'section 7 c', 'section 7 a', 'up to and including v2026.12.29 were published under the MIT License', 'layerholm/public/source-link.js',
    'layerholm/gateway/public/guest-head.js', 'verbindlich ist der englische Lizenztext']) assert.ok(notice.includes(part), part);
  const liability = /Für Nutzer in Deutschland gilt:[\s\S]*?bleibt unberührt\./.exec(read('docs/legal/THIRD-PARTY.md'))?.[0];
  assert.ok(liability && notice.includes(flat(liability)), 'the German liability paragraph, word for word');
});

test('every package carries LICENSE and NOTICE, the guest gateway its own copies', () => {
  for (const target of /** @type {const} */ (['main', 'homeassistant', 'windows'])) {
    for (const f of ['LICENSE', 'NOTICE']) assert.ok(packageFiles(target).includes(f), `${target}: ${f}`);
  }
  for (const f of ['public/LICENSE', 'public/NOTICE']) assert.ok(gatewayFiles().includes(f), `gateway: ${f}`);
  const out = tempDir('lh-notice-');
  packageCopy('main', out);
  for (const f of ['NOTICE', 'gateway/public/NOTICE']) assert.equal(fs.readFileSync(path.join(out, f), 'utf8').replace(/\r\n/g, '\n'), read('NOTICE'), f);
});

test('every list of program files that names LICENSE names NOTICE too', () => {
  for (const f of ['layerholm/install.sh', 'layerholm/Dockerfile', 'layerholm/shared/data-entries.tsv', 'tools/package-contents.mjs']) {
    const lines = read(f).split('\n').filter((l) => !/^\s*(#|\/\/)/.test(l) && /(?<![\w-])LICENSE(?![\w.-])/.test(l) && /THIRD-PARTY|program\tfile/.test(l));
    assert.ok(lines.length, `${f}: a list of program files`);
    for (const l of lines.filter((x) => !x.startsWith('program\t'))) assert.match(l, /(?<![\w-])NOTICE(?![\w.-])/, `${f}: ${l.trim().slice(0, 80)}`);
  }
  assert.match(read('layerholm/shared/data-entries.tsv'), /^program\tfile\tNOTICE$/m, 'uninstall removes it');
});

test('both programs name license and notice in their head, the packages in package.json', () => {
  for (const f of ['layerholm/server.js', 'layerholm/gateway/server.js']) {
    const head = read(f).split('\n').slice(0, 3).join('\n');
    assert.match(head, /SPDX-License-Identifier: AGPL-3\.0-only\n\/\/ Copyright \(C\) 2026 Die Layerholm-Autoren\..*NOTICE/, f);
  }
  for (const f of ['layerholm/package.json', 'layerholm/gateway/package.json']) assert.equal(JSON.parse(read(f)).license, 'AGPL-3.0-only', f);
});
