// Guards over files of the repository

import test from 'node:test';
import assert from 'node:assert/strict';
import { ambiguousIn, compare, namesOf, readState, ruleFor, scan } from '../../tools/ambiguous-names.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { notIgnored } from './gitignore-probe.mjs';

// ---------- ambiguous names ----------
// R26: identifiers with a double meaning (tools/ambiguous-names.mjs, inventory in tools/ambiguous-names-state.json).
// Two traps: partial words that only look like it (rollback, scroll, strings, comments), and additions that clarify the name (userRole, spoolRoll).

test('R26: bare „role“, „roll“ und „workshop“ werden gemeldet, eindeutige Formen nicht (Gegenprobe)', () => {
  for (const n of ['role', 'roles', 'ROLE', 'checkRole', 'rollWeight', 'workshop', 'stockWorkshop', 'WORKSHOP_DEFAULT']) assert.ok(ruleFor(n), n);
  const clear = ['userRole', 'USER_ROLE', 'guestRole', 'spoolRole', 'outletRole', 'powerRoleLabeler', 'spool', 'workbench', 'tablet', 'createWorkbench'];
  for (const n of clear) assert.equal(ruleFor(n), null, n);
});

test('R26 Falle 1: Wörter, die nur so aussehen, sind kein Treffer', () => {
  const src = "// role und workshop im Kommentar\nconst text = 'role workshop roll';\nfunction rollback() { return scrollTop + enrolled + controller; }\n";
  assert.deepEqual(ambiguousIn(src), []);
});

test('R26 Falle 2: Parameter und Zerlegung zählen, Schlüssel einer Zerlegung nicht', () => {
  const src = 'function a(role) { return role; }\nconst b = (x, { role: userRole }) => x;\nconst c = workshop => workshop;\n';
  assert.deepEqual(ambiguousIn(src).map((h) => h.name).sort(), ['role', 'workshop']);
  assert.ok(namesOf(src).includes('userRole'), 'die Umbenennung userRole ist ein Name');
});

test('R26: neue Namen sind rot, vorhandene nicht, verschwundene werden gemeldet', () => {
  assert.deepEqual(compare(['a.js: role', 'b.js: workshop'], ['a.js: role']), { added: ['b.js: workshop'], removed: [] });
  assert.deepEqual(compare([], ['a.js: role']), { added: [], removed: ['a.js: role'] });
});

test('R26: im Projekt gibt es keinen mehrdeutigen Namen außerhalb des Bestands', () => {
  const { added } = compare([...scan().keys()], readState());
  assert.deepEqual(added, [], 'neu mehrdeutig: Liste mit node tools/ambiguous-names.mjs --liste, eindeutige Form nehmen');
});

// ---------- file headers ----------
// j11-11: file headers of the gate files stay short (rule in docs/code-rules.md §7: about 6 lines, here at most 7).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HEAD_MAX = 7;

/** Count the lines of the comment header at the start of the file. @param {string} file @returns {number} */
function headLines(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const end = lines.findIndex((z) => !z.startsWith('//'));
  return end < 0 ? lines.length : end;
}

test('Dateiköpfe von App-Teil und Pforte sind höchstens 7 Zeilen lang', () => {
  const files = [
    ...fs.readdirSync(path.join(ROOT, 'layerholm', 'lib')).filter((n) => n === 'invitations.js').map((n) => path.join(ROOT, 'layerholm', 'lib', n)),
    ...fs.readdirSync(path.join(ROOT, 'layerholm', 'gateway', 'lib')).filter((n) => n.endsWith('.js')).map((n) => path.join(ROOT, 'layerholm', 'gateway', 'lib', n)),
  ];
  assert.ok(files.length > 50);
  const toolong = files.filter((d) => headLines(d) > HEAD_MAX).map((d) => `${path.relative(ROOT, d)} (${headLines(d)})`);
  assert.deepEqual(toolong, []);
});

// ---------- fixtures captured ----------
// Every file that a test reads from tests/fixtures/ must be tracked by git. Otherwise the test runs green in the working folder
// and fails in a fresh clone (R12 Linux: ha-backup.db was never in the repository because of `*.db` in the .gitignore).

const FIX = path.join(ROOT, 'tests', 'fixtures');

/**
 * Files tracked by git under a path; null if git is not usable (e.g. release package without .git).
 * @param {string} root working folder
 * @param {string} path relative path
 * @returns {Set<string>|null}
 */
