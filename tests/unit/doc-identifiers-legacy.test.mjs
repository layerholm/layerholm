// german-all: allow legacy names (the control tests feed the check with names of the old code and of the old architecture document)
// Identifiers named in backticks in the developer docs exist in the code (m12d2-1, f12d2-3). CONTRIBUTING.md promises "all file and function names
// in the docs appear in the code"; doc-links.test.mjs checks only file names and links.
// What counts: camelCase, UPPER_SNAKE and lower_snake words in backticks (with or without a trailing "()"). The search covers every tracked
// code, script and data file outside docs/.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DOCS = ['docs/architecture.md', 'docs/checklists.md', 'docs/code-rules.md', 'docs/tests-and-checks.md', 'docs/operations-and-packages.md',
  'docs/decisions.md', 'docs/glossary.md', 'CONTRIBUTING.md'];
const CODE_FILE = /\.(js|mjs|sh|tsv|json|html|css|ya?ml|ps1|py|iss|cmd)$/;
/** Names that are deliberately not in the code, each with the reason. */
const EXCEPTIONS = new Map([
  ['gastKontenPflegen', 'listed under "Removed" in architecture.md: the removed function, kept so a search for it finds the decision'],
  ['z_pos', 'field of the Klipper status report of a third-party printer, quoted in architecture.md, not our code'],
  ['LAYERHOLM_NAME', 'placeholder in checklists.md for "LAYERHOLM_ plus the name of the new variable"'],
]);

/**
 * Identifier-like words in backticks of a Markdown text.
 * @param {string} text Markdown
 * @returns {string[]} unique names (camelCase, UPPER_SNAKE, lower_snake)
 */
export function identifiersIn(text) {
  const names = new Set();
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    const word = m[1].trim().replace(/\(\)$/, '');
    if (!/^[A-Za-z_$][\w$]*$/.test(word)) continue;
    const camel = /^[a-z][a-z0-9]*[A-Z]/.test(word) || /^[A-Z][a-z0-9]+[A-Z]/.test(word);
    const upper = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(word);
    const snake = /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(word);
    if (camel || upper || snake) names.add(word);
  }
  return [...names];
}

/**
 * Names from a doc that do not appear as a whole word in the code.
 * @param {string} text Markdown
 * @param {string} corpus all code text
 * @param {Map<string, string>} [allowed] names that may be missing
 * @returns {string[]}
 */
export function unknownIdentifiers(text, corpus, allowed = EXCEPTIONS) {
  return identifiersIn(text).filter((name) => !allowed.has(name) && !new RegExp(`(^|[^\\w$])${name.replace(/\$/g, '\\$')}($|[^\\w$])`).test(corpus));
}

/**
 * Text of all tracked code files outside docs/ (not this test: its sample names would always be found).
 * @returns {string|null} null without a git clone
 */
function codeCorpus() {
  let listed;
  try {
    listed = execFileSync('git', ['-c', 'safe.directory=*', 'ls-files'], { timeout: 300000, cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { return null; /* copy without .git: the caller skips */ }
  const files = listed.split('\n')
    .filter((f) => CODE_FILE.test(f) && !f.startsWith('docs/') && f !== 'tests/unit/doc-identifiers-legacy.test.mjs');
  return files.filter((f) => fs.existsSync(path.join(ROOT, f))).map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
}

// source guard: names in the developer docs must exist in the code; documents and code are the subject
test('m12d2-1: every identifier in backticks in the developer docs exists in the code', (t) => {
  const corpus = codeCorpus();
  if (corpus === null) return t.skip('no git clone (copy without .git): the file list is missing');
  for (const rel of DOCS) {
    const unknown = unknownIdentifiers(fs.readFileSync(path.join(ROOT, rel), 'utf8'), corpus);
    assert.deepEqual(unknown, [], `${rel}: not in the code (renamed? then fix the doc): ${unknown.join(', ')}`);
  }
});

test('m12d2-1 control: names that are gone (the ten from the finding) are found, existing ones and exceptions are not', () => {
  const doc = '`PFORTE_ORDNER` `APP_DATENBANKEN` `guestAllowed()` `fuerGast` `tabellenAnlegen` `datenschutzText` `gsOffen` `regEsc`'
    + ' `viewerAllowed` `GATEWAY_FOLDER` `gastKontenPflegen`';
  const corpus = 'const GATEWAY_FOLDER = 1; function viewerAllowed() {}';
  assert.deepEqual(unknownIdentifiers(doc, corpus),
    ['PFORTE_ORDNER', 'APP_DATENBANKEN', 'guestAllowed', 'fuerGast', 'tabellenAnlegen', 'datenschutzText', 'gsOffen', 'regEsc']);
  assert.deepEqual(unknownIdentifiers('`viewerAllowedX`', corpus), ['viewerAllowedX'], 'whole words only');
  assert.deepEqual(identifiersIn('`a/b.js` `plain` `Foo` `x_y` `ABC` `doThing()`'), ['x_y', 'doThing']);
});

// Needs no old commit: the same names as in the old architecture document, checked against the code of this clone (the historic run below needs the history).
// source guard: counter-check of the guard above against the real code of this clone
test('m12d2-1 control: the names of the old architecture document are unknown to the real code', (t) => {
  const corpus = codeCorpus();
  if (corpus === null) return t.skip('no git clone (copy without .git): the file list is missing');
  const gone = ['PFORTE_ORDNER', 'APP_DATENBANKEN', 'guestAllowed', 'fuerGast', 'regEsc'];
  const doc = [...gone, 'viewerAllowed', 'GATEWAY_FOLDER'].map((n) => `\`${n}\``).join(' ');
  assert.deepEqual(unknownIdentifiers(doc, corpus), gone, 'exactly the removed names, not the existing viewerAllowed and GATEWAY_FOLDER');
});

// source guard: counter-check of the guard above on the old document from history
test('m12d2-1 control: architecture.md before the fix (commit 56548954) fails this check', (t) => {
  let old = '';
  const show = spawnSync('git', ['-c', 'safe.directory=*', 'show', '56548954:docs/architektur.md'], { timeout: 300000, cwd: ROOT, encoding: 'utf8' });
  if (show.status === 0) old = show.stdout;
  if (!old) return t.skip('commit 56548954 not in this clone');
  const unknown = unknownIdentifiers(old, codeCorpus());
  for (const name of ['PFORTE_ORDNER', 'APP_DATENBANKEN', 'guestAllowed', 'fuerGast', 'regEsc']) assert.ok(unknown.includes(name), name);
});
