// Self test for code-check.mjs: measures the trap file code-check-trap.txt and compares name, start line, length and
// depth of every function with the expected values; plus rating, factory limit, JSDoc content, style rules and the extra rules
// (silent catch, magic numbers, duplicate places, state).
// Call: node tools/code-check-test.mjs  (return code 1 on a deviation)
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filesCollect, unknownFolder, analyze, split, rate, checkExceptions, checkStyle, styleLevel, jsdocDefects } from './code-check.mjs';
import { checkAll, goalsLine } from './code-check.mjs';
import { MAX_FACTORY, MAX_FACTORY_FLOW, MAX_CHARS } from './code-check.mjs';
import { silenceCatches, replacementCatches, bareFindingKeys, magicNumbers, duplicates, stateCompare, stateLower, DUPLICATE_TOKEN } from './code-rules-extra.mjs';
import { FACTORY_NEW, FACTORY_LARGE, FACTORY_TARGET, MAX_FILE } from './code-rules-extra.mjs';

// [name, start line, length, depth] in the order of the opening brace
const EXPECTED = [
  ['template', 1, 8, 0],
  ['(anonymous)', 5, 1, 0],
  ['check', 9, 12, 3],
  ['withComments', 23, 1, 0],
  ['outer', 24, 9, 0],
  ['list.forEach-callback', 25, 7, 1],
  ['x.children.map-callback', 27, 3, 3],
  ['load', 34, 3, 1],
  ['name', 37, 1, 0],
  ['field', 38, 1, 0],
  ['method', 40, 1, 0],
  ['quoted', 40, 1, 0],
  ['own', 40, 1, 0],
  ['arrow', 40, 1, 0],
  ['choice', 41, 6, 2],
  ['chain', 47, 3, 2],
  ["app.get('/api/x')-callback", 50, 1, 0],
  ['createThing', 51, 26, 0],
  ['inner', 74, 1, 0],
  ['longTemplate', 77, 26, 0],
  ['divided', 103, 1, 0],
];

/**
 * Read the trap source: valid, deliberately tangled JavaScript (template literals with brackets, regex, comments,
 * classes, factory, functions that are too long). It lies next to the tool as .txt so the check over all files does not measure it as code.
 * @returns {string}
 */
