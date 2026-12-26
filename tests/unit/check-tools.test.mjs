// The check tools find what they should

import test from 'node:test';
import assert from 'node:assert/strict';
import { fileCheck } from '../../tools/check-features.mjs';
import { reportDuplicate } from '../../tools/global-names.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tsCandidates } from '../../tools/type-check.mjs';
import { stateHint, stateNullText, stateCompare, FACTORY_NEW } from '../../tools/code-rules-extra.mjs';
import { pdfBody, tempDir } from '../helpers.mjs';
import { NO_TS_ENV, ONLY_OPTION } from '../legacy/german-data.mjs';
import { segments, codeOf } from '../../tools/js-segments.mjs';
import { renameInSource, renamePlan } from '../../tools/rename-field.mjs';
import { tempDir as tempDirRenameField } from '../../tools/temp-run.mjs';

// ---------- check tools ----------
// Unit test: gaps in the check tools from audit run 9 (J9-09). check-features detects keys in "…" and `…` as well as
// direct access via ['features'] and const { features } = …; global-names reports a duplicate function as an ERROR (the
// later one silently replaces the earlier one) instead of a "warning". The rules of code-check are tested by tools/code-check-test.mjs.
// Usage: node --test tests/unit/

const KNOWN = new Set(['stock']);

test('J9-09: unbekannte Schlüssel in allen drei Anführungszeichen', () => {
  const src = ["featOn('lagr');", 'featOn("lagrb");', 'functionAn(`lagrc`);', "featOn('stock');"].join('\n');
  assert.deepEqual(fileCheck('public/x.js', src, KNOWN).unknown, ["public/x.js: 'lagr'", "public/x.js: 'lagrb'", "public/x.js: 'lagrc'"]);
});

test('J9-09: direkter Zugriff auf ui.features in jeder Schreibweise', () => {
  const src = ['const a = s.ui.features;', "const b = s.ui['features'];", 'const { features } = s.ui;', 'const { tab, features: f } = ui;',
    'const c = { features: 1 };', 'if (x.featuresAn) y();', 'const d = ({ features }) => features;'].join('\n');
  assert.deepEqual(fileCheck('public/x.js', src, KNOWN).direct, ['public/x.js:1', 'public/x.js:2', 'public/x.js:3', 'public/x.js:4']);
  assert.deepEqual(fileCheck('lib/core/features.js', src, KNOWN).direct, [], 'erlaubte Datei');
});

test('J9-09: doppelte function heißt FEHLER und nennt die Folge', (t) => {
  const lines = [];
  t.mock.method(console, 'log', (z) => { lines.push(z); });
  reportDuplicate([{ name: 'show', hard: false, places: [{ file: 'a.js', line: 1, kind: 'function' }, { file: 'b.js', line: 2, kind: 'function' }] }]);
  assert.match(lines[0], /^ERROR: "show" created more than once \(the later function silently replaces the earlier one\): a\.js:1/);
});

// ---------- checkable ----------
// Unit tests "checkable on every machine" (R5, R7, R20 from docs/refactor.md): missing system fonts report "skipped" instead of red,
// TypeScript is also found without HOME, the state files explain their gaps.

const HIER = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HIER, '..', '..');
/** file:// address of a file in the repository. @param {...string} parts Path parts from the root @returns {string} */
const url = (...parts) => pathToFileURL(path.join(ROOT, ...parts)).href;
const temp = tempDir('lh-checkable-');
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

/**
 * Run a small script in its own Node process (font cases need a fresh environment).
 * @param {string} code module code
 * @param {Record<string, string>} [env] additional environment variables
 * @param {boolean} [withoutFonts] preload tests/without-fonts.mjs
 * @returns {import('node:child_process').SpawnSyncReturns<string>}
 */
function run(code, env = {}, withoutFonts = false) {
  const before = withoutFonts ? [`--import=${url('tests', 'without-fonts.mjs')}`] : [];
  return spawnSync(process.execPath, [...before, '--input-type=module', '-e', code], { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 300000 });
}

const FONT_CODE = `
import { fontsMissing } from ${JSON.stringify(url('tests', 'helpers.mjs'))};
const a = await fontsMissing('Beleg-PDFs');
const b = await fontsMissing('Beleg-PDFs');
console.log('ERGEBNIS ' + a + ' ' + b);`;

