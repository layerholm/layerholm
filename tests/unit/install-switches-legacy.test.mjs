// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// R32 E1a: install.sh knows the English switches --rollback, --remove, --keep-data, --yes. The German names ('--zurueck', '--entfernen',
// '--daten-behalten', '--ja') still work, the script then names the new name and records the use in <data folder>/legacy-names.tsv;
// 'Mehr › Status' (More › Status) shows the records (lib/core/legacy-use.js, legacyScriptsRead). Control check: without the conversion block the old switch stays,
// without legacy_name_note the record is missing.
// Run: node --test tests/unit/install-switches-legacy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { legacyScriptsRead } from '../../layerholm/lib/core/legacy-use.js';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';
import { BASH } from './shell-probe.helpers.mjs';

const SCRIPT = fs.readFileSync(fileURLToPath(new URL('../../layerholm/install.sh', import.meta.url)), 'utf8').split('\r\n').join('\n');
const NOTE0 = SCRIPT.indexOf('legacy_name_write() {');
const NOTE = SCRIPT.slice(NOTE0, SCRIPT.indexOf('\n}\n', SCRIPT.indexOf('legacy_name_note() {', NOTE0)) + 3);
const ALIAS = SCRIPT.slice(SCRIPT.indexOf('# Old names of package 1'), SCRIPT.indexOf('\nalias_env\n')); // alias_new reads the table legacy/aliases-p1.tsv (kind flag)
const SWITCH0 = SCRIPT.indexOf('ARGS_NEW=()');
const SWITCH = SCRIPT.slice(SWITCH0, SCRIPT.indexOf('\n', SCRIPT.indexOf('set -- "${ARGS_NEW[@]', SWITCH0)) + 1);
const OPT = { skip: !BASH && 'kein bash' };

/**
 * Run the conversion block with arguments and print what is in "$@" afterwards.
 * @param {string[]} args switches
 * @param {{ block?: string, note?: string }} [own] other block / other note function (counter-check)
 * @returns {{ out: string, data: string, tsv: string }}
 */
function run(args, { block = SWITCH, note = NOTE } = {}) {
  const data = tempDir('lh-sw-').replace(/\\/g, '/');
  const script = `set -euo pipefail\nDATA_DIR='${data}'\n${note}\n${ALIAS}\n${block}\nprintf '[%s]' "$@"\n`;
  const r = spawnSync('bash', ['-c', script, 'x', ...args], { timeout: 300000, encoding: 'utf8' });
  const file = path.join(data, 'legacy-names.tsv');
  return { out: `${r.stdout}${r.stderr}`, data, tsv: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '' };
}

// source guard: precondition only: the blocks must be found in install.sh to be cut out; the tests below run them in bash
test('Voraussetzung: Umsetz-Block und Vermerk-Funktion stehen in install.sh', () => {
  assert.ok(NOTE0 > 0 && SWITCH0 > 0 && NOTE.includes('legacy-names.tsv') && SWITCH.includes('alias_new flag'));
});

test('neue Schalter laufen ohne Hinweis und ohne Vermerk durch', OPT, () => {
  const r = run(['--remove', '--keep-data', '--yes']);
  assert.match(r.out, /^\[--remove\]\[--keep-data\]\[--yes\]$/);
  assert.equal(r.tsv, '');
});

