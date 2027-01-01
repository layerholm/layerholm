// german-all: allow legacy names (the old data folder 'druckdateien')
// Unit test: install.sh renames no data folder any more. A print folder that is mounted under the old name, with the link v2026.12.26 to
// v2026.12.29 made to it, stays the folder of the share; both folders side by side are no longer reported at every update.
// Counter-check: without the line with "-ef" in data_dirs_prepare the first test is red.
// Usage: node --test tests/unit/   (skipped without bash)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BASH, SCRIPT, bashText, slash } from './install-swap.helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

const SKIP = { skip: !BASH && 'kein bash' };
const PREPARE = SCRIPT.slice(SCRIPT.indexOf('data_dirs_prepare() {'), SCRIPT.indexOf('# ---- End data folders'));

/** Run data_dirs_prepare on a practice data folder. @param {(data: string) => void} prepare create folders */
function folders(prepare) {
  const tmp = tempDir('lh-df-'), data = path.join(tmp, 'data'), env = path.join(tmp, 'env');
  fs.mkdirSync(data);
  prepare(data);
  fs.writeFileSync(env, `PRINTFILES_DIR=${slash(data)}/druckdateien\n`);
  const r = bashText(`set -euo pipefail\nDATA_DIR='${slash(data)}'; OLD_PRINT_DIR=druckdateien; ENV_FILE='${slash(env)}'\n`
    + `${PREPARE}\ndata_dirs_prepare\necho "PRINT=$PRINT_DIR"`, process.env);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return { data, out: r.stdout + r.stderr, env: fs.readFileSync(env, 'utf8') };
}

test('a mounted old print folder with the link of an earlier version stays the folder of the share', SKIP, () => {
  const r = folders((data) => {
    fs.mkdirSync(path.join(data, 'druckdateien'));
    fs.symlinkSync(path.join(data, 'druckdateien'), path.join(data, 'printfiles'), 'junction');
  });
  assert.match(r.out, /^PRINT=.*\/druckdateien$/m);
  assert.match(r.env, /\/druckdateien$/m);
});

test('two real folders: the new one counts, the old one is left alone without a warning', SKIP, () => {
  const r = folders((data) => {
    for (const name of ['druckdateien', 'printfiles']) { fs.mkdirSync(path.join(data, name)); fs.writeFileSync(path.join(data, name, 'a.3mf'), name); }
  });
  assert.match(r.out, /^PRINT=.*\/printfiles$/m);
  assert.doesNotMatch(r.out, /WARNUNG|beide/);
  assert.match(r.env, /\/printfiles$/m);
  assert.equal(fs.readFileSync(path.join(r.data, 'druckdateien', 'a.3mf'), 'utf8'), 'druckdateien');
});
