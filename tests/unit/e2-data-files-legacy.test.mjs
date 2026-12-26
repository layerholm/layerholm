// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// E2-Rest 1: the data files delete-list.json and printer-certificates.json (before: loeschliste.json, drucker-zertifikate.json) have English names.
// The start renames the old files, the code reads the old name when only it exists, the way back gives the previous version its old names.
// Counter-check: without E2_FILES in lib/core/data-names.js (or without the fallback in delete-list.js / printer-certificate.js) the tests are red.
// Run: node --test tests/unit/e2-data-files-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { dataFoldersMigrate, dataFoldersBack, filesUnknownTo, E2_FILES, OLD_FOLDERS, OLD_FILES } from '../../layerholm/lib/core/data-names.js';
import { createDeleteList, deleteListRead, DELETE_LIST_FILE } from '../../layerholm/lib/db/delete-list.js';
import { certificateFolderSet, certificateForgotten } from '../../layerholm/lib/printers/printer-certificate.js';
import { main, rollbackPlan } from '../../layerholm/lib/db/names-rollback.js';
import { DatabaseSync } from 'node:sqlite';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';

/** Swallows log output in tests. */
const quiet = () => {};
/** @param {string} p @returns {string} new temporary folder */
const tmp = (p) => tempDir(`lh-e2-${p}-`);
const ENTRY = { art: 'gast', id: 7, name_pruefwert: 'abc' };

test('Start: die fünf alten Dateien heißen danach neu, nichts geht verloren; liegen beide da, gilt die neue', () => {
  const d = tmp('mig');
  for (const old of Object.keys(E2_FILES)) fs.writeFileSync(path.join(d, old), old);
  const r = dataFoldersMigrate(d, { log: quiet, env: {} });
  for (const [old, now] of Object.entries(E2_FILES)) {
    assert.equal(r[old], 'moved', old);
    assert.equal(fs.readFileSync(path.join(d, now), 'utf8'), old, `${now} trägt den alten Inhalt`);
    assert.equal(fs.existsSync(path.join(d, old)), false);
  }
  fs.writeFileSync(path.join(d, 'loeschliste.json'), 'alt'); fs.writeFileSync(path.join(d, 'delete-list.json'), 'neu');
  assert.equal(dataFoldersMigrate(d, { log: quiet, env: {} })['loeschliste.json'], 'both');
  assert.equal(fs.readFileSync(path.join(d, 'delete-list.json'), 'utf8'), 'neu', 'die neue gilt, die alte bleibt unberührt');
  assert.equal(fs.readFileSync(path.join(d, 'loeschliste.json'), 'utf8'), 'alt');
});

test('Löschliste: gibt es nur die alte Datei, wird sie gelesen und beim Schreiben unter den neuen Namen verschoben', () => {
  const d = tmp('list');
  fs.writeFileSync(path.join(d, 'loeschliste.json'), JSON.stringify([ENTRY]));
  assert.deepEqual(deleteListRead(d).map((e) => e.id), [7], 'alte Datei gelesen');
  const db = /** @type {any} */ (new DatabaseSync(':memory:'));
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const list = createDeleteList({ db, DATA_DIR: d, transaction: (/** @type {() => void} */ fn) => fn(), deleteGuestData: quiet });
  list.rememberGuest(8, 'Paul');
  assert.deepEqual(deleteListRead(d).map((e) => e.id).sort(), [7, 8], 'nichts verloren');
  assert.ok(fs.existsSync(path.join(d, DELETE_LIST_FILE)), 'neue Datei geschrieben');
  assert.equal(fs.existsSync(path.join(d, 'loeschliste.json')), false, 'keine zweite Liste bleibt liegen');
  db.close();
});

test('Drucker-Zertifikate: gibt es nur die alte Datei, bleiben ihre Einträge erhalten und wandern in die neue', () => {
  const d = tmp('cert');
  fs.writeFileSync(path.join(d, 'drucker-zertifikate.json'), JSON.stringify({ '10.0.0.1:8883': { fp: 'AA', at: 'x' }, '10.0.0.2:8883': { fp: 'BB', at: 'x' } }));
  certificateFolderSet(d);
  certificateForgotten('10.0.0.1');
  const now = JSON.parse(fs.readFileSync(path.join(d, 'printer-certificates.json'), 'utf8'));
  assert.deepEqual(Object.keys(now), ['10.0.0.2'], 'der andere Abdruck (TOFU) blieb gemerkt');
  assert.equal(fs.existsSync(path.join(d, 'drucker-zertifikate.json')), false);
  certificateFolderSet('');
});

test('Rückweg: dataFoldersBack gibt der vorigen Fassung die alten Dateinamen, auch mit only', () => {
  const d = tmp('back');
  for (const now of Object.values(E2_FILES)) fs.writeFileSync(path.join(d, now), now);
  dataFoldersBack(d, { log: quiet, only: ['loeschliste.json'] });
  assert.ok(fs.existsSync(path.join(d, 'loeschliste.json')) && !fs.existsSync(path.join(d, 'delete-list.json')));
  assert.ok(fs.existsSync(path.join(d, 'printer-certificates.json')), 'only lässt die anderen stehen');
  dataFoldersBack(d, { log: quiet });
  for (const old of Object.keys(E2_FILES)) assert.ok(fs.existsSync(path.join(d, old)), old);
});

/**
 * A previous version folder that knows the new database names (NAMES_VERSION 3), every folder and file name older than E2, and what the given text names.
 * @param {string} dataNamesSource content of lib/core/data-names.js ('' = no such file)
 * @returns {string}
 */
