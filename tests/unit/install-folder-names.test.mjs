// The folders next to the program folder are .new/.old/.previous/.failed. The install.sh of v2026.12.29 is still on machines that go back: it takes the
// version before under this name, because this program carries the file it looks for. Run: node --test tests/unit/install-folder-names.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { tempDir } from '../../tools/temp-run.mjs';
import { BASH, SCRIPT, bashText, slash, versionCreate } from './install-swap.helpers.mjs';

const ROOT = new URL('../../', import.meta.url);
const OLD_SCRIPT = execFileSync('git', ['-c', 'safe.directory=*', 'show', 'e80b91f42:layerholm/install.sh'], { timeout: 300000,
  cwd: ROOT, encoding: 'utf8' }).replace(/\r\n/g, '\n');
const opts = { skip: !BASH && 'kein bash' };
const MARK = 'shared/install-folders.txt';

/** Program folder "v2" with the previous version "v1". @param {boolean} marked false: without the file the older script looks for */
function machine(marked) {
  const tmp = tempDir('lh-fn-'), app = path.join(tmp, 'app');
  versionCreate(app, 'v2', false, false);
  versionCreate(`${app}.previous`, 'v1', false, false);
  if (!marked) for (const dir of [app, `${app}.previous`]) fs.rmSync(path.join(dir, MARK));
  return { tmp, app };
}

/** --rollback with the start check region and, for the older script, its cut to the region it needs. @param {{ tmp: string, app: string }} m @param {string} script */
function back(m, script) {
  const region = script.slice(script.indexOf('# ---- Start check and rollback'), script.indexOf('# ---- End start check'));
  const head = ['set -euo pipefail',
    `APP_DIR='${slash(m.app)}'; DATA_DIR='${slash(m.tmp)}/data'; NAME=layerholm; ENV_FILE='${slash(m.tmp)}/env'`, 'systemctl() { :; }'].join('\n');
  const env = { ...process.env, PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH, NO_PROBE: '1', PROBE_SECONDS: '1',
    STABLE_SECONDS: '0', UPDATE_LOG: path.join(m.tmp, 'update.log'), UNIT_FILE: path.join(m.tmp, 'unit.service') };
  const r = bashText(`${head}\n${region}\nhealthy() { return 0; }\nrestore_previous 9\n`, env);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return fs.readdirSync(m.tmp).filter((n) => n.startsWith('app.')).sort();
}

test('--rollback keeps the version before under .previous', opts, () => {
  assert.deepEqual(back(machine(true), SCRIPT), ['app.previous']);
});

test('the script of v2026.12.29 keeps it there too, with the file this program carries (counter-proof: without it, another name)', opts, () => {
  assert.ok(fs.existsSync(new URL(`layerholm/${MARK}`, ROOT)), 'the program carries the file');
  assert.deepEqual(back(machine(true), OLD_SCRIPT), ['app.previous']);
  assert.notDeepEqual(back(machine(false), OLD_SCRIPT), ['app.previous']);
});