test('alte Schalter werden auf die neuen abgebildet, mit Hinweis und Vermerk je Schalter', OPT, () => {
  const r = run(['--entfernen', '--daten-behalten', '--ja']);
  assert.match(r.out, /\[--remove\]\[--keep-data\]\[--yes\]$/);
  assert.match(r.out, /Der Schalter --entfernen ist veraltet, bitte --remove verwenden/);
  const rows = r.tsv.trim().split('\n').map((z) => z.split('\t'));
  assert.deepEqual(rows.map((z) => z.slice(1)), [['--entfernen', '--remove'], ['--daten-behalten', '--keep-data'], ['--ja', '--yes']]);
  assert.match(rows[0][0], /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  const shown = legacyScriptsRead(r.data);
  assert.deepEqual(shown.map((h) => h.old).sort(), ['--daten-behalten', '--entfernen', '--ja']);
  assert.equal(shown[0].count, 1);
});

test('--zurueck wird zu --rollback, ohne Argumente bleibt "$@" leer (set -u)', OPT, () => {
  assert.match(run(['--zurueck', '--ja']).out, /\[--rollback\]\[--yes\]$/);
  assert.match(run([]).out, /^\[\]$/);
});

test('Gegenprobe: ohne den Umsetz-Block bleibt der alte Schalter stehen, ohne Vermerk-Funktion gibt es keine Zeile', OPT, () => {
  assert.match(run(['--zurueck'], { block: 'ARGS_NEW=("$@")\nset -- "${ARGS_NEW[@]}"\n' }).out, /\[--zurueck\]$/);
  assert.equal(run(['--zurueck'], { note: 'legacy_name_note() { return 0; }' }).tsv, '');
});

test('legacyScriptsRead: zählt je alten Namen, ignoriert kaputte Zeilen, ohne Datei leer', () => {
  const dir = tempDir('lh-sw-');
  assert.deepEqual(legacyScriptsRead(dir), []);
  fs.writeFileSync(path.join(dir, 'legacy-names.tsv'), '2026-12-15T10:00:00Z\tpforte.env\tgateway.env\nkaputt\n2026-12-16T10:00:00Z\tpforte.env\tgateway.env\n\t\t\n');
  const [hit, ...rest] = legacyScriptsRead(dir);
  assert.equal(rest.length, 0);
  assert.deepEqual(hit, { old: 'pforte.env', new: 'gateway.env', count: 2, first_at: '2026-12-15T10:00:00Z', last_at: '2026-12-16T10:00:00Z' });
});

/**
 * Creates a link; without the right to do so (Windows without developer mode) it gives false.
 * @param {string} target target
 * @param {string} link Path of the link
 * @returns {boolean} succeeded
 */
function tryLink(target, link) {
  try {
    fs.symlinkSync(target, link, 'file');
    return true;
  } catch (e) {
    if (/** @type {NodeJS.ErrnoException} */ (e).code === 'EPERM') return false;
    throw e;
  }
}

/** gateway-https.sh with the old switch --trocken (a dry run that notes the old name). @param {string} data app data folder, forward slashes */
function dryRun(data) {
  const root = tempDir('lh-note-https-').replace(/\\/g, '/');
  fs.mkdirSync(`${root}/var/lib/layerholm-gateway`, { recursive: true });
  fs.writeFileSync(`${root}/var/lib/layerholm-gateway/gateway.env`, 'GATEWAY_ENABLED=1\n');
  const script = fileURLToPath(new URL('../../layerholm/gateway/gateway-https.sh', import.meta.url)).replace(/\\/g, '/');
  const r = spawnSync('bash', [script, 'guests.example.de', '--trocken'], { timeout: 300000, encoding: 'utf8', env: { ...process.env, LAYERHOLM_ROOT: root, DATA_DIR: data } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
}

test('gateway-https.sh: der Vermerk zum alten Schalter schreibt nicht durch einen Link', { skip: !BASH && 'kein bash' }, (t) => {
  const tmp = tempDir('lh-note-data-').replace(/\\/g, '/');
  const [plain, linked, target] = [`${tmp}/plain`, `${tmp}/linked`, `${tmp}/target.txt`];
  fs.mkdirSync(plain); fs.mkdirSync(linked);
  fs.writeFileSync(target, 'root-datei\n');
  dryRun(plain);
  assert.match(fs.readFileSync(`${plain}/legacy-names.tsv`, 'utf8'), /--trocken\t--dry-run/, 'without a link the note is written');
  if (!tryLink(target, `${linked}/legacy-names.tsv`)) return t.skip('Links nicht anlegbar');
  dryRun(linked);
  assert.equal(fs.readFileSync(target, 'utf8'), 'root-datei\n');
});