test('R5: ohne System-Schriften meldet der Helfer einmal „ÜBERSPRUNGEN … fonts-dejavu-core fehlt“ und gibt true', () => {
  const r = run(FONT_CODE, { LAYERHOLM_FONT_DIR: '' }, true);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ERGEBNIS true true/);
  const messages = r.stdout.split('\n').filter((z) => z.startsWith('ÜBERSPRUNGEN'));
  assert.equal(messages.length, 1, 'die Meldung kommt nur einmal je Teil');
  assert.match(messages[0], /Umgebung unvollständig: fonts-dejavu-core fehlt \(Debian\/Ubuntu: apt install fonts-dejavu-core\) – Beleg-PDFs/);
});

test('R5 Gegenprobe: eine Schrift über LAYERHOLM_FONT_DIR bleibt sichtbar – dann wird nichts übersprungen', () => {
  const folder = path.join(temp, 'fonts');
  fs.mkdirSync(folder);
  for (const n of ['Regular.ttf', 'Bold.ttf']) fs.writeFileSync(path.join(folder, n), 'x');
  const r = run(FONT_CODE, { LAYERHOLM_FONT_DIR: folder }, true);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ERGEBNIS false false/);
  assert.doesNotMatch(r.stdout, /ÜBERSPRUNGEN/);
});

test('R5: die Attrappe verdeckt nur Systemordner, nicht den Rest', () => {
  const r = run(`import fs from 'node:fs';
console.log(JSON.stringify([fs.existsSync('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'), fs.existsSync('C:/Windows/Fonts/arial.ttf'),
  fs.existsSync(${JSON.stringify(temp)})]));`, {}, true);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '[false,false,true]');
});

test('R5: der PDF-Helfer wirft bei 501 den Meldungstext der App statt später „undefined“', () => {
  const text = 'Für PDF-Belege fehlt eine Schrift: im Container „apt install fonts-dejavu-core“';
  assert.throws(() => pdfBody({ status: 501, body: { error: text } }), (e) => /PDF nicht möglich \(501\)/.test(e.message) && e.message.includes(text));
  assert.throws(() => pdfBody({ s: 501, j: Buffer.from(text) }), (e) => e.message.includes(text), 'auch in der Kurzform');
  const pdf = Buffer.from('%PDF-');
  assert.equal(pdfBody({ status: 200, body: pdf }), pdf, 'Gegenprobe: bei 200 kommt der Rumpf zurück');
});

test('R7: TypeScript wird über das Heimatverzeichnis gefunden, auch wenn HOME fehlt', () => {
  const home = path.join(temp, 'home');
  const withoutHome = tsCandidates({}, home);
  assert.ok(withoutHome.includes(path.join(home, '.local', 'share', 'layerholm-dev', 'ts', 'node_modules')), withoutHome.join(' | '));
  const withAppdata = tsCandidates({ LOCALAPPDATA: path.join(temp, 'lokal') }, home);
  assert.ok(withAppdata[0].startsWith(path.join(temp, 'lokal')), 'Windows: LOCALAPPDATA geht vor');
  assert.deepEqual(tsCandidates({}, ''), [], 'Gegenprobe: ohne Heimatverzeichnis und ohne Vorgabe gibt es nichts zu suchen');
  assert.equal(tsCandidates({ LAYERHOLM_TS: path.join(temp, 'own') }, home)[0], path.join(temp, 'own'));
});

test('R7: fehlt TypeScript, nennt die Meldung den Linux-Weg und die gesuchten Orte', () => {
  const home = path.join(temp, 'empty-home');
  fs.mkdirSync(home);
  const env = { ...process.env, HOME: home, USERPROFILE: home, [NO_TS_ENV]: '' };
  for (const k of ['LOCALAPPDATA', 'LAYERHOLM_TS']) delete env[k];
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'type-check.mjs'), ONLY_OPTION, 'browser'], { encoding: 'utf8', env, timeout: 300000 });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /~\/\.local\/share\/layerholm-dev\/ts\/node_modules/);
  assert.ok(r.stdout.includes(path.join(home, '.local', 'share', 'layerholm-dev', 'ts', 'node_modules')), 'gesucht wurde im Heimatverzeichnis');
});

// source guard: text contract on the committed state files: their note says what tools/check.mjs does
test('R20: the state files carry the explaining note (missing file = 0)', () => {
  const expected = {
    'code-state.json': stateHint('Measured values per file', 'tools/code-check.mjs'),
    'type-state.json': stateHint('Type messages per file', 'tools/type-check.mjs'),
  };
  for (const [file, hint] of Object.entries(expected)) {
    const content = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', file), 'utf8'));
    assert.equal(content.note, hint, `${file}: note differs from stateHint()`);
    assert.match(content.note, /without an entry counts as 0/);
    assert.match(content.note, /error at once/);
  }
});

