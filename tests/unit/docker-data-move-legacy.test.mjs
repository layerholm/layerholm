// german-all: allow legacy names (old folder names of the Docker data move: the test checks that the old folders are moved and not created again)
// PRINTFILES_DIR with the old folder name under Docker: it follows to printfiles once v2026.12.26 to v2026.12.29 renamed the folder, so the entrypoint
// does not create the old folder again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { onlyEmptyDirs } from '../../layerholm/lib/core/data-names.js';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';
import { BASH } from './shell-probe.helpers.mjs';

const ENTRY = path.resolve(import.meta.dirname, '../../layerholm/docker-entrypoint.sh');
const TEXT = fs.readFileSync(ENTRY, 'utf8').replace(/\r\n/g, '\n');
const SECTION = TEXT.slice(TEXT.indexOf('# ---- Move data folders ----'), TEXT.indexOf('# ---- End move data folders ----'));
// The section calls legacy_old (table lookup); the helper block of the entrypoint comes first, as it does in the real script.
const LEGACY = TEXT.slice(TEXT.indexOf('# ---- Old names of folders'), TEXT.indexOf('# ---- End old names ----'));
/** Path with forward slashes (for bash). @param {string} p Path @returns {string} */
function slash(p) { return p.replace(/\\/g, '/'); }

/** Data folder of a Docker user as v2026.12.29 leaves it. @returns {string} */
function renamedData() {
  const d = tempDir('lh-move-');
  fs.mkdirSync(path.join(d, 'printfiles', 'Drucke'), { recursive: true });
  fs.writeFileSync(path.join(d, 'printfiles', 'Drucke', 'part.3mf'), 'x');
  return d;
}

test('Folder with only empty subfolders counts as empty, a file does not', () => {
  const d = tempDir('lh-empty-');
  fs.mkdirSync(path.join(d, 'a', 'Drucke'), { recursive: true });
  fs.mkdirSync(path.join(d, 'a', 'Warteschlange'));
  assert.equal(onlyEmptyDirs(path.join(d, 'a')), true);
  fs.writeFileSync(path.join(d, 'a', 'Drucke', 'x.txt'), 'x');
  assert.equal(onlyEmptyDirs(path.join(d, 'a')), false);
  assert.equal(onlyEmptyDirs(path.join(d, 'does-not-exist')), false);
});

/**
 * The steps of the entrypoint: move, then create folders.
 * @param {string} d Data folder
 * @param {boolean} doMove false = the old state without moving
 * @param {Record<string,string>} [env] additional environment
 * @returns {import('node:child_process').SpawnSyncReturns<string>}
 */
function entryRun(d, doMove, env = {}) {
  const script = `set -e\nDATA_DIR='${slash(d)}'\n${LEGACY}\n${SECTION}\n${doMove ? 'data_dir_move' : ''}\n`
    + 'mkdir -p "$DATA_DIR" "$PRINTFILES_DIR" "$DATA_DIR/backups"\nmkdir -p "$PRINTFILES_DIR/Drucke" "$PRINTFILES_DIR/Warteschlange" "$PRINTFILES_DIR/Bibliothek"\n'
    + 'echo "PF=$PRINTFILES_DIR"\n';
  const full = { ...process.env, PATH: [path.dirname(process.execPath), process.env.PATH].join(path.delimiter), NODE_OPTIONS: '',
    PRINTFILES_DIR: `${slash(d)}/printfiles`, ...env };
  return spawnSync('bash', ['-c', script, slash(ENTRY)], { encoding: 'utf8', env: full, timeout: 300000 });
}

test('Docker: an old value PRINTFILES_DIR=…/druckdateien points to printfiles after the move', { skip: !BASH && 'no bash' }, () => {
  const d = renamedData();
  const r = entryRun(d, true, { PRINTFILES_DIR: `${slash(d)}/druckdateien` });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /PF=.*\/printfiles\n/);
  assert.ok(!fs.existsSync(path.join(d, 'druckdateien')), 'the old folder was not created again');
  assert.ok(fs.existsSync(path.join(d, 'printfiles', 'Drucke', 'part.3mf')));
  // source guard: order of steps in the root branch of the entrypoint; entryRun above uses its own order and root branches need a container
  assert.match(TEXT, /data_dir_move\n(?:(?!.*mkdir).*\n)*?\s+mkdir -p "\$DATA_DIR" "\$PRINTFILES_DIR"/, 'the entrypoint follows before the first mkdir');
});
