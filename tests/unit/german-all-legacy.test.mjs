// german-all: allow legacy names (this test feeds the counter with deliberately German trap names)
// Self test of tools/german-all.mjs: one trap per category must be found (counterproof), clean code must not, the diff lock and the state work,
// and every file of the repository has exactly one owner package.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { scanFile, scanPath } from '../../tools/german-all-scan.mjs';
import { germanKind } from '../../tools/german-all-words.mjs';
import { CATEGORIES, scanRoot, summarize, countsOf, risen, readState, addedLines, diffViolations, filesOfRoot } from '../../tools/german-all.mjs';
import { loadOwnerMap, ownerOf, globToRegExp } from '../../tools/german-all-owner.mjs';
import { parseVisible, visibleAllowed } from '../../tools/german-all-visible.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const TRAPS = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'legacy', 'german-all-traps.json'), 'utf8'));
const MAP = loadOwnerMap();

/**
 * Categories found in a trap file (path and content).
 * @param {{ file: string, text: string }} trap trap
 * @returns {Set<string>}
 */
function found(trap) {
  const scan = scanFile(trap.file, trap.text);
  const cats = new Set([...scan.hits, ...scanPath(trap.file)].map((h) => h.cat));
  if (scan.comments.german.length) cats.add('K');
  return cats;
}

// source guard: the traps are test data and scanFile/scanPath run on them; the checks look at what they report
test('every category has a trap that is found in its category (counterproof: not found = silent detection)', () => {
  assert.deepEqual(TRAPS.traps.map((t) => t.cat).sort(), CATEGORIES.slice().sort());
  for (const trap of TRAPS.traps) assert.ok(found(trap).has(trap.cat), `trap ${trap.cat} not found: ${[...found(trap)]}`);
});

// source guard: clean samples are test data, scanFile runs on them
test('clean English code has no hit', () => {
  for (const c of TRAPS.clean) assert.deepEqual([...found(c)], [], c.file);
});

test('word detection: umlaut, listed word, suspicion pattern; false hits stay out', () => {
  for (const n of ['lagerBestand', 'größe', 'DRUCKER_LISTE', 'gast-konto', 'umbenennung']) assert.ok(germanKind(n), n);
  assert.equal(germanKind('umbenennung'), 'suspect');
  for (const n of ['stockLevel', 'size', 'PRINTER_LIST', 'basis', 'young', 'schema', 'typ']) assert.equal(germanKind(n), '', n);
});

test('legacy folders and marked alias tests are exempt, an unmarked alias test is not', () => {
  const text = 'const wunsch = 1;\n';
  assert.deepEqual(scanFile('layerholm/legacy/aliases-p2.tsv.js', text).hits, []);
  assert.deepEqual(scanFile('tests/unit/x-alias.test.mjs', `// german-all: allow legacy names (alias test)\n${text}`).hits, []);
  assert.ok(scanFile('tests/unit/x-alias.test.mjs', text).hits.length);
  assert.ok(scanFile('tests/unit/x-plain.test.mjs', `// german-all: allow legacy names (cheat)\n${text}`).hits.length, 'the marker only counts in alias/rollback/legacy tests');
});

test('German parts in camelCase, PascalCase and SNAKE_CASE names, in JSDoc types and in custom header names are found', () => {
  /** Names of the hits in a text. @param {string} text @returns {string[]} */
  function names(text) { return scanFile('layerholm/lib/x.js', text).hits.map((h) => h.name).sort(); }
  assert.deepEqual(names('const MS_PRO_TAG = 1; const SECONDS_PRO_HOUR = 2;'), ['MS_PRO_TAG', 'SECONDS_PRO_HOUR']);
  assert.deepEqual(names('const bookLohnt = 1; class HttpErrorKlasse {}'), ['HttpErrorKlasse', 'bookLohnt']);
  assert.deepEqual(names("/** @typedef {object} BuchGrund */\n/** @param {import('./t.js').HaZustand} z\n * @param {{ lage: string }} o */"), ['BuchGrund', 'HaZustand', 'lage']);
  assert.deepEqual(names("res.writeHead(200, { 'X-Druckbar': '1' });"), ['X-Druckbar']);
  // counterproof: the English spellings and look-alikes stay clean
  assert.deepEqual(names("const MS_PER_DAY = 1; const PRO_PLAN = 2; const isWorthBooking = 3; class HttpErrorClass {}"), []);
  assert.deepEqual(names("/** @typedef {object} BookingReason */\n/** @param {import('./t.js').HaEntityState} z */\nconst h = { 'X-Printable': '1', 'Content-Type': 'x' };"), []);
  assert.deepEqual(names("const label = 'Prusa-Drucker';"), [], 'visible capitalised text is not a header name');
});

