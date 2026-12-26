// Windows: is a network set to "Public"? The firewall rule of the setup only applies to "Private" – then the phone does not reach
// Layerholm (test VM 30.11.2026; owner's decision: only a notice, do not switch Windows over). The query takes about
// a second, so it runs in the background and is remembered; the status page only reads the remembered value.
//
// The query must never hang the app or leave processes behind (netprof 15.12.2026): a plain execFile timeout only terminates the
// direct child, not its descendants, and waits for the stdio pipes; a stuck CIM call then kept the callback, the "asking" flag and
// the process alive for hours. So the query runs through runLimited(): own watchdog, whole process tree killed, stdin closed,
// output capped, child and pipe unref'd, and no second query while the previous process is still alive.
import { monoMs } from '../util/clock.js';
import { spawn } from 'node:child_process';
import { windowsPowershell } from '../util/util.js';

const NEW_QUESTIONS_MS = 5 * 60 * 1000;
const TIME_LIMIT_MS = 15000;
const OUTPUT_LIMIT = 4096; // bytes of output kept; the answer is one number
const PIPE_GRACE_MS = 500;
const TASKKILL_GRACE_MS = 20000; // a busy PC needs many seconds to start taskkill; killing the root earlier would leave its descendants behind
const COMMAND = "(Get-NetConnectionProfile | Where-Object NetworkCategory -eq 'Public' | Measure-Object).Count";

/**
 * Kill a process and all its descendants (taskkill /T /F on Windows, SIGKILL elsewhere). Never throws.
 * @param {import('node:child_process').ChildProcess} child
 * @returns {void}
 */
export function killTree(child) {
  /** Kill the root process itself. @returns {void} */
  const rootKill = () => { try { child.kill('SIGKILL'); } catch { /* already gone */ } };
  try {
    if (process.platform !== 'win32' || !child.pid) return rootKill();
    // taskkill finds the descendants through parent ids, so the root must still be alive while it runs: kill the root only afterwards
    const root = process.env.SystemRoot || 'C:\\Windows';
    const t = spawn(`${root}\\System32\\taskkill.exe`, ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    t.on('error', rootKill);
    t.on('exit', rootKill);
    setTimeout(rootKill, TASKKILL_GRACE_MS).unref(); // taskkill itself must not be able to block the kill
    t.unref();
  } catch { rootKill(); }
}

/**
 * Let the process end without waiting for the child or its pipe.
 * @param {import('node:child_process').ChildProcess} child
 * @returns {void}
 */
function detach(child) {
  child.unref();
  /** @type {import('node:net').Socket} */ (/** @type {unknown} */ (child.stdout)).unref();
}

/**
 * Run a command with a hard time limit; same callback shape as execFile. On timeout the whole process tree is killed and the
 * callback gets an error (once, never later than the limit plus a short grace), whatever the child or its pipes do.
 * @param {string} cmd Program
 * @param {string[]} args Arguments
 * @param {{ timeout?: number }} opts timeout in ms
 * @param {(err: Error|null, stdout: string) => void} cb called exactly once
 * @returns {import('node:child_process').ChildProcess} the child (callers may check whether it is still alive)
 */
export function runLimited(cmd, args, { timeout = TIME_LIMIT_MS } = {}, cb) {
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  let out = '';
  let finished = false;
  const timers = /** @type {NodeJS.Timeout[]} */ ([]);
  /** Call the callback once: stop the timers, close the pipe. @param {Error|null} err @returns {void} */
  const finish = (err) => {
    if (finished) return;
    finished = true;
    timers.forEach(clearTimeout);
    child.stdout.destroy();
    cb(err, out);
  };
  /** Timer that never keeps the process alive. @param {() => void} fn @param {number} ms @returns {void} */
  const later = (fn, ms) => { const t = setTimeout(fn, ms); t.unref(); timers.push(t); };
  /** Child ended: exit code 0 = answer, else error. @param {number|null} code @returns {void} */
  const ended = (code) => finish(code === 0 ? null : new Error(`exit ${code}`));
  later(() => { killTree(child); finish(new Error('time limit')); }, timeout);
  detach(child);
  child.stdout.on('data', (d) => { if (out.length < OUTPUT_LIMIT) out += d.toString('utf8'); });
  child.on('error', finish);
  child.on('close', ended);
  child.on('exit', (code) => later(() => ended(code), PIPE_GRACE_MS)); // a descendant may keep the pipe open: do not wait for it
  return child;
}

/**
 * Create the network profile check.
 * @param {{ platform?: string, run?: typeof runLimited, limitMs?: number, off?: boolean }} [deps] for tests: other platform or
 *   command execution, time limit; off = never ask (default: environment variable LAYERHOLM_NO_NETWORK_PROFILE=1)
 * @returns {{ state: () => { publicNetworks: number|null, asked: boolean } }} publicNetworks: number of public networks; null = unknown
 */
export function createWindowsNetwork({ platform = process.platform, run = runLimited, limitMs = TIME_LIMIT_MS,
  off = process.env.LAYERHOLM_NO_NETWORK_PROFILE === '1' } = {}) {
  /** @type {{ at: number, v: number|null }|null} */
  let remembered = null;
  let asks = false;
  let childAlive = false;
  /** Ask PowerShell in the background. @returns {void} */
  const questions = () => {
    if (asks || childAlive) return; // at most one query, and none while an earlier process still lives
    asks = true;
    const child = run(windowsPowershell(), ['-NoProfile', '-NonInteractive', '-Command', COMMAND], { timeout: limitMs },
      (err, stdout) => {
        asks = false;
        const n = Number(String(stdout || '').trim());
        remembered = { at: monoMs(), v: !err && Number.isFinite(n) ? n : null };
      });
    if (child && typeof child.once === 'function' && child.exitCode === null && child.signalCode === null) {
      childAlive = true;
      child.once('exit', () => { childAlive = false; });
    }
  };
  /**
   * Remembered state; asks again if needed (on Windows only).
   * @returns {{ publicNetworks: number|null, asked: boolean }} asked: false = no answer yet
   */
  const state = () => {
    if (platform !== 'win32') return { publicNetworks: null, asked: false };
    if (off) return { publicNetworks: null, asked: true }; // switched off: answer "unknown" at once, never start PowerShell
    if (!remembered || monoMs() - remembered.at >= NEW_QUESTIONS_MS) questions();
    return { publicNetworks: remembered ? remembered.v : null, asked: !!remembered };
  };
  if (platform === 'win32' && !off) questions(); // right at start, so the status page already has a value
  return { state };
}