function trapRead() {
  return fs.readFileSync(new URL('./code-check-trap.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
}

/**
 * Compare the measured functions with EXPECTED.
 * @param {{ name: string, line: number, length: number, depth: number }[]} actual
 * @returns {string[]} deviations
 */
function compare(actual) {
  const error = [];
  const show = (f) => JSON.stringify([f.name, f.line, f.length, f.depth]);
  if (actual.length !== EXPECTED.length) error.push(`Number of functions: ${actual.length} instead of ${EXPECTED.length}`);
  EXPECTED.forEach(([name, line, length, depth], i) => {
    const f = actual[i];
    const fits = f && f.name === name && f.line === line && f.length === length && f.depth === depth;
    if (!fits) error.push(`No. ${i + 1}: expected ${JSON.stringify([name, line, length, depth])}, measured ${f ? show(f) : '–'}`);
  });
  return error;
}

/**
 * Rating of the trap: exceptions need reason and remedy, a factory is recognized, open violations are right.
 * @param {any[]} actual measured functions
 * @returns {string[]}
 */
function checkRating(actual) {
  const error = [];
  const out = checkExceptions([{ file: 'trap.js', function: 'longTemplate', reason: 'HTML template', remedy: 'Split the template into parts' },
    { file: 'trap.js', function: 'check', reason: '', remedy: 'x' },
    { file: 'trap.js', function: 'check', reason: 'without remedy' }]);
  if (out.validEntries.length !== 1 || out.error.length !== 2) error.push('An exception without reason or without remedy was not rejected');
  const v = rate('trap.js', actual, out.validEntries);
  const free = Object.fromEntries(v.map((e) => [e.name, e.exempt]));
  if (free.createThing !== 'factory function') error.push(`createThing not recognized as a factory: ${free.createThing}`);
  if (free.longTemplate !== 'Exception: HTML template') error.push(`Exception longTemplate does not apply: ${free.longTemplate}`);
  const notExempt = v.filter((e) => !e.exempt).map((e) => e.name).sort().join(',');
  if (notExempt !== 'check,x.children.map-callback') error.push(`open violations: ${notExempt}`);
  return error;
}

/**
 * A factory above MAX_FACTORY lines counts (rule "factory"), below it does not; create... with own flow is no factory.
 * @returns {string[]}
 */
function checkFactoryLimit() {
  const error = [];
  const large = rate('f.js', [{ name: 'createLarge', line: 1, length: MAX_FACTORY + 1, depth: 0 }]);
  if (!large.length || large[0].exempt || !large[0].rules.includes('factory')) error.push(`Factory > ${MAX_FACTORY} not reported: ${JSON.stringify(large)}`);
  const small = rate('f.js', [{ name: 'createSmall', line: 1, length: MAX_FACTORY, depth: 0 }]);
  if (small.some((v) => !v.exempt)) error.push('Factory with exactly MAX_FACTORY lines reported wrongly');
  const out = checkExceptions([{ file: 'f.js', function: 'createLarge', rule: 'factory', reason: 'g', remedy: 'a' }]);
  if (rate('f.js', [{ name: 'createLarge', line: 1, length: 500, depth: 0 }], out.validEntries)[0].exempt === null) error.push('Exception with rule "factory" does not apply');
  const flow = rate('f.js', [{ name: 'createFlow', line: 1, length: 40, depth: 1, flow: MAX_FACTORY_FLOW + 1 }]);
  if (!flow.length || flow[0].exempt || !flow[0].rules.includes('length')) error.push(`create... with own flow rated as a factory: ${JSON.stringify(flow)}`);
  const measured = analyze('function createReal() {\n  const a = () => {\n    if (x) return 1;\n    return 2;\n  };\n  if (y) a();\n  return { a };\n}');
  const real = measured.functions.find((f) => f.name === 'createReal');
  if (!real || real.flow !== 1) error.push(`own flow counted wrongly (inner functions do not count): ${real && real.flow}`);
  return error;
}

/**
 * JSDoc with content: description sentence before the tags, one tag per line.
 * @returns {string[]}
 */
function checkDocs() {
  const error = [];
  const cases = [
    [['/**', ' * Does something.', ' * @param {number} a number', ' */'], []],
    [['/** Short and good. */'], []],
    [['/**', ' * @param {number} a', ' * @returns {number}', ' */'], ['JSDoc without a description sentence']],
    // one-line: several tags allowed; without a sentence only for short, not exported helpers (concept of 01.12., stage 2)
    [['/** @param {number} a @returns {number} */'], ['JSDoc without a description sentence']],
    [['/** @param {number} a @returns {number} */'], [], { short: true }],
    [['/** Calculates. @param {number} a @returns {number} */'], []],
    [['/**', ' * Calculates.', ' * @param {number} a Zahl @returns {number}', ' */'], ['JSDoc with several tags in one line']],
    [['/**', ' * @param {number} a', ' */'], ['JSDoc without a description sentence'], { short: true }],
    [['/**', ' * With {@link x} in the text.', ' * @returns {void}', ' */'], []],
  ];
  for (const [block, expected, kind] of /** @type {[string[], string[], { short?: boolean }?][]} */ (cases)) {
    const actual = jsdocDefects(block, kind);
    if (actual.join('|') !== expected.join('|')) error.push(`JSDoc ${JSON.stringify(block)}: ${actual.join('|') || '–'} instead of ${expected.join('|') || '–'}`);
  }
  return error;
}

// JSDoc duty (also methods and properties, audit run 8 J8-01), one-liners as a measured value, line length
const STYLE_PROBE = [
  '/**', ' * With docs', ' */', 'function withDocs() {', '  return 1;', '}',
  'function withoutDocs() {', '  return 2;', '}',
  'const short = (a) => a + 1;',
  'const arrowWithout = (a) => {', '  return a;', '};',
  '/** one line */', 'const arrowWith = async (a) => {', '  return a;', '};',
  'const multilineNoBody = (a) =>', '  a * 2;',
  `const long = '${'x'.repeat(MAX_CHARS)}';`,
  'const obj = {', '  method(a) {', '    return a;', '  },', '  own: (b) => b,', '};',
  'class K {', '  /** Fetches. */', '  fetch() {', '    return 1;', '  }', '}',
  'res.write = (x) => {', '  return x;', '};',
  'list.map((x) => {', '  return x;', '});',
].join('\n');

/**
 * Style rules on STYLE_PROBE: which lines are reported as jsdoc, oneliner or chars; levels per folder.
 * @returns {string[]}
 */
function checkStyleRules() {
  const error = [];
  const { functions: features } = analyze(STYLE_PROBE);
  const actual = checkStyle('lib/probe.js', STYLE_PROBE, features).map((v) => `${v.kind}:${v.line}`).join(',');
  const expected = 'jsdoc:7,oneliner:10,jsdoc:11,jsdoc:18,chars:20,jsdoc:22,jsdoc:33'; // own: (b) => b without a body is not measured (limit)
  if (actual !== expected) error.push(`Style check: ${actual} instead of ${expected}`);
  if (styleLevel('lib/a.js', 'jsdoc') !== 'error' || styleLevel('server.js', 'chars') !== 'error') error.push('Server side not strict');
  if (styleLevel('public/a.js', 'jsdoc') !== 'error' || styleLevel('tools/a.mjs', 'catch') !== 'error') error.push('public/ or tools/ not strict');
  if (styleLevel('tests/a.mjs', 'jsdoc') !== 'error' || styleLevel('tests/a.mjs', 'chars') !== 'state') error.push('tests/: JSDoc error, line length state');
  if (styleLevel('lib/a.js', 'oneliner') !== 'state') error.push('One-liners without JSDoc count against the state');
  return error;
}

/**
 * Silent catch: an empty block or a callback that does nothing is allowed only with a comment on the same line.
 * @returns {string[]}
 */
function checkSilenceCatches() {
  const probe = ['try { a(); } catch {}', 'try { a(); } catch (e) { }', 'try { a(); } catch { /* never mind: preview only */ }',
    'p.catch(() => {});', 'p.catch(() => null); // preview is an extra', 'p.catch((e) => undefined);', 'p.catch(fail);',
    'try { a(); } catch (e) { log(e); }', 'try { a(); } catch (e) {', '}', "fetch('https://x.example').catch(() => {});",
    'try { a(); } catch (e) { // reason', '}'].join('\n');
  const actual = silenceCatches('lib/x.js', probe).map((v) => v.line).join(',');
  // J9-09: 9 = empty block over two lines, 11 = "//" only in the address; 12 with a reason stays allowed
  return actual === '1,2,4,6,9,11' ? [] : [`silent catch: lines ${actual} instead of 1,2,4,6,9,11`];
}

/**
 * Magic numbers: 0/1/2, HTTP status in a typical place and the value of a CAPITAL constant do not count, but only the value
 * of the capital name: in line 7 the 42 of "factor" stays a magic number (J9-09), the 9 in the object of TABLE does not.
 * @returns {string[]}
 */
function checkMagic() {
  const src = ['const MAX_PARTS = 50;', 'if (n > 50) x = 0;', 'send(res, 404, {});', 'if (status === 503) y = 2;', 'wait(1500);', 'const a = [1, 2, 3];',
    'const LIMIT = 5, factor = 42;', 'const TABLE = { a: 9, b: [3, 4] }, c = 7;'].join('\n');
  const actual = magicNumbers(split(src), src.split('\n')).join(',');
  return actual === '2,5,6,7,8' ? [] : [`Magic numbers in lines ${actual} instead of 2,5,6,7,8`];
}

/**
 * catch with a fixed replacement value without a comment (J9-09): counts as 'replacement' against the state; with a reason on the line it does not.
 * @returns {string[]}
 */
function checkReplacement() {
  const probe = ['try { a(); } catch { return null; }', "try { a(); } catch (e) { return ''; }", 'p.catch(() => false);', 'p.catch(() => []);',
    'p.catch((e) => ({}));', 'try { a(); } catch { return null; } // missing = empty', 'p.catch(() => 0); /* reason */', 'p.catch((e) => report(e));',
    'try { a(); } catch (e) { log(e); return null; }'].join('\n');
  const actual = replacementCatches('lib/x.js', probe).map((v) => v.line).join(',');
  const error = actual === '1,2,3,4,5' ? [] : [`Replacement catch: lines ${actual} instead of 1,2,3,4,5`];
  if (styleLevel('lib/a.js', 'replacement') !== 'state') error.push('Replacement catch does not count against the state');
  return error;
}

/**
 * Finding key without a reason (R15): a key alone or with two words is noticed, one with a reason in the same comment is not;
 * character ranges in patterns and keys in strings do not count; a reason over several //-lines counts.
 * @returns {string[]}
 */
function checkFindingKeys() {
  const probe = ['// A2-705', 'a();', '// see bt11-3 short', 'b();', '// The broker checks the certificate itself because ffmpeg does not do it (A2-705)', 'c();',
    '// The reason is in this line and goes', '// on in the next one up to the key F9b-04', 'd();', "const s = 'K6-8'; const r = /[a-z0-9]/;",
    'e(); // J8-06', '/** Rounds to the cent because the invoice would be wrong otherwise (K6-8) */', 'f();'].join('\n');
  const actual = bareFindingKeys('lib/x.js', probe).map((v) => v.line).join(',');
  const error = actual === '1,3,11' ? [] : [`Finding key without a reason: lines ${actual} instead of 1,3,11`];
  if (styleLevel('lib/a.js', 'finding') !== 'state') error.push('Finding key without a reason does not count against the state');
  return error;
}

/**
 * A single file outside the project: return 2 with a note instead of a silent 0 (J9-09).
 * @returns {string[]}
 */
function checkForeignFile() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-foreign-')), file = path.join(folder, 'x.js');
  fs.writeFileSync(file, 'try { a(); } catch {}\n');
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./code-check.mjs', import.meta.url)), file], { encoding: 'utf8' });
  fs.rmSync(folder, { recursive: true, force: true });
  return r.status === 2 && /Not in the project/.test(r.stderr) ? [] : [`foreign file: return ${r.status} ${r.stderr.trim()}`];
}

/**
 * Duplicate places: the same token sequence of DUPLICATE_TOKEN or more in two files counts in both, a shorter one does not.
 * @returns {string[]}
 */
function checkDuplicates() {
  const block = Array.from({ length: DUPLICATE_TOKEN / 7 + 2 }, (_, i) => `total += values[${i}] * factor;`).join('\n');
  const short = 'total += values[0] * factor;';
  const d = duplicates([{ file: 'a.js', toks: split(block) }, { file: 'b.js', toks: split(`x();\n${block}`) }, { file: 'c.js', toks: split(short) }]);
  const error = [];
  if (!(d.lines.get('a.js') > 0 && d.lines.get('b.js') > 0)) error.push(`Copy not recognized: ${JSON.stringify([...d.lines])}`);
  if (d.lines.get('c.js') !== 0) error.push('short excerpt counted as a copy wrongly');
  if (d.pairs.length !== 1) error.push(`Examples per file pair not combined: ${d.pairs.length}`);
  return error;
}

/**
 * State: per measure the sum counts (moving into a new file is allowed, growing is not); a new big factory is an error
 * and never gets into the state; lowering works only without a rise.
 * @returns {string[]}
 */
function checkState() {
  const state = { files: { 'lib/a.js': { magic: 5, oneliner: 2 } }, factories: { 'lib/a.js#createOld': 200 } };
  const error = [];
  // moved: a.js hands 3 magic numbers to new.js, the sum stays 5; one one-liner less; factory shorter
  const moved = { files: { 'lib/a.js': { magic: 2, oneliner: 1 }, 'lib/new.js': { magic: 3 } }, factories: { 'lib/a.js#createOld': 190 } };
  const v1 = stateCompare(moved, state);
  if (v1.risen.length || v1.fallen.length !== 2) error.push(`Moving: ${JSON.stringify(v1)}`);
  const fresh = stateLower(moved, state, false);
  if (!fresh || fresh.files['lib/new.js'].magic !== 3 || fresh.factories['lib/a.js#createOld'] !== 190) error.push(`Lowering after moving: ${JSON.stringify(fresh)}`);
  // grown: one magic number more in total, new big factory
  const grown = { files: { 'lib/a.js': { magic: 5, oneliner: 2 }, 'lib/new.js': { magic: 1 } }, factories: { 'lib/new.js#createNew': FACTORY_NEW + 1 } };
  const v2 = stateCompare(grown, state);
  if (v2.risen.length !== 2 || !/lib\/new\.js 0→1/.test(v2.risen[0])) error.push(`Growing: ${v2.risen.join(' | ')}`);
  if (stateLower(grown, state, false) !== null) error.push('Lowering allowed despite a rise');
  return error;
}

/** Step of the lengths in the test (lines). */
const STEP = 50;

/**
 * Write a probe file with n lines into a folder.
 * @param {string} folder
 * @param {string} name
 * @param {number} n lines
 * @returns {{ file: string, full: string }}
 */
function lineFile(folder, name, n) {
  const p = path.join(folder, name);
  fs.writeFileSync(p, '// line\n'.repeat(n));
  return { file: `lib/${name}`, full: p };
}

/**
 * Measurement of the file length (R22): exactly MAX_FILE lines are allowed, one more is in the measure "long".
 * @returns {string[]}
 */
function checkFileLengthMeasure() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-long-'));
  const actual = checkAll([lineFile(folder, 'exact.js', MAX_FILE), lineFile(folder, 'one-more.js', MAX_FILE + 1)], []).state;
  fs.rmSync(folder, { recursive: true, force: true });
  return Object.keys(actual.long || {}).join() === 'lib/one-more.js' ? [] : [`File length: ${JSON.stringify(actual.long)} instead of only one-more.js`];
}

