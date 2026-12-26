// R21: the map tools/module-map.json matches the folders of layerholm/lib (folders, files, interface files).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapRows } from '../../tools/module-map-doc.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LIB = path.join(ROOT, 'layerholm', 'lib');
const MAP = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'module-map.json'), 'utf8')).folders;
/** File name that never existed, for the counter-proof (tests/legacy/old-public-file-names.json). */
const INVENTED_FILE = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'legacy', 'old-public-file-names.json'), 'utf8')).invented[0];

/**
 * All files of a folder, also in subfolders, with path relative to the folder.
 * @param {string} dir folder
 * @param {string} [rel] path prefix
 * @returns {string[]}
 */
function filesIn(dir, rel = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(path.join(dir, e.name), `${rel}${e.name}/`) : [`${rel}${e.name}`]));
}

/**
 * Message of a failed folder check: names the missing and the surplus files and says where to fix it (j12d3-3).
 * @param {string} name folder in lib/
 * @param {string[]} listed files in tools/module-map.json
 * @param {string[]} real files in the folder
 * @returns {string}
 */
export function mapDifference(name, listed, real) {
  const missing = real.filter((f) => !listed.includes(f)), surplus = listed.filter((f) => !real.includes(f));
  return `lib/${name}: Karte und Ordner weichen ab. Nicht in der Karte: ${missing.join(', ') || '-'}. In der Karte, aber nicht im Ordner: ${surplus.join(', ') || '-'}. `
    + 'In tools/module-map.json eintragen oder entfernen (docs/checklists.md, "New file in lib/").';
}

// source guard: tools/module-map.json must list exactly the folders of lib/ (the map is data read by people and tools)
test('R21: jeder Ordner von lib/ steht in der Karte und umgekehrt', () => {
  const real = fs.readdirSync(LIB, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  assert.deepEqual(Object.keys(MAP).sort(), real);
  assert.deepEqual(fs.readdirSync(LIB, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name), [], 'keine Dateien lose in lib/');
});

// source guard: tools/module-map.json must list exactly the files of each folder of lib/
test('R21: die Dateiliste jedes Ordners gleicht dem Ordnerinhalt', () => {
  for (const [name, entry] of Object.entries(MAP)) {
    const real = filesIn(path.join(LIB, name));
    assert.deepEqual([...entry.files].sort(), real.sort(), mapDifference(name, [...entry.files], real));
    assert.ok(entry.title && entry.purpose, `lib/${name}: Titel und Zweck fehlen`);
  }
});

// source guard: interface files named in the map must exist
test('R21: die genannten Oberflächen-Dateien gibt es in public/', () => {
  for (const [name, entry] of Object.entries(MAP)) {
    for (const u of entry.ui) assert.ok(fs.existsSync(path.join(ROOT, 'layerholm', 'public', u)), `lib/${name}: public/${u} fehlt`);
  }
});

// source guard: counter-check of the file list comparison on a copy of the real map
test('R21: Gegenprobe – eine Datei, die nicht in der Karte steht, fiele auf', () => {
  const copy = new Set(MAP.ai.files);
  copy.delete('llm.js');
  assert.notDeepEqual([...copy].sort(), filesIn(path.join(LIB, 'ai')).sort());
});

/**
 * File names (backticks with .js, also with asterisk) from section 5.3 of docs/architecture.md.
 * @returns {string[]}
 */
function namesOfSection53() {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'architecture.md'), 'utf8').replace(/\r\n/g, '\n');
  const start = doc.indexOf('### 5.3 Modulkarte');
  const section = doc.slice(start, doc.indexOf('\n### ', start + 5));
  return [...section.matchAll(/`([\w*./-]+\.js)`/g)].map((m) => m[1]);
}

/**
 * All file names (without folder) in lib/ according to the map and in public/.
 * @returns {string[]}
 */
function knownBasenames() {
  const lib = Object.values(MAP).flatMap((e) => e.files.map((f) => f.split('/').pop()));
  return [...lib, ...fs.readdirSync(path.join(ROOT, 'layerholm', 'public'))];
}

// source guard: file names in the documentation of the architecture must exist
test('j12-6: jeder Dateiname in Abschnitt 5.3 von docs/architecture.md gibt es (Karte oder public/), Sternmuster treffen etwas', () => {
  const known = knownBasenames();
  const stale = namesOfSection53().filter((n) => {
    const base = n.split('/').pop() || '';
    if (!base.includes('*')) return !known.includes(base);
    const re = new RegExp(`^${base.replace(/\./g, '\\.').replace(/\*/g, '.*')}$`);
    return !known.some((k) => re.test(k));
  });
  assert.deepEqual(stale, [], 'Abschnitt 5.3 nennt Dateien, die es nicht gibt (Quelle der Wahrheit ist tools/module-map.json)');
});

// source guard: the table in docs/architecture.md is generated from the map (mapRows runs); it must be up to date
test('j12-6: die Ordnertabelle in Abschnitt 5.10 gleicht der Karte (node tools/module-map-doc.mjs --write bringt sie auf Stand)', () => {
  const { expected, actual } = mapRows(fs.readFileSync(path.join(ROOT, 'docs', 'architecture.md'), 'utf8').replace(/\r\n/g, '\n'));
  assert.deepEqual(actual, expected);
});

// source guard: counter-check of the documentation comparison with an invented name
test('j12-6 Gegenprobe: ein erfundener Dateiname und eine veraltete Zeile fallen auf', () => {
  assert.ok(!knownBasenames().includes(INVENTED_FILE));
  const { expected } = mapRows('');
  assert.notDeepEqual(['| `ai/` | alt |'], expected.slice(0, 1));
});

test('j12d3-3: die Meldung nennt fehlende und überzählige Dateien und den Ort der Korrektur (Gegenprobe: gleiche Listen nennen nichts)', () => {
  const text = mapDifference('util', ['a.js', 'old.js'], ['a.js', 'new.js']);
  assert.match(text, /Nicht in der Karte: new\.js\./);
  assert.match(text, /nicht im Ordner: old\.js\./);
  assert.match(text, /tools\/module-map\.json/);
  assert.match(mapDifference('util', ['a.js'], ['a.js']), /Nicht in der Karte: -\. In der Karte, aber nicht im Ordner: -\./);
});
