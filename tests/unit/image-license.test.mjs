// The Docker image ships packages under GPL: label, license files, source offer and the places that point to them stay in step.
// source guard (file): the image is not built here; label, license files and the pointers to them are texts that have to stay in step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageFiles } from '../../tools/package-contents.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** A file of the repository. @param {string} f @returns {string} */
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const DOCKERFILE = read('layerholm/Dockerfile');
const NOTICE = '/usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md';
const IMAGE = 'ghcr.io/layerholm/layerholm';

test('image label: an SPDX expression that does not claim everything is AGPL', () => {
  const inDockerfile = /org\.opencontainers\.image\.licenses="([^"]+)"/.exec(DOCKERFILE)?.[1];
  const inWorkflow = /org\.opencontainers\.image\.licenses=(.+)$/m.exec(read('.github/workflows/docker-image.yml'))?.[1];
  assert.equal(inWorkflow, inDockerfile);
  assert.match(String(inDockerfile), /^AGPL-3\.0-only AND LicenseRef-[A-Za-z0-9.-]+$/);
  assert.equal(String(inDockerfile).split('LicenseRef-')[1], path.posix.basename(NOTICE), 'the reference names the file in the image');
});

test('image content: license, third-party list and the generated package list get into the image', () => {
  assert.match(DOCKERFILE, /^COPY server\.js package\.json LICENSE NOTICE THIRD-PARTY\.md /m);
  assert.ok(DOCKERFILE.includes(`> ${NOTICE}`), 'the package list is written where everybody points');
  for (const f of ['LICENSE', 'NOTICE', 'THIRD-PARTY.md', 'docker-licenses.sh', 'public']) assert.ok(packageFiles('main').some((x) => x === f || x.startsWith(`${f}/`)), f);
  assert.doesNotMatch(read('layerholm/.dockerignore'), /LICENSE|NOTICE|THIRD-PARTY|\*\.md/);
  assert.equal(read('layerholm/LICENSE'), read('LICENSE'));
  assert.equal(read('layerholm/THIRD-PARTY.md'), read('docs/legal/THIRD-PARTY.md'));
  assert.match(read('layerholm/docker-licenses.sh'), /Schriftliches Angebot/);
});

test('image content: the full texts of GPL and LGPL are in the package and get into the image', () => {
  assert.match(DOCKERFILE, /^COPY licenses \/usr\/share\/doc\/layerholm\/licenses$/m);
  assert.ok(read('layerholm/docker-licenses.sh').includes('/usr/share/doc/layerholm/licenses/'), 'the package list names the folder');
  const texts = { 'GPL-2.0': [/^\s*GNU GENERAL PUBLIC LICENSE\s+Version 2,/, 330], 'GPL-3.0': [/^\s*GNU GENERAL PUBLIC LICENSE\s+Version 3,/, 670],
    'LGPL-2.1': [/^\s*GNU LESSER GENERAL PUBLIC LICENSE\s+Version 2\.1,/, 500], 'LGPL-3.0': [/^\s*GNU LESSER GENERAL PUBLIC LICENSE\s+Version 3,/, 160] };
  for (const [name, [start, lines]] of Object.entries(texts)) {
    const t = read(`layerholm/licenses/${name}`);
    assert.match(t, start, name);
    assert.ok(t.split('\n').length >= lines, `${name} is complete`);
    assert.ok(packageFiles('main').includes(`licenses/${name}`), `${name} is in the package`);
  }
});

for (const f of ['homeassistant/layerholm/DOCS.md', 'layerholm/unraid-template.xml', 'layerholm/docker-compose.yml', 'docs/legal/THIRD-PARTY.md']) {
  test(`pointer to the licenses and the source offer: ${f}`, () => {
    assert.ok(read(f).includes(NOTICE), NOTICE);
  });
}

test('add-on, Unraid and Compose use the same image', () => {
  assert.match(read('homeassistant/layerholm/config.yaml'), new RegExp(`^image: ${IMAGE}$`, 'm'));
  assert.ok(read('layerholm/unraid-template.xml').includes(`<Repository>${IMAGE}:latest</Repository>`));
  assert.match(read('layerholm/docker-compose.yml'), new RegExp(`^ {4}image: ${IMAGE}:latest$`, 'm'));
});

test('license inventory: the decision is written down, without claiming legal advice', () => {
  const t = read('docs/legal/LICENSES.md');
  assert.match(t, /Entscheidung des Inhabers vom 23\.12\.2026/);
  assert.match(t, /Eine Rechtsberatung hat nicht stattgefunden/);
});

// source guard: the written offer of the image (k13b-10, GPL 2.0 section 3b: any third party, at least three years)
test('source offer: open to any third party, three years counted from the last distribution of the image', () => {
  const offer = read('layerholm/docker-licenses.sh');
  assert.match(offer, /für jeden Dritten[^.]*mindestens drei Jahre ab der letzten Weitergabe dieses Abbilds/);
  assert.doesNotMatch(offer, /an dem du das Abbild bezogen hast/);
});
