// Window about a new version and starting by hand

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createUpdatePrompt, installInfo, linuxCommand, promptDue, linuxByHand } from '../../layerholm/lib/core/update-prompt.js';
import { versionNumber, versionLine } from '../../tools/version-text.mjs';
import { isNew } from '../../layerholm/lib/core/update-release.js';

// ---------- update prompt ----------
// Unit tests: window „Update verfügbar“ (lib/core/update-prompt.js): answers per account („Später“ = next day, „Überspringen“ =
// this release), the install command per kind of installation, and the version line of the package (tools/version-text.mjs).

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPO = 'https://github.com/test/app';
const SHA = 'ab'.repeat(32);
const RELEASE = { tag: 'v2026.12.24', url: `${REPO}/releases/tag/v2026.12.24`, setup: `${REPO}/releases/download/v2026.12.24/Layerholm-Setup.exe`,
  package: true, sha256: SHA, published: '2026-12-24', notes: ['Eins'] };

/** Prompt over an in-memory database with a release that can be exchanged and an adjustable day. @param {object} [more] */
function build(more = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const z = { release: /** @type {any} */ (RELEASE), day: '2026-12-24', printing: false, forced: 0 };
  /** Stand-in for the query: counts the forced ones. @param {boolean} force */
  async function query(force) { if (force) z.forced++; return true; }
  const check = /** @type {any} */ ({ release: () => z.release, check: query });
  const p = createUpdatePrompt({ db, check, version: '2026-12-10 (abc)', repo: REPO, appDir: '/opt/layerholm',
    platform: () => ({ kind: 'linux', host: 'lxc' }), printing: () => z.printing, day: () => z.day, ...more });
  return { z, p, db };
}

test('ohne neueres Release: nichts anzuzeigen', () => {
  const { z, p } = build();
  z.release = null;
  assert.deepEqual(p.view(1), { available: false, show: false });
});

test('Fenster: Versionen, Datum, Neuerungen, laufender Druck, Weg zum Einspielen', () => {
  const { z, p } = build();
  const v = p.view(1);
  assert.deepEqual([v.show, v.tag, v.current, v.date, v.notes, v.printing], [true, 'v2026.12.24', '2026-12-10 (abc)', '2026-12-24', ['Eins'], false]);
  assert.equal(v.install.kind, 'linux');
  z.printing = true;
  assert.equal(p.view(1).printing, true);
});

test('„Später“: je Konto, frühestens am nächsten Tag wieder', () => {
  const { z, p } = build();
  assert.equal(p.later(1).show, false);
  assert.equal(p.view(1).show, false);
  assert.equal(p.view(2).show, true, 'anderes Konto');
  z.day = '2026-12-25';
  assert.equal(p.view(1).show, true);
});

test('„Diese Version überspringen“: nur diese, die nächste meldet sich; fremde Angaben ändern nichts', () => {
  const { z, p, db } = build();
  p.skip(1, 'v1999.01.01');
  p.skip(1, { evil: true });
  assert.equal(p.view(1).show, true);
  p.skip(1, 'v2026.12.24');
  z.day = '2027-03-01';
  assert.equal(p.view(1).show, false);
  assert.equal(p.view(1).available, true, 'unter Status weiter sichtbar');
  z.release = { ...RELEASE, tag: 'v2026.12.24-2' };
  assert.equal(p.view(1).show, true);
  db.prepare("UPDATE settings SET value = '{broken' WHERE key = 'update_marks'").run();
  assert.equal(p.view(1).show, true, 'kaputter Eintrag: wieder fragen');
});

test('„Später“ nach „Überspringen“ verliert das Überspringen nicht', () => {
  const { z, p } = build();
  p.skip(1, 'v2026.12.24');
  p.later(1);
  z.day = '2027-01-01';
  assert.equal(p.view(1).show, false);
  assert.equal(promptDue(undefined, 'x', 'y'), true);
});

test('„Jetzt prüfen“ fragt sofort', async () => {
  const { z, p } = build();
  assert.equal((await p.checkNow(1)).checked, true);
  assert.equal(z.forced, 1);
});

test('Anschluss für einen Helfer: er nennt seinen Weg, ohne ihn bleibt es beim Befehl', () => {
  assert.equal(build().p.view(1).install.mode, 'manual');
  assert.equal(build({ helper: () => null }).p.view(1).install.mode, 'manual');
  const { p } = build({ helper: (info, release) => ({ ...info, mode: 'helper', command: release.tag }) });
  assert.deepEqual([p.view(1).install.mode, p.view(1).install.command, p.view(1).install.kind], ['helper', 'v2026.12.24', 'linux']);
});

test('Befehl für Linux: Projektseite, geprüfter Tag und Prüfsumme; sudo nur außerhalb des LXC', () => {
  const lxc = linuxCommand({ repo: REPO, release: RELEASE, host: 'lxc' });
  assert.equal(lxc, `mkdir -p ~/layerholm-v2026.12.24 && cd ~/layerholm-v2026.12.24 && wget -O layerholm.tar.gz ${REPO}/releases/download/v2026.12.24/layerholm.tar.gz`
    + ` && echo "${SHA}  layerholm.tar.gz" | sha256sum -c - && tar -xzf layerholm.tar.gz && bash layerholm/install.sh`);
  assert.match(linuxCommand({ repo: REPO, release: RELEASE, host: 'pi' }), /&& sudo bash layerholm\/install\.sh$/);
  assert.ok(!linuxCommand({ repo: REPO, release: { ...RELEASE, sha256: '' } }).includes('sha256sum'));
  assert.equal(linuxCommand({ repo: REPO, release: { ...RELEASE, package: false } }), '');
});