test('the stored-value table counts as legacy only with its marker line, and only at its own path', () => {
  const text = 'const wunsch = { gast: 1 };\n';
  const marked = `// german-all: allow legacy names (old words are the data)\n${text}`;
  assert.deepEqual(scanFile('layerholm/lib/db/values-migration.js', marked).hits, []);
  assert.ok(scanFile('layerholm/lib/db/values-migration.js', text).hits.length, 'without the marker the file counts');
  assert.ok(scanFile('layerholm/lib/db/other-file.js', marked).hits.length, 'the marker does not exempt other source files');
});

test('visible list: needs a reason, allows only the listed word in the listed file', () => {
  const list = parseVisible('hilfe\tlayerholm/public/help*.js\tshown in the address bar\n');
  assert.ok(visibleAllowed(list, 'layerholm/public/help-page.js', 'hilfe'));
  assert.ok(!visibleAllowed(list, 'layerholm/public/other.js', 'hilfe'));
  assert.ok(!visibleAllowed(list, 'layerholm/public/help-page.js', 'lager'));
  assert.throws(() => parseVisible('hilfe\tlayerholm/public/x.js\t\n'), /needs word, file and reason/);
});

test('state: counts do not rise (counterproof: a risen value is reported)', () => {
  const counts = countsOf(summarize(scanRoot(ROOT, MAP)), Object.keys(MAP.packages));
  assert.deepEqual(risen(counts, readState()), []);
  assert.equal(risen({ 1: { A: 3 } }, { 1: { A: 2 } }).length, 1);
  assert.equal(risen({ 1: { A: 2 } }, { 1: { A: 2 } }).length, 0);
});

