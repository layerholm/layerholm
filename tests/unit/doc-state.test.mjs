// R11: The docs name no counts that go stale, and the table of environment variables matches the code:
// every variable the code reads is in the docs, and every variable of the table exists in the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFiles } from '../../tools/doc-links.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** Number before "Tests" and similar words, in German and English docs. */
const COUNT_RULE = /(?<![§\d.])\b(?:\d{2,}|\d{1,3}(?: \d{3})+)\s+(?:Testskripte|Unit-Tests|Tests|Prüfungen|test scripts|unit tests|tests|checks)\b/;
/** System variables that the code reads without belonging to Layerholm */
const SYSTEM = new Set(['PATH', 'HOME', 'LOCALAPPDATA', 'APPDATA', 'TMPDIR', 'TEMP', 'TMP', 'USERPROFILE', 'NODE_OPTIONS', 'PROGRAMFILES', 'SYSTEMROOT', 'USER']);

/**
 * Read a file of the project.
 * @param {string} rel Path relative to the project
 * @returns {string}
 */
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
}

/**
 * Text files of the program and the tools (without docs and test data).
 * @returns {string[]}
 */
function codeFiles() {
  return listFiles(ROOT).filter((f) => /\.(js|mjs|sh|ps1|iss|py|cmd|yml|yaml|service)$/.test(f)
    && /^(layerholm|tools|homeassistant)\//.test(f) && !/\/(vendor|data)\//.test(f));
}

/**
 * Variables that the code reads: `process.env.X`, `env.X`, `env['X']`, `environment('X')` (LAYERHOLM_X is read) and the column "neu" of the table.
 * @param {(rel: string) => string} get text reader
 * @param {string[]} files
 * @returns {Set<string>}
 */
export function variablesRead(get, files) {
  const names = new Set();
  for (const f of files) {
    const text = get(f);
    for (const m of text.matchAll(/\b(?:process\.)?env\.([A-Z][A-Z0-9_]{2,})\b/g)) names.add(m[1]);
    for (const m of text.matchAll(/\benv\[\s*['"]([A-Z][A-Z0-9_]{2,})['"]\s*\]/g)) names.add(m[1]);
    for (const m of text.matchAll(/\benvironment\('([A-Z][A-Z0-9_]+)'/g)) names.add(`LAYERHOLM_${m[1]}`);
    // programs.js names its variable as a field value (variable: 'LAYERHOLM_FFMPEG'), not as an env access (f12d3-9)
    for (const m of text.matchAll(/\bvariable:\s*'([A-Z][A-Z0-9_]{2,})'/g)) names.add(m[1]);
  }
  for (const line of get('layerholm/shared/legacy-env.tsv').split('\n')) if (line && !line.startsWith('#')) names.add(line.split('\t')[1]);
  return names;
}

/**
 * All names in CAPITAL LETTERS that stand between backticks in the docs.
 * @param {(rel: string) => string} get
 * @param {string[]} docs
 * @returns {Set<string>}
 */
export function variablesDocumented(get, docs) {
  const names = new Set();
  for (const f of docs) for (const m of get(f).matchAll(/`([A-Z][A-Z0-9_]{2,})(?:=[^`]*)?`/g)) names.add(m[1]);
  return names;
}

/**
 * Names from the first column of the table "Umgebungsvariablen" in docs/tests-and-checks.md.
 * @param {string} text Content of the file
 * @returns {Set<string>}
 */
export function variablesTable(text) {
  const start = text.indexOf('Environment variables (');
  const part = text.slice(start, text.indexOf('\n## 3.', start));
  const names = new Set();
  for (const line of part.split('\n').filter((l) => l.startsWith('|'))) {
    for (const m of (line.split('|')[1] || '').matchAll(/`([A-Z][A-Z0-9_]{2,})(?:=[^`]*)?`/g)) names.add(m[1]);
  }
  return names;
}

/**
 * Does the name occur in the code (whole, or with LAYERHOLM_ as a short form in environment('...'))?
 * @param {string} name
 * @param {string} all entire source text
 * @returns {boolean}
 */
function inCode(name, all) {
  return all.includes(name) || (name.startsWith('LAYERHOLM_') && all.includes(`'${name.slice('LAYERHOLM_'.length)}'`));
}

const DOCS = [...listFiles(ROOT).filter((f) => /^docs\/[^/]+\.md$/.test(f)), 'layerholm/INSTALLATION.md', 'layerholm/OPERATION.md', 'layerholm/LEGACY-NAMES.md'];

test('R11: jede Umgebungsvariable, die der Code liest, steht in der Doku', () => {
  const read_ = variablesRead(read, codeFiles());
  assert.ok(read_.size > 40, `Variablen im Code: ${read_.size}`);
  const documented = variablesDocumented(read, DOCS);
  const missing = [...read_].filter((n) => !SYSTEM.has(n) && !documented.has(n));
  assert.deepEqual(missing, [], 'fehlt in der Doku (docs/tests-and-checks.md §2 oder layerholm/OPERATION.md)');
});

// source guard: every variable in the documented table must still occur in the code; the table and the code are the subject
test('R11: jede Variable der Tabelle in docs/tests-and-checks.md gibt es im Code', () => {
  const table = variablesTable(read('docs/tests-and-checks.md'));
  assert.ok(table.size > 40, `Variablen in der Tabelle: ${table.size}`);
  const all = codeFiles().map(read).join('\n') + listFiles(ROOT).filter((f) => /^tests\//.test(f) && /\.mjs$/.test(f)).map(read).join('\n');
  assert.deepEqual([...table].filter((n) => !SYSTEM.has(n) && !inCode(n, all)), [], 'steht in der Tabelle, aber nicht im Code (veraltet?)');
});

test('R11 Gegenprobe: eine nur im Code genannte und eine nur in der Tabelle genannte Variable fallen auf', () => {
  const files = { 'a.js': 'const x = process.env.NEW_IN_CODE; const y = environment(\'SHORT\');', 'layerholm/shared/legacy-env.tsv': '# x\nALT\tNEW_VIA_TABLE\tapp\n' };
  const got = variablesRead((f) => files[f], ['a.js']);
  assert.deepEqual([...got].sort(), ['LAYERHOLM_SHORT', 'NEW_IN_CODE', 'NEW_VIA_TABLE']);
  const doc = variablesDocumented(() => 'Text `NEW_IN_CODE` und `LAYERHOLM_SHORT=1`', ['x.md']);
  assert.deepEqual([...got].filter((n) => !doc.has(n)), ['NEW_VIA_TABLE']);
  const table = variablesTable('Environment variables (x):\n\n| Variable | Vorgabe |\n|---|---|\n| `OLD_NAME`, `PORT` | 1 |\n\n## 3. Weiter');
  assert.deepEqual([...table], ['OLD_NAME', 'PORT']);
  assert.equal(inCode('OLD_NAME', 'nur PORT'), false);
  assert.equal(inCode('LAYERHOLM_SHORT', "environment('SHORT')"), true);
});

// source guard: wording rule for the developer docs: no counts and no date that go stale
test('R11: die Doku nennt keine Stückzahlen von Tests und kein Datum an der Tabelle der Variablen', () => {
  const dev = /^docs\/(architecture|tests-and-checks|checklists|code-rules|glossary|operations-and-packages|decisions)\.md$/;
  const files = ['CONTRIBUTING.md', 'CLAUDE.md', ...listFiles(ROOT).filter((f) => dev.test(f))];
  const found = [];
  for (const f of files) {
    for (const m of read(f).matchAll(new RegExp(COUNT_RULE, 'g'))) found.push(`${f}: „${m[0]}“`);
  }
  assert.deepEqual(found, [], 'Zahlen veralten: beschreibe die Menge ohne Zahl oder erzeuge sie (node tools/check.mjs zeigt sie)');
  assert.doesNotMatch(read('docs/tests-and-checks.md'), /Environment variables \([^)]*Stand \d\d\.\d\d\.\d{4}/);
});

test('R11 Gegenprobe: die Zahlenregel erkennt „132 Testskripte“', () => {
  assert.match('es sind 132 Testskripte und 235 Unit-Tests', COUNT_RULE);
  assert.match('there are 132 test scripts', COUNT_RULE);
  assert.doesNotMatch('Schritt 4 Tests, 12. Tests, §4 Tests', COUNT_RULE);
});
