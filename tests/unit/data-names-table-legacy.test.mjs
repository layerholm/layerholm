// german-all: allow legacy names (the table of old and new folder and file names is the test subject)
// Audit run 12, m12-9: The rule "rename the old folder if the new one is missing" exists four times (JS at start, install.sh, docker-entrypoint.sh,
// Inno Setup). The table old → new lives only in lib/core/data-names.js (OLD_FOLDERS, OLD_FILES, ENTRYPOINT_FOLDERS). This test compares
// the three other versions and the table in INSTALLATION.md with it. A rename in only one version turns red.
// Control check: change one pair in install.sh (for example "bibliothek library" → "bibliothek libray") → test "install.sh" red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { OLD_FOLDERS, OLD_FILES, ENTRYPOINT_FOLDERS } from '../../layerholm/lib/core/data-names.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { BASH } from './shell-probe.helpers.mjs';

/** Source text of a repository path. @param {string} p path from the root @returns {string} */
function source(p) { return fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n'); }
const TABLE = { ...OLD_FOLDERS, ...OLD_FILES, ...ENTRYPOINT_FOLDERS };

/**
 * Pairs old/new as sorted text, for comparing.
 * @param {[string, string][]} pairs pairs
 * @returns {string[]}
 */
function lines(pairs) { return pairs.map(([a, b]) => `${a} -> ${b}`).sort(); }

// source guard: the old-to-new folder table exists in several languages; the copy in install.sh must match data-names.js
test('install.sh: jedes data_dirs_rename-Paar steht in der Tabelle', () => {
  // The old names come from legacy/aliases-p1.tsv (kind dir): data_dirs_rename "$OLD_PRINT_DIR" printfiles looks up the old name of printfiles
  const aliases = source('layerholm/legacy/aliases-p1.tsv').split(/\r?\n/).map((l) => l.split('\t')).filter((c) => c[0] === 'dir');
  const pairs = [...source('layerholm/install.sh').matchAll(/^[ \t]*(?:if \[ -n "\$OLD_\w+" \]; then )?data_dirs_rename "\$OLD_\w+" (\S+?)(?: \|\||;)/gm)]
    .map((m) => /** @type {[string, string]} */ ([aliases.find((c) => c[2] === m[1])?.[1] ?? `(no row for ${m[1]})`, m[1]]));
  assert.ok(pairs.length >= 2, 'keine Aufrufe gefunden');
  for (const [from, to] of pairs) assert.equal(TABLE[from], to, `install.sh: ${from} → ${to} fehlt in der Tabelle`);
});

// source guard: the copy of the folder table in the Inno Setup script must match data-names.js; Inno cannot run here
test('Inno-Setup: jede RenameFile-Zeile für Datenordner steht in der Tabelle', () => {
  const pairs = [...source('tools/windows/layerholm.iss').matchAll(/RenameFile\(D \+ '\\(\S+?)', D \+ '\\(\S+?)'\)/g)].map((m) => /** @type {[string, string]} */ ([m[1], m[2]]));
  assert.ok(pairs.length >= 1, 'keine RenameFile-Zeile gefunden');
  for (const [from, to] of pairs) assert.equal(TABLE[from], to, `layerholm.iss: ${from} → ${to} fehlt in der Tabelle`);
});

// source guard: the entrypoint's one rename must match the table and it must not rename other folders on its own
test('docker-entrypoint.sh: Pforten-Ordner wird nach ENTRYPOINT_FOLDERS umbenannt; alles andere macht data-names-cli.js', () => {
  const text = source('layerholm/docker-entrypoint.sh');
  const [from, to] = Object.entries(ENTRYPOINT_FOLDERS)[0];
  // the old folder name comes from the table (kind dir), the script moves "$DATA_DIR/$old" to "$DATA_DIR/<new>"
  const lines = source('layerholm/legacy/aliases-p1.tsv').split(/\r?\n/);
  assert.ok(lines.some((l) => l === `dir\t${from}\t${to}` || l.startsWith(`dir\t${from}\t${to}\t`)), `kein dir-Eintrag ${from} → ${to}`);
  assert.match(text, new RegExp(`mv "\\$DATA_DIR/\\$old" "\\$DATA_DIR/${to}"`));
  assert.ok(!/mv "\$DATA_DIR\/(druckdateien|bibliothek|kaufbelege)/.test(text), 'der Entrypoint benennt nichts außer dem Pforten-Ordner selbst um');
  assert.match(text, /data-names-cli\.js/);
});

// source guard: the documented table is a hand copy of data-names.js
test('INSTALLATION.md: die Tabelle „Früher / Jetzt“ ist die Tabelle aus data-names.js', () => {
  const md = source('layerholm/INSTALLATION.md');
  const block = md.slice(md.indexOf('## Neue Namen der Ordner im Datenordner'), md.indexOf('## Neue Namen in der Datenbank'));
  const pairs = [...block.matchAll(/^\| `([^`]+)`[^|]*\| `([^`]+)` \|$/gm)].map((m) => /** @type {[string, string]} */ ([m[1], m[2]]));
  assert.deepEqual(lines(pairs), lines(Object.entries(TABLE)));
});

/**
 * Run data_dirs_rename from install.sh in a practice folder.
 * @param {(data: string) => void} prepare create folders
 * @returns {{ data: string, out: string, status: number|null }}
 */
function renameRun(prepare) {
  const data = tempDir('lh-inst-').replace(/\\/g, '/');
  prepare(data);
  const script = source('layerholm/install.sh');
  const start = script.indexOf('data_dirs_rename() {');
  const body = script.slice(start, script.indexOf('\n}\n', start) + 3);
  const code = `set -e\nDATA_DIR='${data}'\nNAME=layerholm\nsystemctl() { :; }\n${body}\ndata_dirs_rename druckdateien printfiles; echo "rc=$?"`;
  const r = spawnSync('bash', ['-c', code], { timeout: 300000, encoding: 'utf8' });
  return { data, out: r.stdout + r.stderr, status: r.status };
}

test('install.sh: ein neuer Ordner mit nur leeren Unterordnern weicht dem alten (wie die App)', { skip: !BASH && 'kein bash' }, () => {
  const r = renameRun((d) => {
    fs.mkdirSync(`${d}/druckdateien/Drucke`, { recursive: true }); fs.writeFileSync(`${d}/druckdateien/Drucke/a.3mf`, 'x');
    for (const n of ['Drucke', 'Warteschlange', 'Bibliothek']) fs.mkdirSync(`${d}/printfiles/${n}`, { recursive: true });
  });
  assert.match(r.out, /druckdateien heißt jetzt printfiles/, r.out);
  assert.ok(fs.existsSync(`${r.data}/printfiles/Drucke/a.3mf`));
  assert.ok(!fs.existsSync(`${r.data}/druckdateien`));
});

test('install.sh: Gegenprobe, liegt im neuen Ordner eine Datei, bleibt es bei „beide da“', { skip: !BASH && 'kein bash' }, () => {
  const r = renameRun((d) => {
    fs.mkdirSync(`${d}/druckdateien/Drucke`, { recursive: true }); fs.writeFileSync(`${d}/druckdateien/Drucke/a.3mf`, 'x');
    fs.mkdirSync(`${d}/printfiles/Drucke`, { recursive: true }); fs.writeFileSync(`${d}/printfiles/Drucke/b.3mf`, 'y');
  });
  assert.match(r.out, /WARNUNG: .* beide da/);
  assert.ok(fs.existsSync(`${r.data}/druckdateien/Drucke/a.3mf`) && fs.existsSync(`${r.data}/printfiles/Drucke/b.3mf`));
});
