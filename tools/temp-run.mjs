// Temporary files of the tests and of the check chain (tools/check.mjs, tests/all.mjs): nothing stays in the system temp folder.
//   runTempBegin()   one folder "lh-run-<pid>-xxxxxx" per run; TEMP, TMP and TMPDIR of this process and of every child point to it, and it is
//                    removed when this process ends. A nested call (check.mjs starts all.mjs) finds LAYERHOLM_RUN_TEMP and reuses the folder.
//   tempDir(prefix)  a new folder below the run folder, removed when this process ends; a script started on its own gets its own run folder.
//   sweepStale()     removes run folders of aborted runs: older than one hour and the process in the name is gone. Edge processes that still
//                    hold such a folder are ended first.
//   edgeWatch(dir)   ends the Edge of a profile folder when this process is gone, even after a hard kill (model: tests/parent-watch.mjs).
//   runWatch()       for a runner (check.mjs, all.mjs), Windows only: when it is gone (done, Ctrl+C or killed hard), every process that still
//                    names its run folder in the command line ends, with everything below it. Why: an Edge helper or a Git Bash script
//                    (update-helper.sh) leaves the process tree, so ending the tree misses it. The random folder name belongs to this run
//                    alone, so no foreign process is ever hit.
// Only folders with this name are ever removed by a sweep. Links and junctions are removed as links, never followed.
// What still is locked when the process ends (an open database, a server that is just ending) is removed by a small detached process
// (`node tools/temp-run.mjs --reap <folder>`), which retries for one minute.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
/** Environment variable that names the run folder for child processes. */
export const RUN_VARIABLE = 'LAYERHOLM_RUN_TEMP';
const RUN_NAME = /^lh-run-(\d+)-[A-Za-z0-9]{6}$/;
// short: a run that still works has a living process in its name and is never swept, whatever the age
const STALE_MS = 60 * 60 * 1000;
const WATCH_MS = 2000;
const RETRIES = 5, RETRY_MS = 100;
const REAP_TRIES = 60, REAP_PAUSE_MS = 1000;
const WRITABLE = 0o700;
const SIGNAL_EXIT = 128; // shell convention: 128 + signal number
const EDGE_QUERY_MS = 60000;
// below EDGE_QUERY_MS: on a busy machine a stopped Edge stays listed for many seconds and keeps its files open
const SWEEP_SECONDS = 40, SWEEP_PAUSE_MS = 500;
/** Folders that tempDir() created in this process */
const created = new Set();

/**
 * Does the process still exist? (EPERM means: it exists, but belongs to someone else.)
 * @param {number} pid process id
 * @returns {boolean}
 */
function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return /** @type {NodeJS.ErrnoException} */ (e).code === 'EPERM'; }
}

/**
 * Make every folder below (and including) dir writable again, without following links.
 * @param {string} dir folder
 * @returns {void}
 */
function makeWritable(dir) {
  try {
    if (!fs.lstatSync(dir).isDirectory()) return;
    fs.chmodSync(dir, WRITABLE);
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) makeWritable(path.join(dir, e.name));
  } catch { /* gone or not ours: the removal reports it */ }
}

/**
 * Remove a folder with everything in it. Never throws.
 * @param {string} dir folder
 * @returns {boolean} true = it is gone
 */
export function removeTree(dir) {
  const options = { recursive: true, force: true, maxRetries: RETRIES, retryDelay: RETRY_MS };
  try { fs.rmSync(dir, options); } catch {
    makeWritable(dir); // read-only folder, or a file still in use
    try { fs.rmSync(dir, options); } catch { /* still in use: the caller sees that the folder is there */ }
  }
  return !fs.existsSync(dir);
}

/**
 * Leave a folder to a detached process that removes it after this one has ended.
 * @param {string} dir folder
 * @returns {void}
 */
function reapLater(dir) {
  helperStart(['--reap', dir]);
}

/**
 * End every msedge.exe or chrome.exe whose command line holds the text. Windows only, never throws.
 * @param {string} name run folder name, or "run folder\profile folder" (letters, digits, "-", "_" and "\" only)
 * @returns {void}
 */
export function endEdgeNamed(name) {
  if (process.platform !== 'win32') return;
  sweep(`$p = @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe' or Name='chrome.exe'" | Where-Object { $_.CommandLine -like '*${name}*' }); `);
}

