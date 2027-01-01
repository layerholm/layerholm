// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Old German names in the data folder (lib/core/data-names.js): v2026.12.26 to v2026.12.29 rename them at start, this version only recognises them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { envFoldersFollow, isOldDataName, OLD_FOLDERS, OLD_FILES } from '../../layerholm/lib/core/data-names.js';
import { emptyMountHint } from '../../layerholm/lib/backup/docker-data.js';
import { COMPLETE_FOLDER, PACKAGE_FILES, GATEWAY_FILES } from '../../layerholm/lib/core/package-info.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** Log that outputs nothing. @returns {void} */
function silent() { /* empty */ }

/** Release v2026.12.29: its way back asks which names the program it goes back to does not know */
const V29 = 'b8b5549f5';
const APP = path.resolve(import.meta.dirname, '../../layerholm');

test('PRINTFILES_DIR and LIBRARY_DIR with an old name follow once the folder carries the new one; a filled old folder keeps them', () => {
  const d = tempDir('lh-names-'), own = path.join(os.tmpdir(), 'eigene-modelle');
  const env = { PRINTFILES_DIR: path.join(d, 'druckdateien'), LIBRARY_DIR: own };
  envFoldersFollow(d, { log: silent, env });
  assert.equal(env.PRINTFILES_DIR, path.join(d, 'printfiles'));
  assert.equal(env.LIBRARY_DIR, own);
  fs.mkdirSync(path.join(d, 'bibliothek'));
  const kept = { LIBRARY_DIR: path.join(d, 'bibliothek') };
  envFoldersFollow(d, { log: silent, env: kept });
  assert.equal(kept.LIBRARY_DIR, path.join(d, 'bibliothek'), 'never point away from a folder that is still there');
});

test('old folder and file names are recognised, new ones and database copies are not; the package lists name only new ones', () => {
  for (const name of [...Object.keys(OLD_FOLDERS), ...Object.keys(OLD_FILES).filter((n) => !n.endsWith('.db'))]) assert.ok(isOldDataName(name), name);
  for (const name of ['purchase-receipts', 'clips', 'toString', 'ha-sicherung.db', ...COMPLETE_FOLDER, ...PACKAGE_FILES, ...GATEWAY_FILES]) {
    assert.ok(!isOldDataName(name), name);
  }
});

test('the way back of v2026.12.29 to this version knows every new name and renames nothing back', async () => {
  const d = tempDir('lh-v29-');
  for (const file of ['lib/core/data-names.js', 'lib/core/legacy/data-files.json']) {
    fs.mkdirSync(path.dirname(path.join(d, file)), { recursive: true });
    fs.writeFileSync(path.join(d, file), spawnSync('git', ['show', `${V29}:layerholm/${file}`], { cwd: APP, encoding: 'utf8', timeout: 30000 }).stdout);
  }
  fs.writeFileSync(path.join(d, 'package.json'), '{"type":"module"}');
  const { filesUnknownTo } = await import(pathToFileURL(path.join(d, 'lib/core/data-names.js')).href);
  assert.deepEqual(filesUnknownTo(APP), []);
});

test('Docker: leerer Mount mit Host-Ordner „data“ → Hinweis auf „daten“; mit Inhalt, anderem Namen oder abgeschaltet → still', () => {
  /**
   * Hint for a rebuilt Docker mount.
   * @param {string} root host folder behind /data
   * @param {string[]} files contents of /data
   * @param {Record<string,string>} [env] environment
   * @returns {string} hint text or empty
   */
  function run(root, files, env = {}) {
    const mountinfo = `36 25 0:30 ${root} /data rw - ext4 /dev/sda rw`;
    /** Only /.dockerenv exists. @param {string} p Path @returns {boolean} */
    function exists(p) { return p === '/.dockerenv'; }
    /** Contents of the mountinfo. @returns {string} */
    function read() { return mountinfo; }
    /** Contents of /data. @returns {string[]} */
    function contents() { return files; }
    return emptyMountHint({ dataDir: '/data', env, exists, read, contents });
  }
  assert.match(run('/volume1/docker/layerholm/data', ['LIESMICH.txt']), /Ordner „daten“/);
  assert.equal(run('/volume1/docker/layerholm/data', ['layerholm.db']), '');
  assert.equal(run('/volume1/docker/layerholm/daten', []), '');
  assert.equal(run('/volume1/docker/layerholm/data', [], { DATA_FOLDER_WARNING: '0' }), '');
});
