// Windows network profile for the status page (lib/backup/windows-network.js): detect "Public", errors as "unknown", never ask other systems.
// Run: node --test tests/unit/
import { followDate } from './pass-time.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWindowsNetwork } from '../../layerholm/lib/backup/windows-network.js';

/**
 * Simulated command execution: answers at once with output or error.
 * @param {string} output Output
 * @param {Error|null} [error] Error
 */
const fake = (output, error = null) => { const callLog = []; const f = (cmd, args, opts, cb) => { callLog.push(cmd); cb(error, output); }; f.callLog = callLog; return f; };

test('public network is detected', () => {
  const f = fake('1\r\n');
  const n = createWindowsNetwork({ off: false, platform: 'win32', run: f });
  assert.deepEqual(n.state(), { publicNetworks: 1, asked: true });
  // fixed path, not "powershell.exe" from the working folder/PATH (audit round 6, A2-24)
  assert.match(f.callLog[0], /\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/);
});

test('private = 0, error = unknown', () => {
  assert.deepEqual(createWindowsNetwork({ off: false, platform: 'win32', run: fake('0') }).state(), { publicNetworks: 0, asked: true });
  assert.deepEqual(createWindowsNetwork({ off: false, platform: 'win32', run: fake('', new Error('no PowerShell')) }).state(), { publicNetworks: null, asked: true });
});

test('Linux/Docker: never start PowerShell', () => {
  const f = fake('1');
  assert.deepEqual(createWindowsNetwork({ platform: 'linux', run: f }).state(), { publicNetworks: null, asked: false });
  assert.equal(f.callLog.length, 0);
});

// --- netprof: a hanging query must end with "unknown" and leave no process behind ---
import fs from 'node:fs';
import path from 'node:path';
import { runLimited } from '../../layerholm/lib/backup/windows-network.js';
import { waitUntil } from '../helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

/** @param {number} pid @returns {boolean} process exists */
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e).code === 'EPERM'; } };
/** @param {number} ms @returns {Promise<void>} */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * Wait until the file exists and holds a pid.
 * @param {string} file
 * @returns {Promise<number>}
 */
async function pidFrom(file) {
  for (let i = 0; i < 100; i++) {
    const n = fs.existsSync(file) ? Number(fs.readFileSync(file, 'utf8')) : 0;
    if (n) return n;
    await sleep(50);
  }
  throw new Error('no pid file');
}
/**
 * A command that hangs forever: node script that writes its pid; on Windows it runs under cmd.exe, so the node process is a
 * grandchild that a plain kill of the direct child would leave behind (and that keeps the stdout pipe open).
 * @returns {{ run: typeof runLimited, pidFile: string, dir: string }}
 */
function hangingCommand() {
  const dir = tempDir('netprof-');
  const pidFile = path.join(dir, 'pid');
  const script = path.join(dir, 'hang.js');
  fs.writeFileSync(script, `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`);
  const cmd = path.join(dir, 'hang.cmd');
  fs.writeFileSync(cmd, `@echo off\r\n"${process.execPath}" "${script}"\r\n`);
  /** Replacement for the PowerShell call: the hanging command. @type {typeof runLimited} */
  const run = (_c, _a, opts, cb) => process.platform === 'win32'
    ? runLimited(process.env.ComSpec || 'cmd.exe', ['/d', '/c', cmd], opts, cb)
    : runLimited(process.execPath, [script], opts, cb);
  return { run, pidFile, dir };
}

test('hanging query: after the time limit "unknown", process tree ended', async () => {
  const { run, pidFile, dir } = hangingCommand();
  const t0 = Date.now();
  const n = createWindowsNetwork({ off: false, platform: 'win32', run, limitMs: 1500 });
  assert.deepEqual(n.state(), { publicNetworks: null, asked: false }); // still asking
  const pid = await pidFrom(pidFile);
  assert.ok(isAlive(pid), 'the hanging process runs');
  await waitUntil(() => n.state().asked);
  assert.deepEqual(n.state(), { publicNetworks: null, asked: true });
  assert.ok(Date.now() - t0 < 6000, 'answered shortly after the limit');
  await waitUntil(() => !isAlive(pid), 30000, 100); // ends early; a busy PC starts taskkill late
  const left = isAlive(pid);
  if (left) process.kill(pid); // tidy up before failing
  assert.equal(left, false, 'no process left behind (the whole tree is killed)');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('at most one query at a time, even if the process is still alive after the limit', async () => {
  let starts = 0;
  const { EventEmitter } = await import('node:events');
  const stuck = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null });
  // answers at once with an error (limit reached) but the process stays alive
  /** @type {typeof runLimited} */
  const f = (_c, _a, _o, cb) => { starts++; cb(new Error('time limit'), ''); return stuck; };
  const n = createWindowsNetwork({ off: false, platform: 'win32', run: f });
  assert.equal(starts, 1);
  assert.deepEqual(n.state(), { publicNetworks: null, asked: true });
  assert.equal(starts, 1);
  stuck.emit('exit'); // the process is gone: asking is allowed again after the memory has expired
  const real = Date.now, time = followDate();
  Date.now = () => real() + 6 * 60 * 1000;
  try { n.state(); } finally { Date.now = real; time.stop(); }
  assert.equal(starts, 2);
});

test('switched off (LAYERHOLM_NO_NETWORK_PROFILE): PowerShell is never started', () => {
  const f = fake('1');
  const n = createWindowsNetwork({ platform: 'win32', run: f, off: true });
  assert.deepEqual(n.state(), { publicNetworks: null, asked: true });
  assert.equal(f.callLog.length, 0);
});

test('runLimited: normal command returns the output, no process stays', async () => {
  const r = await new Promise((resolve) => runLimited(process.execPath, ['-e', 'console.log(7)'], { timeout: 10000 }, (e, o) => resolve({ e, o })));
  assert.equal(r.e, null);
  assert.equal(r.o.trim(), '7');
});
