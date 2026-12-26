// Child processes of the check chain that end together with their parent (tools/check.mjs, tests/all.mjs).
// Why: spawn() children outlive an aborted parent (Ctrl+C, `timeout`, kill of the parent), and so do their own children
// (test script -> app server -> gateway, Edge headless). A hung `node --test` once ran for 33 minutes until someone ended it by hand.
//   treeSpawn(program, args, options)  like spawn(); the child leads its own process group (Linux/macOS) so that the whole group can be ended,
//                                      and learns the pid of its parent (LAYERHOLM_PARENT_PID, read by tests/parent-watch.mjs)
//   treeKill(child)                    ends the child and everything below it: `taskkill /T /F` on Windows, SIGKILL to the group elsewhere
//   abortInstall()                     Ctrl+C, SIGTERM, SIGHUP, console close (SIGBREAK) and a normal exit end all children started by treeSpawn.
//                                      So does the end of the own parent (a shell or tool that was killed), which sends no signal on Windows;
//                                      LAYERHOLM_KEEP_ORPHAN=1 keeps a run going that is meant to outlive its starter
// A parent that is killed without a chance to react (SIGKILL, taskkill /F) cannot run any of this: the children then end themselves,
// see tests/parent-watch.mjs.
import { spawn, spawnSync } from 'node:child_process';
import os from 'node:os';

const WINDOWS = process.platform === 'win32';
const PARENT_CHECK_MS = 2000;
/** Children that are still running */
const live = new Set();

/**
 * Start a child like spawn() does, in a way that treeKill() can end it with everything below it.
 * @param {string} program Program
 * @param {string[]} args Arguments
 * @param {import('node:child_process').SpawnOptions} [options] Options of spawn()
 * @returns {import('node:child_process').ChildProcess}
 */
export function treeSpawn(program, args, options = {}) {
  const env = { ...(options.env || process.env), LAYERHOLM_PARENT_PID: String(process.pid) };
  const child = spawn(program, args, { ...options, env, ...(WINDOWS ? {} : { detached: true }) });
  live.add(child);
  child.once('exit', () => live.delete(child));
  return child;
}

/**
 * End the process with pid and all processes below it. Never throws.
 * @param {number} pid Process id (on Linux also the id of its process group)
 * @returns {void}
 */
export function pidTreeKill(pid) {
  if (!pid) return;
  try {
    if (WINDOWS) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(-pid, 'SIGKILL');
  } catch { /* already gone */ }
}

/**
 * End a child started with treeSpawn() and everything below it.
 * @param {import('node:child_process').ChildProcess} child Child
 * @returns {void}
 */
export function treeKill(child) {
  if (child.pid && !(WINDOWS && (child.exitCode !== null || child.signalCode !== null))) pidTreeKill(child.pid); // Windows may reuse the pid of an ended process
}

/**
 * End all children that treeSpawn() started and that are still running.
 * @returns {void}
 */
export function treeKillAll() {
  for (const child of live) treeKill(child);
  live.clear();
}

/**
 * Make an abort end the whole tree: signals and a normal exit kill all children, then the process ends with the usual code (128 + signal).
 * @returns {void}
 */
export function abortInstall() {
  process.on('exit', treeKillAll);
  const parent = process.ppid;
  if (process.env.LAYERHOLM_KEEP_ORPHAN !== '1') setInterval(() => {
    try { process.kill(parent, 0); } catch (e) {
      if (/** @type {NodeJS.ErrnoException} */ (e).code === 'EPERM') return;
      console.error('The process that started this run is gone: ending the run and everything below it.');
      treeKillAll();
      process.exit(128 + os.constants.signals.SIGTERM);
    }
  }, PARENT_CHECK_MS).unref();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
    process.on(name, () => {
      treeKillAll();
      process.exit(128 + (os.constants.signals[name] || 2));
    });
  }
}
