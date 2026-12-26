// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// R32 stage 2: old German names in the data folder are renamed at start (lib/core/data-names.js), only if the new one is missing.
// Control check: without the call of dataFoldersMigrate the old name stays and the check "new name there" is red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dataFoldersMigrate, dataNameNew, OLD_FOLDERS, OLD_FILES } from '../../layerholm/lib/core/data-names.js';
import { emptyMountHint } from '../../layerholm/lib/backup/docker-data.js';
import { COMPLETE_FOLDER, PACKAGE_FILES, GATEWAY_FILES } from '../../layerholm/lib/core/package-info.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** Log that outputs nothing. @returns {void} */
function silent() { /* empty */ }

/** Create a data folder with old names and one file each. @returns {string} */
function oldData() {
  const d = tempDir('lh-names-');
  for (const folder of Object.keys(OLD_FOLDERS)) { fs.mkdirSync(path.join(d, folder)); fs.writeFileSync(path.join(d, folder, 'x.txt'), folder); }
  for (const file of Object.keys(OLD_FILES)) fs.writeFileSync(path.join(d, file), file);
  return d;
}

test('alle alten Namen werden umbenannt, Inhalt bleibt, der alte Name ist weg; ein zweiter Lauf ändert nichts', () => {
  const d = oldData(), lines = [];
  const r = dataFoldersMigrate(d, { log: lines.push.bind(lines), env: {} });
  for (const [from, to] of Object.entries({ ...OLD_FOLDERS, ...OLD_FILES })) {
    assert.equal(r[from], 'moved', from);
    assert.ok(!fs.existsSync(path.join(d, from)), `${from} ist noch da`);
    assert.ok(fs.existsSync(path.join(d, to)), `${to} fehlt`);
  }
  assert.equal(fs.readFileSync(path.join(d, 'purchase-receipts', 'x.txt'), 'utf8'), 'kaufbelege');
  assert.equal(fs.readFileSync(path.join(d, 'device-id'), 'utf8'), 'geraet-kennung');
  assert.equal(lines.length, Object.keys({ ...OLD_FOLDERS, ...OLD_FILES }).length);
  const again = [];
  assert.deepEqual(dataFoldersMigrate(d, { log: again.push.bind(again), env: {} }), {});
  assert.deepEqual(again, [], 'zweiter Lauf: nichts zu tun, nichts im Protokoll');
});

test('Gegenprobe: ohne Umbenennung steht der neue Name nicht da', () => {
  const d = oldData();
  assert.ok(!fs.existsSync(path.join(d, 'library')) && fs.existsSync(path.join(d, 'bibliothek')));
});

test('beide Ordner da: nichts wird gemischt, der alte bleibt, das Protokoll sagt es laut', () => {
  const d = tempDir('lh-names-');
  fs.mkdirSync(path.join(d, 'kaufbelege')); fs.writeFileSync(path.join(d, 'kaufbelege', 'alt.pdf'), 'a');
  fs.mkdirSync(path.join(d, 'purchase-receipts')); fs.writeFileSync(path.join(d, 'purchase-receipts', 'neu.pdf'), 'n');
  const lines = [];
  const r = dataFoldersMigrate(d, { log: lines.push.bind(lines), env: {} });
  assert.equal(r.kaufbelege, 'both');
  assert.deepEqual(fs.readdirSync(path.join(d, 'kaufbelege')), ['alt.pdf']);
  assert.deepEqual(fs.readdirSync(path.join(d, 'purchase-receipts')), ['neu.pdf']);
  assert.match(lines.join('\n'), /WARNUNG.*kaufbelege.*purchase-receipts.*beide/);
});

test('ein leerer, vorab angelegter neuer Ordner weicht dem alten (Installer, Docker-Mount); einer mit Inhalt nie', () => {
  const d = tempDir('lh-names-');
  fs.mkdirSync(path.join(d, 'bibliothek')); fs.writeFileSync(path.join(d, 'bibliothek', 'm.stl'), 'm');
  fs.mkdirSync(path.join(d, 'library'));
  assert.equal(dataFoldersMigrate(d, { log: silent, env: {} }).bibliothek, 'moved');
  assert.deepEqual(fs.readdirSync(path.join(d, 'library')), ['m.stl']);
  fs.mkdirSync(path.join(d, 'fotos')); fs.mkdirSync(path.join(d, 'photos')); fs.writeFileSync(path.join(d, 'photos', 'p.jpg'), 'p');
  assert.equal(dataFoldersMigrate(d, { log: silent, env: {} }).fotos, 'both');
});

test('Standardpfade in PRINTFILES_DIR und LIBRARY_DIR ziehen mit, eigene Pfade bleiben', () => {
  const d = oldData(), env = { PRINTFILES_DIR: path.join(d, 'druckdateien'), LIBRARY_DIR: path.join(os.tmpdir(), 'eigene-modelle') };
  dataFoldersMigrate(d, { log: silent, env });
  assert.equal(env.PRINTFILES_DIR, path.join(d, 'printfiles'));
  assert.equal(env.LIBRARY_DIR, path.join(os.tmpdir(), 'eigene-modelle'));
});

test('dataNameNew bildet alte Namen ab, neue und fremde bleiben; die Paketlisten nennen nur neue Namen', () => {
  assert.equal(dataNameNew('kaufbelege'), 'purchase-receipts');
  assert.equal(dataNameNew('druck-grafik.png'), 'print-graphic.png');
  assert.equal(dataNameNew('purchase-receipts'), 'purchase-receipts');
  assert.equal(dataNameNew('clips'), 'clips');
  assert.equal(dataNameNew('toString'), 'toString');
  const listed = [...COMPLETE_FOLDER, ...PACKAGE_FILES, ...GATEWAY_FILES];
  for (const n of listed) assert.equal(dataNameNew(n), n, `${n} ist ein alter Name in der Paketliste`);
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
