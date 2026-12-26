// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Audit run 12, k12-1 (folder part): if the old and the new folder name sit side by side (way back without restore, Docker with both folders),
// only the log warned. Now 'Mehr › Status' (More › Status) shows a line with instructions (statusOperatingHints).
// Control check: without statusNamesBoth the status list stays empty → test "Statuszeile" (status line) red; an empty old folder and a link report nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { namesBoth, ENTRYPOINT_FOLDERS } from '../../layerholm/lib/core/data-names.js';
import { statusOperatingHints } from '../../layerholm/lib/core/operating-hints.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** Empty data folder. @returns {string} */
function dataDir() { return tempDir('lh-both-'); }

/**
 * Create a folder with a file in it.
 * @param {string} d data folder
 * @param {string} name folder name
 * @returns {void}
 */
function folderWithFile(d, name) {
  fs.mkdirSync(path.join(d, name), { recursive: true });
  fs.writeFileSync(path.join(d, name, 'x.txt'), name);
}

test('alt und neu mit Inhalt nebeneinander: beide Paare werden genannt', () => {
  const d = dataDir();
  folderWithFile(d, 'wunsch-fotos'); folderWithFile(d, 'wish-photos');
  fs.writeFileSync(path.join(d, 'geraet-kennung'), 'a'); fs.writeFileSync(path.join(d, 'device-id'), 'b');
  assert.deepEqual(namesBoth(d), [{ from: 'wunsch-fotos', to: 'wish-photos' }, { from: 'geraet-kennung', to: 'device-id' }]);
});

test('Gegenprobe: nur alt, nur neu, leerer alter Ordner (auch mit leeren Unterordnern) und Link vom neuen auf den alten melden nichts', () => {
  const d = dataDir();
  folderWithFile(d, 'fotos'); // only old (the migration renames it)
  folderWithFile(d, 'library'); // new only
  fs.mkdirSync(path.join(d, 'archiv', 'leer'), { recursive: true }); folderWithFile(d, 'archive');
  assert.deepEqual(namesBoth(d), [], 'nur archiv/leer ist harmlos');
  fs.mkdirSync(path.join(d, 'zeitraffer')); fs.writeFileSync(path.join(d, 'zeitraffer', 'z.mp4'), 'z');
  try { fs.symlinkSync(path.join(d, 'zeitraffer'), path.join(d, 'timelapse'), 'junction'); } catch { /* Windows without permission: case does not apply */ }
  assert.ok(!namesBoth(d).some((b) => b.from === 'zeitraffer'), 'Link vom neuen auf den alten ist der gewollte Rückfall');
});

test('Docker: pforte neben gateway zählt auch (den Ordner benennt der Entrypoint um)', () => {
  const d = dataDir();
  folderWithFile(d, 'pforte'); folderWithFile(d, 'gateway');
  assert.deepEqual(Object.entries(ENTRYPOINT_FOLDERS), [['pforte', 'gateway']]);
  assert.deepEqual(namesBoth(d), [{ from: 'pforte', to: 'gateway' }]);
});

test('Statuszeile: eine Warnung mit Anleitung, ohne Paar keine Zeile', () => {
  const d = dataDir();
  /** @type {any[][]} */
  const rows = [];
  statusOperatingHints((/** @type {any[]} */ ...a) => rows.push(a), d);
  assert.equal(rows.filter((r) => /Ordnername/.test(r[1])).length, 0);
  folderWithFile(d, 'druckdateien'); folderWithFile(d, 'printfiles');
  statusOperatingHints((/** @type {any[]} */ ...a) => rows.push(a), d);
  const row = rows.find((r) => /Ordnername/.test(r[1]));
  assert.ok(row, 'keine Statuszeile');
  assert.equal(row[2], 'warn');
  assert.match(row[3], /„druckdateien“ neben „printfiles“/);
  assert.match(row[3], /Halte Layerholm an/);
  assert.match(row[3], /Gasts nicht/);
});