test('Installationsart: Linux mit install.sh, Docker, Home Assistant, Windows mit und ohne Setup, Start von Hand', () => {
  /** @param {string} kind @param {string} appDir @param {boolean} [found] */
  const of = (kind, appDir, found = false) => installInfo({ platform: { kind }, appDir, repo: REPO, release: RELEASE, exists: () => found });
  assert.equal(of('linux', '/opt/layerholm/').kind, 'linux');
  assert.equal(of('linux', '/home/x/layerholm').kind, 'linux-manual');
  assert.equal(of('linux', '/home/x/layerholm').command, '');
  assert.equal(of('docker', '/app').kind, 'docker');
  assert.equal(of('ha', '/app').kind, 'ha');
  assert.equal(of('windows', 'C:/Program Files/Layerholm/app', true).kind, 'windows');
  assert.equal(of('windows', 'C:/Program Files/Layerholm/app', true).setup_url, RELEASE.setup);
  assert.equal(of('windows', 'D:/layerholm').kind, 'windows-folder');
  assert.equal(of('windows', 'D:/layerholm').setup_url, '');
  assert.ok(['docker', 'ha', 'linux'].every((k) => of(k, '/x').mode === 'manual'));
});

// source guard: contract. The folders install.sh and the setup write to are the ones the app recognises (above); neither installer runs here
test('der Pfad, den install.sh benutzt, ist der, den die App erkennt', () => {
  assert.match(fs.readFileSync(path.join(ROOT, 'layerholm', 'install.sh'), 'utf8'), /^APP_DIR="\$ROOT_DIR\/opt\/layerholm"$/m);
  assert.match(fs.readFileSync(path.join(ROOT, 'tools', 'windows', 'layerholm.iss'), 'utf8'), /DestDir: "\{app\}"; Flags: ignoreversion; AfterInstall: WriteServiceXml/);
});

test('Versionszeile des Pakets: Release-Name, Tag auf dem Stand, sonst heute mit nächster Nummer', () => {
  const today = '2026-12-24';
  /** Version number for these tags. @param {string|undefined} release @param {string[]} [headTags] @param {string[]} [allTags] */
  const v = (release, headTags = [], allTags = []) => versionNumber({ release, headTags, allTags, today });
  assert.equal(v('v2026.12.7'), '2026-12-07');
  assert.equal(v('v2026.12.24-2'), '2026-12-24-2');
  assert.equal(v(undefined, ['v2026.12.25-2', 'v2026.12.25', 'probe']), '2026-12-25-2');
  assert.equal(v(undefined, [], ['v2026.12.23']), today);
  assert.equal(v(undefined, [], ['v2026.12.24', 'v2026.12.24-2']), '2026-12-24-3');
  assert.throws(() => v('v2026.12.24-rc1'));
  assert.match(versionLine('v2026.12.24-2'), /^2026-12-24-2 \(\w+\)$/);
});

test('Paket und App verstehen sich: ein Paket hält sein eigenes Release nie für neuer, das nächste desselben Tages schon', () => {
  for (const tag of ['v2026.12.7', 'v2026.12.24', 'v2026.12.24-2', 'v2027.1.1-11']) {
    const line = versionLine(tag);
    assert.ok(!isNew(tag, line), `${tag} gegen ${line}`);
    assert.ok(isNew(tag.includes('-') ? `${tag.split('-')[0]}-${Number(tag.split('-')[1]) + 1}` : `${tag}-2`, line));
  }
});

// source guard: release workflow and package build run only on GitHub or for a release; the version tool they call is run in the tests above
test('Paketbau und Docker-Workflow schreiben die Version mit tools/version-text.mjs; ein zweites Release des Tages bekommt „latest“', () => {
  /** Text of a file of the project. @param {string} p */
  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  assert.match(read('tools/build-packages.mjs'), /const version = versionLine\(\);/);
  const workflow = read('.github/workflows/docker-image.yml');
  assert.match(workflow, /node tools\/version-text\.mjs "\$RELEASE_TAG" > layerholm\/VERSION/);
  assert.match(workflow, /type=raw,value=latest,enable=\$\{\{ env\.PUSH_IMAGE == 'true' && env\.NEWEST_RELEASE == 'true' \}\}/);
  const same = new RegExp(workflow.match(/grep -E '(\^v\[0-9\]\+[^']+-\[0-9\]\+\)\?\$)'/)[1]);
  assert.ok(same.test('v2026.12.24-2'));
  assert.ok(same.test('v2026.12.24') && !same.test('v2026.12.24-rc1'));
});

// ---------- update by hand ----------
// Layerholm started by hand on Linux has no install.sh behind it: neither the command nor the update helper is offered.

const LINUX = { kind: 'linux', host: 'linux' };

test('Von Hand gestartet: kein Befehl, kein Helfer', () => {
  assert.equal(linuxByHand(LINUX, '/home/u/layerholm/'), true);
  assert.equal(linuxByHand(LINUX, '/opt/layerholm/'), false);
  assert.equal(linuxByHand({ kind: 'docker' }, '/app'), false);
  const release = { tag: 'v2026.12.31', package: true };
  assert.equal(installInfo({ platform: LINUX, appDir: '/home/u/layerholm/', repo: 'https://example.org/r', release }).command, '');
  assert.match(installInfo({ platform: LINUX, appDir: '/opt/layerholm/', repo: 'https://example.org/r', release }).command, /install\.sh/);
});