/**
 * Run a PowerShell sweep: look, end what is found, wait until it is gone (a process just stopped still locks its files), and look again.
 * One look is not enough: a process that is being ended can start further ones between the look and its end. Looked again until none is
 * left (or SWEEP_SECONDS are over), not a fixed number of times: the looks can follow faster than a process goes away.
 * @param {string} find PowerShell that puts the processes to end into $p
 * @returns {void}
 */
function sweep(find) {
  const script = `$end = (Get-Date).AddSeconds(${SWEEP_SECONDS}); while ((Get-Date) -lt $end) { ${find}if (-not $p) { break }; `
    + '$p | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; '
    + `Wait-Process -Id $p.ProcessId -Timeout 20 -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds ${SWEEP_PAUSE_MS} }`;
  try { spawnSync('powershell', ['-NoProfile', '-Command', script], { stdio: 'ignore', windowsHide: true, timeout: EDGE_QUERY_MS }); } catch { /* best effort */ }
}

/**
 * End every test process whose command line names the run folder, and everything below it. Windows only, never throws.
 * A child counts only when it is younger than its parent: Windows reuses process ids.
 * @param {string} name run folder name (letters, digits and "-" only)
 * @returns {void}
 */
function endRunProcesses(name) {
  sweep('$all = @(Get-CimInstance Win32_Process); '
    + `$p = @($all | Where-Object { $_.ProcessId -ne $PID -and $_.Name -match '^(node|bash|sh|msedge|chrome)\\.exe$' `
    + `-and $_.CommandLine -like '*${name}*' -and $_.CommandLine -notlike '*temp-run.mjs*' }); `
    + 'for ($i = 0; $i -lt $p.Count; $i++) { $top = $p[$i]; $p += @($all | Where-Object { $_.ParentProcessId -eq $top.ProcessId '
    + '-and $_.CreationDate -ge $top.CreationDate -and $p.ProcessId -notcontains $_.ProcessId }) }; ');
}

/**
 * Edge helpers can outlive their test: end every msedge.exe whose command line names the run folder.
 * @param {string} dir run folder
 * @returns {void}
 */
function endEdgeBelow(dir) {
  if (RUN_NAME.test(path.basename(dir))) endEdgeNamed(path.basename(dir));
}

/**
 * The text that names one profile folder in a command line, or '' when the folder is not below a run folder.
 * @param {string} profile profile folder
 * @returns {string}
 */
function profileName(profile) {
  const run = path.basename(path.dirname(profile)), own = path.basename(profile);
  return RUN_NAME.test(run) && /^[\w-]+$/.test(own) ? `${run}\\${own}` : '';
}

/**
 * Environment of a detached helper: it has to outlive its parent, so no parent watch, and it gets the system temp back: the run folder is
 * removed while the helper still works, and PowerShell would create a missing TEMP folder again.
 * @returns {NodeJS.ProcessEnv}
 */
function helperEnv() {
  const env = { ...process.env, NODE_OPTIONS: '' };
  delete env.LAYERHOLM_PARENT_PID;
  const run = env[RUN_VARIABLE];
  if (run) for (const name of ['TEMP', 'TMP', 'TMPDIR']) env[name] = path.dirname(run);
  delete env[RUN_VARIABLE];
  return env;
}

/**
 * Start a detached node process of this file.
 * @param {string[]} args arguments
 * @returns {void}
 */
function helperStart(args) {
  spawn(process.execPath, [SELF, ...args], { detached: true, stdio: 'ignore', windowsHide: true, env: helperEnv(), cwd: path.dirname(SELF) }).unref();
}

/**
 * Watch the Edge of a profile folder: it ends when this process is gone. The watcher is started through a short-lived launcher, so that
 * ending the process tree of this process does not end the watcher with it. Windows only; folders outside a run folder are ignored.
 * @param {string} profile profile folder (below a run folder)
 * @returns {void}
 */
export function edgeWatch(profile) {
  if (process.platform === 'win32' && profileName(profile)) helperStart(['--watch-launch', String(process.pid), profile]);
}

/**
 * Watch the run folder of this process: see runWatch() in the header. A nested runner leaves it to the one that owns the folder.
 * @param {string} dir run folder, as runTempBegin() returned it
 * @returns {void}
 */
export function runWatch(dir) {
  if (process.platform === 'win32' && RUN_NAME.exec(path.basename(dir))?.[1] === String(process.pid)) {
    helperStart(['--watch-launch', String(process.pid), dir]);
  }
}

/**
 * The watcher of a run: waits for the end of the runner, then ends what is left of it. The folder is left to runEnd() and sweepStale().
 * @param {number} owner process id of the runner
 * @param {string} dir run folder
 * @returns {Promise<void>}
 */
