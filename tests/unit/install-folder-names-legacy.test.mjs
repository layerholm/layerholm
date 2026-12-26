// install.sh names the folders next to the program folder .new/.old/.previous/.failed. Installations made by older versions of the script still
// have the old suffixes. Here the folders are made and read by both scripts: today's and the last one with the old names (taken from the history).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { tempDir } from '../../tools/temp-run.mjs';
import { BASH, SCRIPT, bashText, slash, versionCreate } from './install-swap.helpers.mjs';
import { OLD_FOLDER_SUFFIXES as OLD } from '../legacy/german-data.mjs';

const ROOT = new URL('../../', import.meta.url);
const OLD_SCRIPT = execFileSync('git', ['-c', 'safe.directory=*', 'show', '7e45e7c1:layerholm/install.sh'], { timeout: 300000,
  cwd: ROOT, encoding: 'utf8' }).replace(/\r\n/g, '\n');
const opts = { skip: !BASH && 'kein bash' };
const MARK = 'shared/install-folders.txt';

/** The parts of one install.sh that an update and a rollback run. @param {string} script @returns {{ region: string, dirs: string, block: string }} */
function parts(script) {
  const start = script.indexOf('if [ "$SRC_DIR" != "$APP_DIR" ]; then');
  return { region: script.slice(script.indexOf('# ---- Start check and rollback'), script.indexOf('# ---- End start check')),
    dirs: script.slice(script.indexOf('data_dirs_rename() {'), script.indexOf('# ---- End rename data folders')),
    block: script.slice(start, script.indexOf('\nfi\n', start) + 4) };
}

/** A version folder. A version of today carries the marker file, an older one does not. @param {string} dir @param {string} marker @param {boolean} [today] */
function version(dir, marker, today = false) {
  versionCreate(dir, marker, false, false);
  if (!today) fs.rmSync(path.join(dir, MARK));
  fs.writeFileSync(path.join(dir, 'DRITTANBIETER.md'), marker);   // the old script copies this file under its old name
}

/** Program folder with the given installed version. @param {string} marker @returns {{ tmp: string, app: string }} */
function machine(marker) {
  const tmp = tempDir('lh-fn-'), app = path.join(tmp, 'app');
  version(app, marker);
  return { tmp, app };
}

/**
 * Run an update from a package or the rollback with one of the two scripts.
 * @param {{ tmp: string, app: string }} m
 * @param {string} script
 * @param {{ update?: string, today?: boolean, healthy?: string }} [what] update: marker of the new package (without: --rollback)
 */
function run(m, script, what = {}) {
  const src = path.join(m.tmp, `src-${what.update}`);
  if (what.update) { fs.rmSync(src, { recursive: true, force: true }); version(src, what.update, what.today); }
  const p = parts(script);
  const head = ['set -euo pipefail',
    `SRC_DIR='${slash(src)}'; APP_DIR='${slash(m.app)}'; DATA_DIR='${slash(m.tmp)}/data'; NAME=layerholm; ENV_FILE='${slash(m.tmp)}/env'`,
    'systemctl() { :; }'].join('\n');
  const call = what.update ? `${p.dirs}\n${p.block}\nafter_start 9\n` : 'restore_previous 9\n';
  const env = { ...process.env, PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH, NO_PROBE: '1', PROBE_SECONDS: '1',
    STABLE_SECONDS: '0', UPDATE_LOG: path.join(m.tmp, 'update.log'), UNIT_FILE: path.join(m.tmp, 'unit.service') };
  const r = bashText(`${head}\n${p.region}\n${what.healthy || 'healthy() { return 0; }'}\n${call}`, env);
  return { status: r.status, text: r.stdout + r.stderr };
}

/** Version in the folder next to the program folder ('' = the program folder), null without one. @param {{ app: string }} m @param {string} [suffix] */
const at = (m, suffix = '') => {
  const file = path.join(m.app + suffix, 'VERSION');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
};
/** Folders next to the program folder. @param {{ tmp: string }} m @returns {string[]} */
const next = (m) => fs.readdirSync(m.tmp).filter((n) => n.startsWith('app.')).sort();

