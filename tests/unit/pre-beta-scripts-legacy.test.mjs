// Data from before the beta: install.sh stops before it changes anything, and the container start only hands over to the app (which shows the
// notice). Both run the check of lib/core/legacy/pre-beta.js; the parts of the scripts run here with a real data folder.
// german-all: allow legacy names (the data folder of the old version keeps the old folder name of the gateway)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { tempDir } from '../../tools/temp-run.mjs';
import { SCRIPT, BASH, bashText, slash } from './install-swap.helpers.mjs';
import { environment } from './docker-entrypoint.helpers.mjs';

const APP = path.join(import.meta.dirname, '..', '..', 'layerholm');
const skip = !BASH && 'kein bash';

/** A database with one table in the given state. @param {string} dir @param {number} version PRAGMA user_version @returns {void} */
function database(dir, version) {
  const db = new DatabaseSync(path.join(dir, 'layerholm.db'));
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); PRAGMA user_version = ${version}`);
  db.close();
}

/** The block of install.sh, followed by a line that shows whether the run went on. */
function installRun(data) {
  const from = SCRIPT.indexOf('# Data from before the beta');
  const to = SCRIPT.indexOf('echo "==> Benutzer und Ordner"');
  // source guard: false hit. The block cut out here is run in bash by the test below
  assert.ok(from > 0 && to > from, 'the check stands before the first step that changes something');
  return bashText(`set -e\nSRC_DIR='${slash(APP)}'\nDATA_DIR='${slash(data)}'\n${SCRIPT.slice(from, to)}echo WENT-ON\n`);
}

test('install.sh stops on data from before the beta and goes on with current data', { skip }, () => {
  const old = tempDir('lh-pb-');
  database(old, 1);
  const stopped = installRun(old);
  assert.equal(stopped.status, 1, stopped.stdout + stopped.stderr);
  assert.match(stopped.stdout, /^FEHLER: Diese Daten stammen aus einer Version vor dem 26\.12\.2026\..*nichts verändert\./m);
  assert.doesNotMatch(stopped.stdout, /WENT-ON/);
  const current = tempDir('lh-pb-');
  database(current, 23);
  const went = installRun(current);
  assert.equal(went.status, 0, went.stdout + went.stderr);
  assert.match(went.stdout, /WENT-ON/);
});

/** The whole entrypoint with a command in place of the app; the gateway is on, so a current start would rename its old folder. */
function containerStart(version) {
  const u = environment();
  database(u.data, version);
  fs.mkdirSync(path.join(u.data, 'pforte'));
  const env = { ...process.env, PATH: [u.bin, path.dirname(process.execPath), process.env.PATH].join(path.delimiter), DATA_DIR: slash(u.data),
    PRINTFILES_DIR: slash(path.join(u.data, 'printfiles')), GATEWAY_ENABLED: '1', GATEWAY_PROG: slash(path.join(APP, 'gateway')), GATEWAY_ONLY: '',
    NODE_OPTIONS: '', OPTIONS_JSON: slash(path.join(u.tmp, 'options.json')), SUPERVISOR_TOKEN: '' };
  const r = spawnSync('bash', [slash(path.join(APP, 'docker-entrypoint.sh')), 'echo', 'APP-STARTED'], { encoding: 'utf8', env, timeout: 120000 });
  return { out: r.stdout + r.stderr, folders: fs.readdirSync(u.data).sort() };
}

test('the container start leaves data from before the beta as it is and hands over to the app', { skip }, () => {
  const old = containerStart(1);
  assert.match(old.out, /APP-STARTED/, old.out);
  assert.deepEqual(old.folders, ['layerholm.db', 'pforte']);
  const current = containerStart(23);
  assert.ok(current.folders.includes('gateway'), `counter-case: a current start does rename: ${current.folders} ${current.out}`);
});

// source guard: the Windows setup cannot be built here (no Inno Setup): the source is checked, the setup itself is built and tried by hand.
test('the Windows setup checks the data before it touches the program folder and carries the check along', () => {
  const iss = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'tools', 'windows', 'layerholm.iss'), 'utf8');
  const prepare = iss.slice(iss.indexOf('function PrepareToInstall'));
  assert.match(prepare, /Result := CheckDataAge\(\);\s*if Result = '' then Result := CheckProgramFolder/);
  assert.match(iss, /Source: "\{#Stage\}\\app\\lib\\core\\legacy\\pre-beta\.js"; DestName: "pre-beta\.mjs"; Flags: dontcopy/);
  assert.match(iss, /ExtractTemporaryFile\('pre-beta\.mjs'\)/);
  assert.doesNotMatch(fs.readFileSync(path.join(APP, 'lib', 'core', 'legacy', 'pre-beta.js'), 'utf8'), /^import .* from '\.\.?\//m,
    'the setup runs the file alone: it may only need Node');
});
