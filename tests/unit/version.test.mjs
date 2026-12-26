// Which version runs (lib/core/version.js): every way of installing gets a version, a changed program another one, the same program the same
// one; a version from source never brings a false „new version“, and an update never happens without a backup of the database first.
// Git only on a practice repository in a temp folder. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { tempDir } from '../../tools/temp-run.mjs';
import { versionRead, UNKNOWN_VERSION } from '../../layerholm/lib/core/version.js';
import { isNew, versionParts } from '../../layerholm/lib/core/update-release.js';
import { beforeUpdateSave, LAST_VERSION } from '../../layerholm/lib/core/package-info.js';

const APP = fileURLToPath(new URL('../../layerholm', import.meta.url));
const GIT = spawnSync('git', ['--version'], { encoding: 'utf8', timeout: 60000 }).status === 0;

/** Write a file below a folder. @param {string} root @param {string} rel @param {string} text @returns {void} */
function put(root, rel, text) {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
}

/** A small program folder. @returns {string} */
function program() {
  const dir = path.join(tempDir('lh-ver-'), 'layerholm');
  put(dir, 'server.js', '// server');
  put(dir, 'lib/a.js', 'a');
  put(dir, 'CHANGELOG.md', '# Was ist neu\n\n## 24.12.2026: Neu\n\n## 3.12.2026: Alt\n');
  return dir;
}

/** Run Git in a practice repository. @param {string} top @param {string[]} args @returns {void} */
function git(top, args) {
  const env = { ...process.env, GIT_AUTHOR_DATE: '2026-12-24T12:00:00', GIT_COMMITTER_DATE: '2026-12-24T12:00:00', GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
  const r = spawnSync('git', ['-C', top, '-c', 'core.autocrlf=false', ...args], { env, encoding: 'utf8', timeout: 300000 });
  assert.equal(r.status, 0, r.stderr);
}

test('source folder without Git: version from the content, same state same version, changed state another', () => {
  const dir = program(), copy = program();
  const first = versionRead(dir);
  assert.match(first, /^2026-12-24 \(Quelltext [0-9a-f]{8}\)$/);
  assert.equal(versionRead(copy), first, 'same files, same version');
  put(dir, 'data/layerholm.db', 'x'); put(dir, 'installation.json', '{}'); put(dir, 'lib/__pycache__/a.pyc', 'x'); put(dir, 'gateway/data/g.db', 'x');
  assert.equal(versionRead(dir), first, 'runtime files do not count');
  put(dir, 'lib/a.js', 'b');
  assert.notEqual(versionRead(dir), first);
  fs.rmSync(path.join(dir, 'CHANGELOG.md'));
  assert.match(versionRead(dir), /^Quelltext [0-9a-f]{8}$/);
});

test('a VERSION file comes first without Git; a folder without a program is unknown', () => {
  const dir = program();
  put(dir, 'VERSION', '2026-12-25-2 (abc1234)\n');
  assert.equal(versionRead(dir), '2026-12-25-2 (abc1234)');
  assert.equal(versionRead(tempDir('lh-ver-')), UNKNOWN_VERSION);
});

test('Git checkout: commit date and id, changed files give another version, a release tag gives the release form', { skip: !GIT && 'no git' }, () => {
  const dir = program(), top = path.dirname(dir);
  git(top, ['init', '-q']); git(top, ['add', '.']); git(top, ['commit', '-q', '-m', 'one']);
  const clean = versionRead(dir);
  assert.match(clean, /^2026-12-24 \(Git [0-9a-f]{7}\)$/);
  // a VERSION left over by the package build must not hide later changes (else no backup before the update)
  put(top, '.git/info/exclude', 'layerholm/VERSION\n'); put(dir, 'VERSION', '2026-12-01 (0000000)\n');
  assert.equal(versionRead(dir), clean, 'Git counts, not the leftover file');
  put(dir, 'lib/a.js', 'edited');
  const edited = versionRead(dir);
  assert.match(edited, /^2026-12-24 \(Git [0-9a-f]{7}-[0-9a-f]{8}\)$/);
  put(dir, 'lib/a.js', 'edited again');
  assert.notEqual(versionRead(dir), edited);
  git(top, ['checkout', '-q', '.']); git(top, ['tag', 'v2026.12.25-2']);
  assert.match(versionRead(dir), /^2026-12-25-2 \([0-9a-f]{7}\)$/);
  // a copy of the program inside some other repository is not a checkout of it
  put(top, 'other/layerholm/server.js', '// server');
  assert.match(versionRead(path.join(top, 'other', 'layerholm')), /Quelltext/);
});

test('command line (install.sh): prints one line for a program folder', () => {
  const dir = program();
  const r = spawnSync(process.execPath, [path.join(APP, 'lib', 'core', 'version.js'), dir], { encoding: 'utf8', timeout: 300000 });
  assert.equal(r.stdout.trim(), versionRead(dir), r.stderr);
});

test('update check: a version from source is only older than a release of a later day', () => {
  for (const running of ['2026-12-24 (Git abc1234)', '2026-12-24 (Git abc1234-0a1b2c3d)', '2026-12-24 (Quelltext 1a2b3c4d)']) {
    assert.ok(!isNew('v2026.12.24-2', running), `${running}: a release of the same day may be older than this state`);
    assert.ok(!isNew('v2026.12.23', running));
    assert.ok(isNew('v2026.12.25', running));
  }
  assert.ok(isNew('v2026.12.24-2', '2026-12-24 (abc1234)'), 'releases still compare the number of the day');
  for (const running of ['Quelltext 1a2b3c4d', UNKNOWN_VERSION]) { assert.equal(versionParts(running), null); assert.ok(!isNew('v2026.12.25', running)); }
});

/** A database that last ran with a version. @param {string} version @returns {DatabaseSync} */
function database(version) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  db.prepare('INSERT INTO settings VALUES (?, ?)').run(LAST_VERSION, JSON.stringify(version));
  return db;
}

test('backup before the update: a changed source state saves the old one', () => {
  const dir = program(), backups = tempDir('lh-ver-bak-');
  const db = database(versionRead(dir));
  assert.equal(beforeUpdateSave(db, backups, () => '2026-12-25', versionRead(dir)), null, 'same state: nothing');
  put(dir, 'lib/a.js', 'new state');
  assert.ok(beforeUpdateSave(db, backups, () => '2026-12-25', versionRead(dir)));
});

test('unknown version: the database is saved although nothing can be compared, once a day, never over an earlier state', () => {
  const backups = tempDir('lh-ver-bak-');
  const db = database(UNKNOWN_VERSION);
  const first = beforeUpdateSave(db, backups, () => '2026-12-25', UNKNOWN_VERSION);
  assert.match(String(first), /before-update-unbekannt-2026-12-25\.db$/);
  assert.equal(beforeUpdateSave(db, backups, () => '2026-12-25', UNKNOWN_VERSION), null);
  assert.ok(beforeUpdateSave(db, backups, () => '2026-12-26', UNKNOWN_VERSION));
  assert.ok(fs.existsSync(String(first)));
});

test('server and status page ask the same place for the version', () => {
  // source guard: both run only in a whole server start
  for (const f of ['server.js', 'lib/core/extra-modules.js']) assert.match(fs.readFileSync(path.join(APP, f), 'utf8'), /versionOf\(/, f);
});