/**
 * Length limit per file (R22) against the state: a long file in the state must not grow, a new long file is an error,
 * shortening can be fixed, growing prevents fixing.
 * @returns {string[]}
 */
function checkFileLength() {
  const error = checkFileLengthMeasure();
  const old = MAX_FILE + 2 * STEP, longer = (n) => ({ files: {}, factories: {}, long: { 'lib/old.js': n } });
  const state = longer(old);
  const grown = stateCompare(longer(old + 1), state);
  if (grown.risen.length !== 1 || !/file 1201 lines > 1200 \(state\)/.test(grown.risen[0])) error.push(`File in the state has grown: ${grown.risen}`);
  const added = stateCompare({ files: {}, factories: {}, long: { 'lib/old.js': old, 'lib/new.js': MAX_FILE + 1 } }, state);
  if (added.risen.length !== 1 || !/lib\/new\.js: file 1101 lines > 1100/.test(added.risen[0])) error.push(`new long file: ${added.risen}`);
  const same = stateCompare(longer(old), state);
  if (same.risen.length || same.fallen.length) error.push('unchanged long file reported wrongly');
  const lower = stateLower(longer(old - STEP), state, false);
  if (!lower || lower.long?.['lib/old.js'] !== old - STEP) error.push(`Shortening not fixed: ${JSON.stringify(lower)}`);
  const gone = stateLower({ files: {}, factories: {}, long: {} }, state, false);
  if (!gone || Object.keys(gone.long || {}).length) error.push('File below the limit stays in the state');
  if (stateLower(longer(old + 2 * STEP), state, false) !== null) error.push('Lowering allowed despite a longer file');
  return error;
}