test('diff lock: a new line with a German name or comment is a violation, an English line is not', () => {
  const dir = tempDir('lh-german-all-');
  /**
   * Run git in the temporary repository.
   * @param {...string} a arguments
   * @returns {import('node:child_process').SpawnSyncReturns<string>}
   */
  const git = (...a) => spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { timeout: 300000, encoding: 'utf8' });
  fs.mkdirSync(path.join(dir, 'layerholm/lib/core'), { recursive: true });
  const file = path.join(dir, 'layerholm/lib/core/a.js');
  fs.writeFileSync(file, 'const one = 1;\n');
  git('init', '-q'); git('add', '-A'); git('commit', '-q', '-m', 'base');
  const base = git('rev-parse', 'HEAD').stdout.trim();
  fs.writeFileSync(file, 'const one = 1;\nconst two = 2;\n');
  assert.deepEqual(diffViolations(scanRoot(dir, MAP), addedLines(dir, base)), []);
  fs.writeFileSync(file, 'const one = 1;\nconst rechnungSumme = 2;\n// Das ist ein deutscher Kommentar, der nicht sein darf.\n');
  const bad = diffViolations(scanRoot(dir, MAP), addedLines(dir, base));
  assert.equal(bad.length, 2, bad.join('\n'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('file list: only versioned files count, files that git ignores or does not know are left out (booklets/*.html)', () => {
  const dir = tempDir('lh-german-all-files-');
  /**
   * Run git in the temporary repository.
   * @param {...string} a arguments
   * @returns {import('node:child_process').SpawnSyncReturns<string>}
   */
  const git = (...a) => spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { timeout: 300000, encoding: 'utf8' });
  fs.mkdirSync(path.join(dir, 'layerholm/lib/core'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'layerholm/lib/core/kept.js'), 'const rechnungSumme = 1;\n');
  fs.writeFileSync(path.join(dir, '.gitignore'), 'layerholm/lib/core/built.js\n');
  git('init', '-q'); git('add', '-A'); git('commit', '-q', '-m', 'base');
  fs.writeFileSync(path.join(dir, 'layerholm/lib/core/built.js'), 'const rechnungSumme = 2;\n');
  fs.writeFileSync(path.join(dir, 'layerholm/lib/core/unknown.js'), 'const rechnungSumme = 3;\n');
  assert.deepEqual(filesOfRoot(dir).filter((f) => f.endsWith('.js')), ['layerholm/lib/core/kept.js']);
  assert.ok(scanRoot(dir, MAP).every((f) => !/built|unknown/.test(f.rel)), 'counterproof: with --others the ignored file would be scanned');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('owner map: every file of the repository has exactly one package, the packages are 1 to 6', () => {
  assert.deepEqual(Object.keys(MAP.packages), ['1', '2', '3', '4', '5', '6']);
  const missing = filesOfRoot(ROOT).filter((f) => !ownerOf(MAP, f));
  assert.deepEqual(missing, [], 'files without an owner: add a rule or an entry in tools/name-owner-map.json');
  for (const f of Object.keys(MAP.files)) assert.ok(fs.existsSync(path.join(ROOT, f)), `entry for a missing file: ${f}`);
  assert.ok(globToRegExp('a/**').test('a/b/c.js') && !globToRegExp('a/*').test('a/b/c.js'));
});

test('shared files are named and have an owner', () => {
  for (const s of MAP.shared) { assert.ok(fs.existsSync(path.join(ROOT, s.path)), s.path); assert.ok(ownerOf(MAP, s.path), s.path); assert.ok(s.rule.length > 10); }
});

/** German comment line numbers of a file. @param {string} rel @param {string} text @returns {number[]} */
function commentLines(rel, text) { return scanFile(rel, text).comments.german.sort((a, b) => a - b); }

test('comments: a JSDoc description with one German word is found (counterproof for the earlier "two function words" rule)', () => {
  assert.deepEqual(commentLines('layerholm/lib/x.js', '/** @returns {object} der Job */'), [1]);
  assert.deepEqual(commentLines('layerholm/lib/x.js', '/**\n * @param {X} order erkannte Bestellung\n */'), [2]);
  assert.deepEqual(commentLines('layerholm/lib/x.js', '// Zwei Matrizen multiplizieren.'), [1]);
  assert.deepEqual(commentLines('layerholm/lib/x.js', '// die Antwort der Waage'), [1]);
});

test('comments: Inno Setup, shell here documents, PowerShell blocks, docstrings, batch, XML, ignore files and legacy folders are read', () => {
  assert.deepEqual(commentLines('tools/windows/x.iss', '; Dienst einrichten\n[Code]\n// Dienst anhalten\n{ Dienst starten }\n'), [1, 3, 4]);
  assert.deepEqual(commentLines('layerholm/x.sh', 'cat > "$F" <<EOF\n# Einstellungen der Pforte\nPORT=1\nEOF\n'), [2]);
  assert.deepEqual(commentLines('tools/x.ps1', '<#\n  Dienst wird entfernt\n#>\n'), [2]);
  assert.deepEqual(commentLines('layerholm/ai/x.py', 'def f():\n    """Liest eine Mail und gibt das Ergebnis."""\n'), [2]);
  assert.deepEqual(commentLines('layerholm/x.cmd', 'rem Dienst wird entfernt\r\n'), [1]);
  assert.deepEqual(commentLines('layerholm/x.xml', '<!-- Vorlage für Unraid -->'), [1]);
  assert.deepEqual(commentLines('layerholm/.dockerignore', '# nicht ins Abbild\n'), [1]);
  assert.deepEqual(commentLines('layerholm/x.yml', 'a: 1 # Dienst wird gestartet\n'), [1]);
  assert.deepEqual(commentLines('layerholm/Dockerfile', '# Abbild für den Dienst\n'), [1]);
  assert.deepEqual(commentLines('layerholm/gateway/legacy/x.js', '// Wünsche der Gäste\n'), [1]);
  assert.deepEqual(scanFile('layerholm/gateway/legacy/x.js', 'const wunsch = 1; // Wünsche\n').hits, [], 'old names in legacy folders stay data');
});

test('comments: quoted words, the certificate encoding, names in JSDoc, code tokens, Markdown here documents and mail text are no German prose', () => {
  const clean = ["// the old word 'verkauf' is still accepted", '// the DER encoding of the key, file key.der', '/** @param {{ konto: object }} modelle the models */',
    '// layerholm:vorige and layerholm-pforte.service, see --pruefen', '// licensed under MIT', '// a stand-in for the die-cut raster'];
  for (const text of clean) assert.deepEqual(commentLines('layerholm/lib/x.js', text), [], text);
  assert.deepEqual(commentLines('layerholm/x.sh', 'cat <<EOF\n# Pakete im Abbild\n## Quelltext\nEOF\n'), []);
  assert.deepEqual(commentLines('layerholm/ai/x.txt', 'Betreff: Bestellung #PS-1 bestaetigt\n'), []);
});

test('narrow exceptions: DER and listen stay English only at their place, ALTER only as SQL keyword', () => {
  /** Names of the hits in a text. @param {string} text @returns {string[]} */
  const names = (text) => scanFile('layerholm/lib/x.js', text).hits.map((h) => h.name);
  assert.deepEqual(names("k.export({ type: 'spki', format: 'der' }); server.listen(1); server.on('listen', f); if (action === 'listen') f();"), []);
  assert.deepEqual(names("const sql = 'ALTER TABLE users ADD COLUMN note TEXT';"), []);
  for (const [text, name] of [["const x = { a: 'der' };", 'der'], ['const listen = [];', 'listen'], ['const y = { listen: lists };', 'listen'], ['const ALTER = 3;', 'ALTER']]) {
    assert.ok(names(text).includes(name), text);
  }
});

test('pieces of names are found: endings, hidden files, ids behind a placeholder, markers of generated files', () => {
  const traps = [
    ['layerholm/lib/x.js', "const tmp = `${file}.neu`;\n"], ['layerholm/lib/x.js', 'const name = `${id}-fertig.${ext}`;\n'],
    ['layerholm/public/x.js', 'const html = `<input id="${pre}-wunsch">`;\n'], ['layerholm/x.sh', 'mv "$APP_DIR" "$APP_DIR.alt"\n'],
    ['layerholm/x.sh', 'MARK="$DATA_DIR/.layerholm-besitzer"\n'], ['layerholm/x.sh', 'echo "# layerholm-https-alt-start"\n'],
  ];
  for (const [file, text] of traps) assert.ok(scanFile(file, text).hits.some((h) => h.cat === 'F'), text);
});

test('pieces of names: English ones, prose in comments and the names of files people read are no hit', () => {
  const clean = [
    ['layerholm/lib/x.js', "const tmp = `${file}.new`; // once it was \".neu\"\n"], ['layerholm/public/x.js', 'const html = `<img alt="${name}" id="${pre}-wish">`;\n'],
    ['layerholm/x.sh', '# the folder used to be $APP_DIR.alt\nmv "$APP_DIR" "$APP_DIR.old"\n'], ['layerholm/lib/util/user-file-names.js', "export const SUFFIX = '.fehler';\n"],
  ];
  for (const [file, text] of clean) assert.deepEqual(scanFile(file, text).hits.filter((h) => h.cat === 'F'), [], text);
});

// source guard: a key listed twice is lost by JSON.parse, only the text of tools/name-owner-map.json shows it
test('the owner map has no entry twice and none for a file that is gone', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'tools', 'name-owner-map.json'), 'utf8');
  const listed = [...raw.matchAll(/^\s*"([^"]+)":\s*\d/gm)].map((m) => m[1]);
  assert.deepEqual(listed.filter((f, i) => listed.indexOf(f) !== i), [], 'listed twice');
  assert.deepEqual(Object.keys(MAP.files).filter((f) => !fs.existsSync(path.join(ROOT, f))), [], 'file is gone');
});
