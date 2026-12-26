// Tests leave nothing in the system temp folder (tools/temp-run.mjs). A folder of this test plays the system temp; example scripts run
// through the real runners:
//   1. tests/all.mjs with a green, a red, a crashing and a hanging script (time limit): nothing stays
//   2. tools/check.mjs -> tests/all.mjs: one run folder for both
//   3. a script started on its own, with a database it never closes
//   4. an aborted runner: SIGINT/SIGTERM clean up at once (Linux/macOS); after a hard kill the next start removes the old folder
//   5. the sweep removes only old run folders of dead processes and never follows a link
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { NO_PID, ok, skip, waitUntil, tempDir, TESTS } from './helpers.mjs';
import { RUN_VARIABLE, sweepStale } from '../tools/temp-run.mjs';
import { pidTreeKill } from '../tools/process-tree.mjs';

const ROOT = path.resolve(TESTS, '..');
const DAY_MS = 24 * 60 * 60 * 1000;
const GONE_MS = 30000, LIMIT_S = 15;
const system = tempDir('lh-tc-sys-'), scripts = tempDir('lh-tc-scripts-'), notes = tempDir('lh-tc-notes-');
const NOTE = path.join(notes, 'run-folder.txt');

const HEAD = `import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { tempDir } from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'tools', 'temp-run.mjs')).href)};
const own = tempDir('lh-example-');
fs.writeFileSync(path.join(own, 'file'), 'x');
fs.mkdtempSync(path.join(os.tmpdir(), 'forgotten-'));
globalThis.db = new DatabaseSync(path.join(own, 'open.db'));
db.exec('CREATE TABLE t (a)');
fs.writeFileSync(${JSON.stringify(NOTE)}, process.env.LAYERHOLM_RUN_TEMP);
`;
/** The server lives longer than its script, on purpose */
const LIVES = 'setTimeout(() => {}, 60000)'; // only an upper limit of its life
// a server that outlives its script for a moment and holds the folder (its working folder), ends through tests/parent-watch.mjs
const SERVER = `spawn(process.execPath, ['--import', ${JSON.stringify(pathToFileURL(path.join(TESTS, 'parent-watch.mjs')).href)}, '-e', ${JSON.stringify(LIVES)}],
  { cwd: own, detached: true, stdio: 'ignore', env: { ...process.env, LAYERHOLM_PARENT_PID: String(process.pid) } }).unref();
`;
const EXAMPLES = {
  'green-test.mjs': `${SERVER}console.log('OK  green');`,
  'red-test.mjs': `${SERVER}console.log('FEHLER  red'); process.exit(1);`,
  'crash-test.mjs': `throw new Error('crash');`,
  'hang-test.mjs': `${SERVER}console.log('OK  hangs'); setInterval(() => {}, 1000);`,
};
for (const [name, body] of Object.entries(EXAMPLES)) fs.writeFileSync(path.join(scripts, name), HEAD + body);

/** Environment of a run that does not know the folder of this run: `system` is its system temp. */
function fresh(extra = {}) {
  const env = { ...process.env, TEMP: system, TMP: system, TMPDIR: system, LAYERHOLM_TEST_SCRIPTS_DIR: scripts, ...extra };
  delete env[RUN_VARIABLE];
  delete env.NODE_OPTIONS; // the runner under test sets its own
  delete env.LAYERHOLM_PARENT_PID;
  return env;
}

/** Run a script of the repository with node and wait for it. */
const node = (args, extra) => spawnSync(process.execPath, args, { cwd: ROOT, env: fresh(extra), encoding: 'utf8', timeout: 300000 });
/**
 * What lies in the fake system temp.
 * @returns {string[]}
 */
function left() { return fs.readdirSync(system); }

/**
 * The fake system temp becomes empty (the detached helper may need a moment).
 * @param {string} what part of the test
 * @returns {Promise<void>}
 */
async function emptyCheck(what) {
  const empty = await waitUntil(() => !left().length, GONE_MS, 200);
  ok(empty, `${what}: nothing stays in the system temp ${left().join(', ')}`);
}

/** 1. and 2.: the runners. */
async function runners() {
  const all = node(['tests/all.mjs', 'green', 'red', 'crash', 'hang'], { LAYERHOLM_TEST_TIMEOUT_S: String(LIMIT_S) });
  ok(all.status === 1 && /green +green-test/.test(all.stdout) && /RED +red-test/.test(all.stdout) && /RED +crash-test/.test(all.stdout)
    && Number((/RED +hang-test\.mjs .*?([\d.]+) s/.exec(all.stdout) || [])[1]) >= LIMIT_S, `all.mjs: one green, three red, one of them by the time limit ${all.status}`);
  const folder = fs.readFileSync(NOTE, 'utf8');
  ok(path.dirname(folder) === system && /^lh-run-\d+-\w{6}$/.test(path.basename(folder)), `all.mjs: the scripts work in one run folder (${path.basename(folder)})`);
  await emptyCheck('all.mjs with green, red, crash and time limit');
  const chain = node(['tools/check.mjs', '--only', 'tests:green+red']);
  const name = path.basename(fs.readFileSync(NOTE, 'utf8'));
  ok(chain.status === 1 && name.startsWith(`lh-run-${chain.pid}-`), `check.mjs -> all.mjs: the run folder of check.mjs is used (${name}, pid ${chain.pid})`);
  await emptyCheck('check.mjs with a red test');
}