async function watchRun(owner, dir) {
  if (!(owner > 0)) return;
  while (alive(owner)) await new Promise((r) => setTimeout(r, WATCH_MS)); // the runner is another process: asking is the only way
  endRunProcesses(path.basename(dir));
}

/**
 * The watcher: until the profile folder is gone, or the owner is gone and its Edge has been ended.
 * @param {number} owner process id of the test
 * @param {string} profile profile folder
 * @returns {Promise<void>}
 */
async function watch(owner, profile) {
  const name = profileName(profile);
  if (!name || !(owner > 0)) return;
  while (alive(owner)) {
    if (!fs.existsSync(profile)) return;
    await new Promise((r) => setTimeout(r, WATCH_MS));
  }
  endEdgeNamed(name);
}

/**
 * Remove the run folder of this process at its end.
 * @param {string} dir run folder
 * @returns {void}
 */
function runEnd(dir) {
  if (removeTree(dir)) return;
  endEdgeBelow(dir);
  if (!removeTree(dir)) reapLater(dir);
}

/**
 * Ctrl+C and SIGTERM end the process through process.exit(), so that the cleanup runs, unless someone else handles the signal.
 * @returns {void}
 */
function exitOnSignal() {
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
    process.once(name, () => { if (!process.listenerCount(name)) process.exit(SIGNAL_EXIT + (os.constants.signals[name] ?? os.constants.signals.SIGINT)); });
  }
}

/**
 * Is this entry an old folder of a run whose process is gone?
 * @param {string} base folder that holds the run folders
 * @param {string} name entry
 * @param {number} maxAgeMs age by the last change
 * @returns {boolean}
 */
function isStale(base, name, maxAgeMs) {
  const m = RUN_NAME.exec(name);
  if (!m || alive(Number(m[1]))) return false;
  const s = fs.lstatSync(path.join(base, name), { throwIfNoEntry: false });
  return Boolean(s?.isDirectory()) && Date.now() - Number(s?.mtimeMs) > maxAgeMs;
}

/**
 * Remove run folders that an aborted run has left: older than maxAgeMs and no process with the pid of the name.
 * @param {string} [base] folder that holds the run folders
 * @param {number} [maxAgeMs] age by the last change
 * @returns {string[]} removed folders
 */
export function sweepStale(base = os.tmpdir(), maxAgeMs = STALE_MS) {
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base).filter((name) => isStale(base, name, maxAgeMs)).map((name) => path.join(base, name))
    .filter((dir) => { endEdgeBelow(dir); return removeTree(dir); });
}

/**
 * The run folder of this process: the one of the parent run, or a new one that is removed when this process ends.
 * Call it after abortInstall() (tools/process-tree.mjs), so that the children are ended before the folder is removed.
 * @returns {string} folder
 */
export function runTempBegin() {
  const inherited = process.env[RUN_VARIABLE];
  if (inherited && fs.existsSync(inherited)) return inherited;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `lh-run-${process.pid}-`));
  for (const name of ['TEMP', 'TMP', 'TMPDIR', RUN_VARIABLE]) process.env[name] = dir;
  process.on('exit', () => runEnd(dir));
  exitOnSignal();
  return dir;
}

/**
 * Create an empty working folder that is removed when this process ends.
 * @param {string} prefix start of the name, e.g. 'lh-sec-'
 * @returns {string} path
 */
export function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(runTempBegin(), prefix));
  if (!created.size) process.on('exit', () => { for (const d of created) removeTree(d); });
  created.add(dir);
  return dir;
}

/**
 * The detached helper: wait until the folder can be removed.
 * @param {string} dir run folder (nothing else is accepted)
 * @returns {Promise<void>}
 */
async function reap(dir) {
  if (!RUN_NAME.test(path.basename(dir))) return;
  for (let i = 0; i < REAP_TRIES && !removeTree(dir); i++) await new Promise((r) => setTimeout(r, REAP_PAUSE_MS));
}

const [, script, flag, ...rest] = process.argv;
if (script && path.resolve(script) === SELF) {
  if (flag === '--reap') await reap(rest[0] || '');
  if (flag === '--watch-launch') helperStart(['--watch', ...rest]);
  if (flag === '--watch' && RUN_NAME.test(path.basename(rest[1] || ''))) await watchRun(Number(rest[0]), rest[1]);
  else if (flag === '--watch') await watch(Number(rest[0]), rest[1] || '');
}
