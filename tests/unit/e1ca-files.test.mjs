// R32 E1c-a: image files of the booklets and issue templates have English names; every image reference in guides, booklet templates and tools points to an existing file.
// Control check: a made-up image reference is found by the checker. Run: node --test tests/unit/e1ca-files.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { cut } from './browser-source.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

import { REPORT_KINDS } from '../../layerholm/lib/core/report-text.js';
const ROOT = path.join(import.meta.dirname, '..', '..');
const IMAGES = path.join(ROOT, 'booklets', 'images');
const GERMAN = new Set([
  'archiv auswertung blick drucker eingang einkauf gaeste gast hilfe kalender kleinteile kosten',
  'lager neu projekte rechnungen reparaturen rolle tafel verlauf warteschlange wartung waskostet wuensche',
  'zubehoer zulauf deckel fach waage zeichnung regenbogen stil konto strom funktionen andere',
  'ek druck motiv teile regal hell dunkel glas werkstatt kontrast nacht',
].join(' ').split(' '));

/** @param {string} dir folder @returns {string[]} files (path relative to booklets/images) */
const imageFiles = (dir = IMAGES) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? imageFiles(path.join(dir, e.name)).map((f) => `${e.name}/${f}`) : [e.name]));

/**
 * Image references (desk-…, mob-…, tab-…, vdesk-…, …) from a text that point to no file.
 * @param {string} text source text
 * @param {Set<string>} have existing files
 * @returns {string[]}
 */
function missing(text, have) {
  const found = [...text.matchAll(/(?<![\w-])((?:v?desk|v?mob|v?tab)-[a-z0-9-]+\.(?:jpg|png))/g)].map((m) => m[1]);
  return found.filter((f) => !have.has(f));
}

test('booklets/images: kein deutscher Wortteil mehr im Dateinamen', () => {
  const bad = imageFiles().filter((f) => f.replace(/\.\w+$/, '').split(/[-/]/).some((w) => GERMAN.has(w)));
  assert.deepEqual(bad, []);
  assert.ok(imageFiles().length > 80);
});

// source guard: text contract: every picture named in manuals, booklet templates and tools is a file that exists
test('jede Bildangabe in Anleitungen, Heft-Vorlagen und Werkzeugen zeigt auf eine vorhandene Datei', () => {
  const have = new Set(imageFiles().map((f) => path.basename(f)));
  const files = ['README.md', 'docs/handbook.md', 'docs/introduction.md', 'docs/setup.md', 'docs/quickstart.md',
    'tools/guide-images-quickstart.mjs', 'tests/unit/markdown.test.mjs', 'tools/build-booklets.mjs'];
  for (const f of files) assert.deepEqual(missing(fs.readFileSync(path.join(ROOT, f), 'utf8'), have), [], f);
});

test('Gegenprobe: eine Bildangabe mit altem Namen wird gefunden', () => {
  const have = new Set(imageFiles().map((f) => path.basename(f)));
  assert.deepEqual(missing('![x](images/desk-old.jpg) ![y](images/desk-guests.jpg)', have), ['desk-old.jpg']);
});

test('Issue-Vorlagen: englische Dateinamen, die App verweist darauf (die alten Namen sind weg)', () => {
  const dir = path.join(ROOT, '.github', 'ISSUE_TEMPLATE');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['bug.yml', 'config.yml', 'printer-diagnosis.yml', 'wish.yml']);
  for (const k of Object.values(REPORT_KINDS)) assert.ok(fs.existsSync(path.join(dir, k.template)), k.template);
});

test('build-booklets.mjs: ein Heft mit Seitenzahlen wird ohne Fehler gedruckt (eine doppelte Variable pageCount brach den PDF-Bau ab)', async () => {
  const dir = tempDir('lh-booklet-');
  fs.writeFileSync(path.join(dir, 'Heft.html'), '<p>x</p>');
  /** @type {string[]} */
  const calls = [];
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'build-booklets.mjs'), 'utf8');
  const ctx = vm.createContext({ fs, path, A: dir, PUBLIC: dir, console: { log: (/** @type {string} */ l) => calls.push(l) },
    numberContents: async () => calls.push('numbered'), copyUnlessSame: () => calls.push('copied') });
  vm.runInContext(cut(src, 'async function printBooklet'), ctx);
  await ctx.printBooklet(async (/** @type {string} */ _, /** @type {string} */ pdf) => fs.writeFileSync(pdf, '/Type /Page\n/Type /Page\n'), ['Heft', 'x.pdf', true]);
  assert.deepEqual(calls, ['numbered', 'Heft.pdf: 2 pages, 0.0 MB', 'copied']);
});
