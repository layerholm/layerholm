// Safety net for test processes and the servers they start: ends this process (and everything below it) when the process that started it
// is gone. tools/process-tree.mjs ends the tree on a normal abort; this covers a parent that was killed without any chance to react
// (SIGKILL, taskkill /F, power-off of the shell). Loaded with --import (tests/all.mjs through NODE_OPTIONS, tests/helpers.mjs for servers).
// The parent is named in LAYERHOLM_PARENT_PID; without it nothing happens. The check runs every 2 s and does not keep the process alive.
// Self-contained on purpose: the gateway runs with --permission and may read only its own folder and tests/, and may not start programs.
import { spawnSync } from 'node:child_process';

const WATCH_MS = 2000;
const parent = Number(process.env.LAYERHOLM_PARENT_PID);

/**
 * Does the process still exist? (EPERM means: it exists, but belongs to someone else.)
 * @param {number} pid Process id
 * @returns {boolean}
 */
function exists(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return /** @type {NodeJS.ErrnoException} */ (e).code === 'EPERM'; }
}

/**
 * End this process and everything below it. Windows: taskkill /T; Linux: the own process group (works when this process leads it).
 * Where starting a program is not allowed (gateway with --permission) the process just ends.
 * @returns {void}
 */
function treeEnd() {
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(process.pid), '/T', '/F'], { timeout: 300000, stdio: 'ignore', windowsHide: true });
    else process.kill(-process.pid, 'SIGKILL');
  } catch { /* not allowed or not a group leader: process.exit follows */ }
  process.exit(1);
}

if (parent > 0 && parent !== process.pid) setInterval(() => { if (!exists(parent)) treeEnd(); }, WATCH_MS).unref();