/**
 * Goal line in the report (R23): number of factories above 150 and above 250 lines with the goal, plus the long files.
 * @returns {string[]}
 */
function checkGoals() {
  const OVER = 3;
  const many = Object.fromEntries(Array.from({ length: FACTORY_TARGET + OVER }, (_, i) => [`lib/f.js#createF${i}`, i < 2 ? FACTORY_LARGE + 1 : FACTORY_NEW + 1]));
  const error = [];
  const line = goalsLine({ factories: many, long: { 'lib/a.js': MAX_FILE + OVER } });
  if (!line.includes(`factories > ${FACTORY_NEW} lines ${FACTORY_TARGET + OVER} (goal ${FACTORY_TARGET}, still ${OVER} above)`)) error.push(`Goal line: ${line}`);
  if (!line.includes(`of them > ${FACTORY_LARGE} lines 2`) || !line.includes(`files > ${MAX_FILE} lines 1`)) error.push(`Goal line numbers: ${line}`);
  if (!goalsLine({ factories: {}, long: {} }).includes('reached')) error.push('Counterproof: goal reported as not reached');
  return error;
}

/**
 * Unknown folders are reported instead of silently falling to "off" (R2); all folders of the real file list are known, the gateway is in it.
 * @returns {string[]}
 */
function checkUnknownFolder() {
  const error = [];
  const real = filesCollect().map((d) => d.file);
  if (unknownFolder(real).length) error.push(`Folder without rules: ${unknownFolder(real)}`);
  if (!real.some((n) => n.startsWith('gateway/lib/'))) error.push('The gateway is missing in the file list');
  if (styleLevel('gateway/lib/a.js', 'jsdoc') !== 'error') error.push('Gateway not strict');
  const probe = unknownFolder(['lib/a.js', 'server.js', 'gateway/lib/b.js', 'layerholm/gateway/lib/c.js', 'guest/lib/d.js']);
  if (probe.join(',') !== 'guest,layerholm') error.push(`Counterproof unknown folders: ${probe}`);
  return error;
}

const { functions, error: measurementError } = analyze(trapRead());
const errors = [...measurementError.map((m) => `Measurement error: ${m}`), ...compare(functions), ...checkRating(functions),
  ...checkFactoryLimit(), ...checkStyleRules(), ...checkDocs(), ...checkSilenceCatches(), ...checkMagic(), ...checkReplacement(), ...checkFindingKeys(),
  ...checkForeignFile(), ...checkDuplicates(), ...checkState(), ...checkFileLength(), ...checkGoals(), ...checkUnknownFolder()];
if (errors.length) {
  errors.forEach((f) => console.error(`ERROR ${f}`));
  process.exitCode = 1;
} else console.log(`Self test passed: ${functions.length} functions recognized, measured and rated correctly; extra rules checked.`);