function previousWith(dataNamesSource) {
  const p = tmp('prev');
  fs.mkdirSync(path.join(p, 'lib', 'db'), { recursive: true }); fs.mkdirSync(path.join(p, 'lib', 'core'), { recursive: true });
  fs.writeFileSync(path.join(p, 'lib', 'db', 'names-migration.js'), 'export const NAMES_VERSION = 3;\n');
  const older = Object.entries({ ...OLD_FOLDERS, ...OLD_FILES }).filter(([old]) => !Object.hasOwn(E2_FILES, old)).map(([, now]) => `'${now}'`).join(', ');
  if (dataNamesSource) fs.writeFileSync(path.join(p, 'lib', 'core', 'data-names.js'), `${dataNamesSource}// ${older}\n`);
  return p;
}

test('Rückweg zu einer Fassung mit neuen Datenbanknamen, aber ohne die neuen Dateinamen: Dateien werden zurückbenannt; kennt sie sie, bleiben sie', async () => {
  const oldDataNames = "export const OLD_FILES = { 'geraet-kennung': 'device-id' };\n";
  const newDataNames = `export const OLD_FILES = { 'loeschliste.json': 'delete-list.json', 'drucker-zertifikate.json': 'printer-certificates.json' };\n`;
  assert.equal(filesUnknownTo(previousWith(oldDataNames)).length, Object.keys(E2_FILES).length);
  assert.equal(filesUnknownTo(previousWith('')).length, Object.keys({ ...OLD_FOLDERS, ...OLD_FILES }).length, 'ohne data-names.js kennt sie keine');
  assert.deepEqual(filesUnknownTo(previousWith(newDataNames)).sort(), ['drucker-zertifikate.json.vorher', 'ha-sicherung-wiederherstellen.db', 'ha-sicherung.db',
    'loeschliste.log', 'loeschliste.vorher.json']);

  const d = tmp('auto'), previous = previousWith(oldDataNames);
  fs.writeFileSync(path.join(d, 'delete-list.json'), '[]'); fs.writeFileSync(path.join(d, 'printer-certificates.json'), '{}');
  assert.equal(rollbackPlan({ dataDir: d, previousDir: previous }).needed, false, 'Datenbank braucht nichts');
  const log = console.log; console.log = quiet;
  try { assert.equal(await main(['--data', d, '--previous', previous, '--auto']), 0); } finally { console.log = log; }
  assert.ok(fs.existsSync(path.join(d, 'loeschliste.json')) && fs.existsSync(path.join(d, 'drucker-zertifikate.json')), 'die vorige Fassung findet ihre Dateien');
  assert.ok(!fs.existsSync(path.join(d, 'delete-list.json')));

  const d2 = tmp('auto2'), knows = previousWith(newDataNames.replace('}', ", 'loeschliste.vorher.json': 'delete-list.before.json' }"));
  fs.writeFileSync(path.join(d2, 'delete-list.json'), '[]');
  console.log = quiet;
  try { assert.equal(await main(['--data', d2, '--previous', knows, '--auto']), 0); } finally { console.log = log; }
  assert.ok(fs.existsSync(path.join(d2, 'delete-list.json')), 'Gegenprobe: kennt sie die neuen Namen, bleibt alles stehen');
});

// test container, 16.12.2026: install.sh --rollback asks --check first; "nothing needed" (3) skips the --auto call, so the delete list kept its new name and
// the previous version (dbe8fa9b) ran without it. The step that runs on every way back without a restore is --values-back (install.sh and
// rollback-windows.ps1), so that step gives the files their old names.
test('Rückweg wie install.sh/rollback-windows.ps1 (--check, dann --values-back): Dateien heißen wieder alt; --check allein ändert nichts', async () => {
  const d = tmp('vb'), previous = previousWith("export const OLD_FILES = { 'geraet-kennung': 'device-id' };\n");
  fs.writeFileSync(path.join(d, 'delete-list.json'), '[1]'); fs.writeFileSync(path.join(d, 'delete-list.log'), 'x');
  const log = console.log; console.log = quiet;
  try {
    assert.equal(await main(['--data', d, '--previous', previous, '--check']), 3, 'Datenbank: nichts nötig');
    assert.ok(fs.existsSync(path.join(d, 'delete-list.json')), '--check ändert nichts');
    assert.equal(await main(['--data', d, '--previous', previous, '--values-back', '--check']), 3);
    assert.ok(fs.existsSync(path.join(d, 'delete-list.json')), '--values-back --check ändert nichts');
    assert.equal(await main(['--data', d, '--previous', previous, '--values-back']), 0);
  } finally { console.log = log; }
  assert.equal(fs.readFileSync(path.join(d, 'loeschliste.json'), 'utf8'), '[1]', 'die vorige Fassung findet ihre Löschliste');
  assert.ok(fs.existsSync(path.join(d, 'loeschliste.log')) && !fs.existsSync(path.join(d, 'delete-list.json')));

  const d2 = tmp('vb2'), knows = previousWith(`export const X = [${Object.values(E2_FILES).map((n) => `'${n}'`).join(', ')}];\n`);
  fs.writeFileSync(path.join(d2, 'delete-list.json'), '[]');
  console.log = quiet;
  try { assert.equal(await main(['--data', d2, '--previous', knows, '--values-back']), 0); } finally { console.log = log; }
  assert.ok(fs.existsSync(path.join(d2, 'delete-list.json')), 'Gegenprobe: kennt sie die neuen Namen, bleibt alles stehen');
});