test('R20: the message after --create-state names how many files with only 0 are not written', () => {
  const actual = { files: { 'a.js': { magic: 2 }, 'b.js': { magic: 0 }, 'c.js': { magic: 0 } } };
  const fresh = { files: { 'a.js': { magic: 2 } } };
  assert.match(stateNullText(actual, fresh), /1 files with a value above 0 written; 2 files with only 0 are left out on purpose \(missing entry = 0\)/);
  assert.match(stateNullText(actual, actual), /; 0 files with only 0/, 'counterproof: nothing left out gives 0');
});

// ---------- code state message ----------
// j11-9: A factory above the limit that is not in the state is no longer called "new factory" (it can be old, it was only just below the limit).

test('Factory just above the limit: the message names the limit and splitting, not "new factory"', () => {
  const empty = { files: {}, factories: {} };
  const r = stateCompare({ files: {}, factories: { 'lib/x.js#createX': FACTORY_NEW + 3 } }, empty);
  assert.equal(r.risen.length, 1);
  assert.match(r.risen[0], /factory 153 lines > 150 \(limit for factories, not in the state yet: split the factory\)/);
  assert.doesNotMatch(r.risen[0], /new factory/);
  const inState = stateCompare({ files: {}, factories: { 'lib/x.js#createX': 160 } }, { files: {}, factories: { 'lib/x.js#createX': 155 } });
  assert.match(inState.risen[0], /> 155 \(state\)/, 'counterproof: a factory in the state is still called "state"');
});

// ---------- tools syntax ----------
// Every script under tools/ must at least parse. Scripts that only run as commands (build-packages.mjs, build-booklets.mjs …)
// are never imported by a test, so a syntax error there stayed invisible until someone built a package (E1a, 16.12.2026).

const ROOT_SYNTAX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * All .mjs files below a folder.
 * @param {string} dir absolute folder
 * @returns {string[]}
 */
function scripts(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : scripts(p);
    return e.name.endsWith('.mjs') ? [p] : [];
  });
}

test('tools: every .mjs script parses (node --check)', () => {
  const broken = scripts(path.join(ROOT_SYNTAX, 'tools'))
    .map((f) => ({ f, r: spawnSync(process.execPath, ['--check', f], { timeout: 300000, encoding: 'utf8' }) }))
    .filter(({ r }) => r.status !== 0)
    .map(({ f, r }) => `${path.relative(ROOT_SYNTAX, f)}: ${(r.stderr || '').split('\n').find((l) => /Error/.test(l)) || r.status}`);
  assert.deepEqual(broken, []);
});

// ---------- js segments ----------
// P0b: tools/js-segments.mjs splits source into code, comments, strings, template text and regular expressions.

/**
 * Segments as `kind:text`.
 * @param {string} src source text
 * @returns {string[]}
 */
const kinds = (src) => segments(src).map((g) => `${g.kind}:${src.slice(g.from, g.to)}`);

test('segments cover the whole text without gaps', () => {
  const src = "const a = x.art; // zeit\nconst s = 'art' + `Hallo ${o.time} end`; /* c */ const r = /ab[/]c/g.test(q) / 2;";
  const all = segments(src);
  assert.equal(all.map((g) => src.slice(g.from, g.to)).join(''), src);
  assert.ok(all.every((g, i) => i === 0 || all[i - 1].to === g.from));
});

test('code inside ${} is code, the template text around it is not', () => {
  const src = 'const t = `Zeit ${o.time} und ${ {k: 1}.k } Ende`;';
  assert.equal(codeOf(src).includes('o.time'), true);
  assert.equal(codeOf(src).includes('Zeit '), false);
  assert.equal(codeOf(src).includes('Ende'), false);
});

test('an apostrophe in template text does not start a string (the old stripper broke on it)', () => {
  const src = "const t = `Wiederherstellen: so geht's`;\nconst o = { zeit: 1 };\n";
  assert.deepEqual(kinds(src).filter((k) => k.startsWith('code:')).join('').includes('Wiederherstellen'), false);
  assert.ok(codeOf(src).includes('zeit: 1'));
});

test('regular expressions and division are told apart', () => {
  assert.deepEqual(kinds('x = /a\\/b/g.test(y);').filter((k) => k.startsWith('regex')), ['regex:/a\\/b/g']);
  assert.equal(kinds('x = a / b / c;').some((k) => k.startsWith('regex')), false);
  assert.equal(kinds('return /x/;').some((k) => k === 'regex:/x/'), true);
});