function captured(root, relPath) {
  const r = spawnSync('git', ['-c', 'safe.directory=*', 'ls-files', '--', relPath], { timeout: 300000, cwd: root, encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() ? new Set(r.stdout.split('\n').filter(Boolean)) : null;
}

/**
 * All files under a folder, relative to the root, with slashes.
 * @param {string} folder
 * @returns {string[]}
 */
function files(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(folder, e.name);
    return e.isDirectory() ? files(p) : [path.relative(ROOT, p).split(path.sep).join('/')];
  });
}

/**
 * Names that a test reads from the fixtures with `path.join(FIX, '<name>')`, plus the packages from expected.json.
 * @returns {string[]}
 */
function usedNames() {
  const sources = ['tests/state-old-restore-legacy-test.mjs', 'tests/unit/format-ids.test.mjs'];
  const names = sources.flatMap((q) => [...fs.readFileSync(path.join(ROOT, q), 'utf8').matchAll(/FIX, '([^']+)'/g)].map((m) => m[1]));
  const expected = JSON.parse(fs.readFileSync(path.join(FIX, 'old-state', 'expected.json'), 'utf8'));
  return [...names, ...expected.files].map((n) => `tests/fixtures/old-state/${n}`);
}

/**
 * Which paths are missing from the set of tracked files?
 * @param {Set<string>} git
 * @param {string[]} paths
 * @returns {string[]}
 */
function missing(git, paths) {
  return paths.filter((p) => !git.has(p));
}

test('alle Dateien in tests/fixtures sind von git erfasst', (t) => {
  const git = captured(ROOT, 'tests/fixtures');
  if (!git) return t.skip('git nicht benutzbar');
  assert.deepEqual(missing(git, files(FIX)), [], 'Fixture-Datei liegt nur im Arbeitsordner (vermutlich von .gitignore verschluckt)');
});

// source guard: reads other tests and expected.json to learn which fixtures they need; those files must be tracked by git
test('jede Datei, auf die ein Test per FIX verweist, ist von git erfasst und vorhanden', (t) => {
  const git = captured(ROOT, 'tests/fixtures');
  if (!git) return t.skip('git nicht benutzbar');
  const names = usedNames();
  assert.ok(names.includes('tests/fixtures/old-state/ha-backup.db'), 'Verweise werden gelesen');
  assert.deepEqual(missing(git, names), []);
});

test('Gegenprobe: eine Datei, die git nicht kennt, wird gemeldet', () => {
  assert.deepEqual(missing(new Set(['a']), ['a', 'b']), ['b']);
});

// ---------- gitignore secrets ----------
// The .gitignore must cover keys and runtime data of the guest gateway (audit run 10, round 2: j2d2-1, c2d2-06).
// Anyone who runs `npm start` in the gateway folder creates gateway/data/sync-key.json in the repository tree; `git add -A` would otherwise pick up the
// signing key. The test asks git itself (check-ignore); if git is not usable, it checks the text of the file.

/** Files that never belong in the repository. */
const SECRET = [
  'layerholm/gateway/data/sync-key.json', 'layerholm/gateway/data/gateway.env', 'layerholm/gateway/data/gateway.db', 'layerholm/gateway/data/gateway.db-wal',
  'layerholm/data/gateway-capsule.key', 'layerholm/data/sync-key.json', 'sync-key.json', 'gateway.env', '.env',
];

// source guard: git judges the text (git check-ignore in a practice repository), the search does not see into the helper
test('.gitignore deckt Schlüssel und Laufzeitdaten der Pforte ab', (t) => {
  const text = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  const unprotected = notIgnored(text, SECRET);
  if (unprotected === null) return t.skip('git nicht benutzbar');
  assert.deepEqual(unprotected, []);
});

// source guard: git judges the text (git check-ignore in a practice repository), the search does not see into the helper
test('Gegenprobe: die alte .gitignore ohne Pforte-Zeilen ließ die Schlüsseldatei durch', (t) => {
  const old = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split('\n')
    .filter((z) => !/gateway|sync-key/.test(z)).join('\n');
  const unprotected = notIgnored(old, SECRET);
  if (unprotected === null) return t.skip('git nicht benutzbar');
  assert.ok(unprotected.includes('layerholm/gateway/data/sync-key.json') && unprotected.includes('layerholm/gateway/data/gateway.env'), String(unprotected));
});