// source guard: contract: the shipped table of old folder suffixes must equal the list this test uses to run both scripts
test('the table names the old suffix for every new one', () => {
  const rows = fs.readFileSync(new URL('layerholm/legacy/aliases-p1.tsv', ROOT), 'utf8').split(/\r?\n/).map((l) => l.split('\t')).filter((c) => c[0] === 'dir-suffix');
  assert.deepEqual(Object.fromEntries(rows.map((c) => [c[2], c[1]])), OLD);
});

test('the old script really uses the old suffixes (the history is what this file claims)', opts, () => {
  const m = machine('v1');
  const r = run(m, OLD_SCRIPT, { update: 'v2' });
  assert.equal(r.status, 0, r.text);
  assert.deepEqual(next(m), [`app${OLD['.previous']}`]);
});

test('update from an old installation, then --rollback, then forward again', opts, () => {
  const m = machine('v1');
  run(m, OLD_SCRIPT, { update: 'v2' });
  let r = run(m, SCRIPT, { update: 'v3', today: true });
  assert.equal(r.status, 0, r.text);
  assert.deepEqual([at(m), at(m, '.previous'), next(m)], ['v3', 'v2', ['app.previous']], r.text);
  r = run(m, SCRIPT);
  assert.equal(r.status, 0, r.text);
  assert.deepEqual([at(m), at(m, OLD['.previous'])], ['v2', 'v3'], 'the older version is back: its script finds v3 under the old name');
  assert.deepEqual(next(m), [`app${OLD['.previous']}`]);
  r = run(m, OLD_SCRIPT);
  assert.equal(r.status, 0, r.text);
  assert.deepEqual([at(m), at(m, OLD['.previous'])], ['v3', 'v2'], r.text);
  r = run(m, SCRIPT);
  assert.equal(r.status, 0, r.text);
  assert.deepEqual([at(m), at(m, OLD['.previous']), next(m)], ['v2', 'v3', [`app${OLD['.previous']}`]], r.text);
});

test('--rollback with nothing but the old previous-version folder', opts, () => {
  const m = machine('v2');
  version(m.app + OLD['.previous'], 'v1');
  const r = run(m, SCRIPT);
  assert.equal(r.status, 0, r.text);
  assert.deepEqual([at(m), at(m, OLD['.previous'])], ['v1', 'v2'], r.text);
});

test('between two versions of today the previous version keeps the new name', opts, () => {
  const m = { tmp: tempDir('lh-fn-'), app: '' };
  m.app = path.join(m.tmp, 'app');
  version(m.app, 'v1', true);
  run(m, SCRIPT, { update: 'v2', today: true });
  const r = run(m, SCRIPT);
  assert.equal(r.status, 0, r.text);
  assert.deepEqual([at(m), at(m, '.previous'), next(m)], ['v1', 'v2', ['app.previous']], r.text);
});

test('an update interrupted by the old script: its current version is brought back and is not lost', opts, () => {
  const m = machine('half');
  version(m.app + OLD['.old'], 'good');
  const r = run(m, SCRIPT, { update: 'v3', today: true });
  assert.equal(r.status, 0, r.text);
  assert.deepEqual([at(m), at(m, '.previous'), next(m)], ['v3', 'good', ['app.previous']], r.text);
});

test('the old script updated after an interrupted update of today: the leftover does not replace the installed version', opts, () => {
  const m = machine('v2');
  version(`${m.app}.old`, 'stale');
  version(m.app + OLD['.previous'], 'v1');
  const r = run(m, SCRIPT, { update: 'v3', today: true });
  assert.equal(r.status, 0, r.text);
  assert.deepEqual([at(m), at(m, '.previous'), at(m, '.failed')], ['v3', 'v2', 'stale'], r.text);
});

test('the new version does not start: the old one is back and its previous version is under the old name again', opts, () => {
  const m = machine('v1');
  run(m, OLD_SCRIPT, { update: 'v2' });
  const flag = slash(path.join(m.tmp, 'asked'));
  const r = run(m, SCRIPT, { update: 'v3', today: true, healthy: `healthy() { [ -f '${flag}' ] && return 0; : > '${flag}'; return 1; }` });
  assert.equal(r.status, 1, r.text);
  assert.deepEqual([at(m), at(m, OLD['.previous']), at(m, '.failed'), at(m, '.previous')], ['v2', 'v1', 'v3', null], r.text);
});