test('codeOf keeps positions and line breaks', () => {
  const src = "a.b; // x\n'str' + c.d;\n";
  const code = codeOf(src);
  assert.equal(code.length, src.length);
  assert.equal(code.split('\n').length, src.split('\n').length);
});

// ---------- rename field ----------
// P0b: tools/rename-field.mjs replaces an identifier word for word in code only and reports the rest (trap and counter-test).

const TRAP = [
  'const row = db.prepare("SELECT old_state FROM printers WHERE id = ?").get(id);',
  "const label = 'old_state';",
  'db.exec(`UPDATE printers SET old_state = ? WHERE id = ${row.old_state}`);',
  'const html = `<b>old_state</b> ${row.old_state}`;',
  '// old_state stays in the comment',
  'const re = /old_state/;',
  'const o = { old_state: 1, old_statesListe: 2, meinold_state: 3, $old_state: 4 };',
  'row.old_state = o.old_state;',
  '',
].join('\n');

/**
 * The old behaviour: replace every whole word, wherever it stands.
 * @param {string} src source text
 * @param {string} from old name
 * @param {string} to new name
 * @returns {string}
 */
const blindRename = (src, from, to) => src.replace(new RegExp(`\\b${from}\\b`, 'g'), to);

/**
 * Everything the trap must keep: strings, SQL, template text, comment, regex.
 * @param {string} text source text after the rename
 * @returns {boolean}
 */
const keepsTrap = (text) => ['"SELECT old_state FROM printers', "'old_state'", 'SET old_state = ?', '<b>old_state</b>', '// old_state stays', '/old_state/']
  .every((s) => text.includes(s));

test('trap: code is renamed, strings, SQL, template text, comments and regex are reported and stay', () => {
  const r = renameInSource(TRAP, 'old_state', 'state');
  assert.ok(keepsTrap(r.text), r.text);
  assert.match(r.text, /\{ state: 1, old_statesListe: 2, meinold_state: 3, \$old_state: 4 \}/, 'word boundaries, also `$`');
  assert.match(r.text, /row\.state = o\.state;/);
  assert.match(r.text, /\$\{row\.state\}/, 'code inside ${} is renamed');
  assert.equal(r.replaced, 5);
  assert.deepEqual(r.reports.map((x) => x.kind).sort(), ['Kommentar', 'Regex', 'SQL', 'SQL', 'Template-Text', 'Zeichenkette']);
});

test('counter-test: a blind replacer breaks the trap (so the trap test above can go red)', () => {
  assert.equal(keepsTrap(blindRename(TRAP, 'old_state', 'state')), false);
  assert.equal(keepsTrap(renameInSource(TRAP, 'old_state', 'state').text), true);
});

test('a plan names files outside the list and a clash with an existing name; nothing is written by a plan', () => {
  const dir = tempDirRenameField('rename-field-');
  const listed = path.join(dir, 'a.js'), other = path.join(dir, 'b.html');
  fs.writeFileSync(listed, 'const o = { old_state: 1 };\n');
  fs.writeFileSync(other, '<p data-x="old_state">old_state</p>\n');
  const plan = renamePlan('old_state', 'state', [listed], { root: dir });
  assert.deepEqual(plan.outside, [{ file: 'b.html', count: 2 }]);
  assert.equal(fs.readFileSync(listed, 'utf8'), 'const o = { old_state: 1 };\n');
  fs.writeFileSync(listed, 'const state = 0; const o = { old_state: 1 };\n');
  assert.deepEqual(renamePlan('old_state', 'state', [listed], { root: dir }).clashes, [listed]);
});

const TOOL = path.join(import.meta.dirname, '..', '..', 'tools', 'rename-field.mjs');

/**
 * Run the command line tool.
 * @param {string[]} args arguments after the tool name
 * @returns {import('node:child_process').SpawnSyncReturns<string>}
 */
function runTool(args) {
  return spawnSync(process.execPath, [TOOL, ...args], { timeout: 300000, encoding: 'utf8' });
}

test('command line: --dry-run writes nothing, a real run writes code only, --strict says something was only reported', () => {
  const dir = tempDirRenameField('rename-field-');
  const file = path.join(dir, 'a.js');
  const base = ['old_state', 'state', '--files', file, '--root', dir];
  fs.writeFileSync(file, TRAP);
  assert.equal(runTool([...base, '--dry-run']).status, 0);
  assert.equal(fs.readFileSync(file, 'utf8'), TRAP);
  assert.equal(runTool([...base, '--strict']).status, 3);
  const after = fs.readFileSync(file, 'utf8');
  assert.ok(keepsTrap(after) && after.includes('row.state'));
  assert.equal(runTool(['x']).status, 2);
});