/** 3.: a script on its own. */
async function alone() {
  const r = node([path.join(scripts, 'green-test.mjs')]);
  ok(r.status === 0 && fs.readFileSync(NOTE, 'utf8').startsWith(path.join(system, 'lh-run-')), `script on its own: green, own run folder ${r.stderr.slice(0, 200)}`);
  await emptyCheck('script on its own with an open database and a running server');
}

/**
 * Start tests/all.mjs with the hanging example and wait until it runs.
 * @returns {Promise<{ runner: import('node:child_process').ChildProcess, ended: Promise<unknown> }>}
 */
async function hangingRunner() {
  fs.writeFileSync(NOTE, '');
  const runner = spawn(process.execPath, ['tests/all.mjs', 'hang'], { cwd: ROOT, env: fresh(), stdio: 'ignore' });
  const ended = new Promise((r) => runner.once('exit', r));
  ok(await waitUntil(() => fs.readFileSync(NOTE, 'utf8') !== '', GONE_MS), 'abort: the hanging script runs');
  return { runner, ended };
}

/** 4.: aborted runners. */
async function aborted() {
  for (const signal of /** @type {NodeJS.Signals[]} */ (['SIGINT', 'SIGTERM'])) {
    if (process.platform === 'win32') { skip(`${signal}: Windows has no signal that a test can send (Ctrl+C in the window runs the same handler)`); continue; }
    const { runner, ended } = await hangingRunner();
    runner.kill(signal);
    await ended;
    await emptyCheck(`runner ended by ${signal}`);
  }
  const { runner, ended } = await hangingRunner();
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(runner.pid), '/F'], { timeout: 300000, stdio: 'ignore' });
  else runner.kill('SIGKILL');
  await ended;
  const rest = left();
  ok(rest.length === 1 && rest[0].startsWith(`lh-run-${runner.pid}-`), `killed hard: the run folder stays (${rest.join(', ')})`);
  await new Promise((r) => setTimeout(r, 4000)); // parent-watch ends the script and its server
  const old = new Date(Date.now() - 2 * DAY_MS);
  fs.utimesSync(path.join(system, rest[0] || '.'), old, old);
  node(['tests/all.mjs', 'green']);
  await emptyCheck('the next start removes the folder of the killed run');
}

/** 5.: what the sweep leaves alone. */
function sweep() {
  const base = tempDir('lh-tc-sweep-'), target = tempDir('lh-tc-target-');
  fs.writeFileSync(path.join(target, 'keep'), 'x');
  const dead = NO_PID;
  const old = new Date(Date.now() - 2 * DAY_MS);
  /** An old (or the given age) folder below base. */
  const make = (name, age = old) => { const d = path.join(base, name); fs.mkdirSync(d); fs.utimesSync(d, age, age); return d; };
  const stale = path.join(base, `lh-run-${dead}-aaaaaa`);
  fs.mkdirSync(stale);
  fs.symlinkSync(target, path.join(stale, 'link'), 'junction');
  fs.utimesSync(stale, old, old);
  const keep = [make(`lh-run-${dead}-bbbbbb`, new Date()), make(`lh-run-${process.pid}-cccccc`), make('lh-run-notes'), make('lh-test-dddddd')];
  const link = path.join(base, `lh-run-${dead}-eeeeee`);
  fs.symlinkSync(target, link, 'junction');
  const removed = sweepStale(base);
  ok(removed.length === 1 && removed[0] === stale && !fs.existsSync(stale), `sweep: only the old folder of a dead process is removed ${removed.length}`);
  ok(keep.every((d) => fs.existsSync(d)), 'sweep: a young folder, a running process and other names stay');
  ok(fs.lstatSync(link).isSymbolicLink() && fs.existsSync(path.join(target, 'keep')), 'sweep: links are not followed, the target is untouched');
}

try {
  await runners();
  await alone();
  await aborted();
  sweep();
} catch (e) {
  ok(false, `error: ${/** @type {Error} */ (e).stack}`);
} finally {
  for (const name of left()) pidTreeKill(Number((/^lh-run-(\d+)-/.exec(name) || [])[1] || 0));
}
