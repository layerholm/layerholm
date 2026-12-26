// Edge ends with its test (tools/temp-run.mjs), Windows only, Edge headless with a profile in a folder of this test:
//   1. a test with a started Edge is killed hard (only the test process): its Edge ends by itself, another Edge stays
//   2. a test that ends normally leaves no folder behind
//   3. sweepStale ends the Edge that still holds the folder of a dead run, then removes the folder; a young folder of a dead run stays
//   4. the sweep looks until nothing is left, also when something is still there after several looks (a stand-in that comes back)
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { NO_PID, ok, skip, waitUntil, tempDir, TESTS } from './helpers.mjs';
import { EDGE } from './edge-cdp.mjs';
import { RUN_VARIABLE, endEdgeNamed, sweepStale } from '../tools/temp-run.mjs';

// AFTER_END_MS: the watcher looks every 2 s and its Edge query takes a few seconds
const WAIT_MS = 60000, STEP_MS = 1000, HOUR_MS = 60 * 60 * 1000, AFTER_END_MS = 12000, COMEBACKS = 8, LIFE_MS = 60000;

/** How many msedge.exe processes have the text in their command line? @param {string} text @returns {number} */
function edges(text) {
  const script = `@(Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${text}*' }).Count`;
  return Number(spawnSync('powershell', ['-NoProfile', '-Command', script], { timeout: 300000, encoding: 'utf8', windowsHide: true }).stdout.trim() || 0);
}

/**
 * A test process that starts Edge like every UI test.
 * @param {string} system fake system temp
 * @param {string} then what it does after the start
 * @returns {import('node:child_process').ChildProcess}
 */
function uiTest(system, then) {
  const file = path.join(tempDir('lh-eo-script-'), 'ui.mjs');
  fs.writeFileSync(file, `import { edgeStart, edgeStop } from ${JSON.stringify(pathToFileURL(path.join(TESTS, 'edge-cdp.mjs')).href)};
const start = await edgeStart('edge-orphan-');
console.log(start.profileDir);
${then}
`);
  const env = { ...process.env, TEMP: system, TMP: system, TMPDIR: system };
  delete env[RUN_VARIABLE];
  delete env.NODE_OPTIONS;
  delete env.LAYERHOLM_PARENT_PID;
  return spawn(process.execPath, [file], { env, stdio: ['ignore', 'pipe', 'inherit'] });
}

/** A headless Edge of its own, without a watcher. @param {string} profile profile folder @returns {import('node:child_process').ChildProcess} */
function plainEdge(profile) {
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'];
  return spawn(/** @type {string} */ (EDGE), args, { stdio: 'ignore' });
}

/** 1. the hard-killed test. */
async function killed() {
  const system = tempDir('lh-eo-sys-');
  const child = uiTest(system, 'setInterval(() => {}, 1000);');
  let out = '';
  child.stdout?.on('data', (d) => { out += d; });
  ok(await waitUntil(() => out.includes('\n'), WAIT_MS), 'the hanging test has started Edge');
  const profile = out.trim();
  const own = path.join(path.basename(path.dirname(profile)), path.basename(profile));
  ok(edges(own) > 0, `its Edge runs (${own})`);
  const other = tempDir('edge-other-');
  const bystander = plainEdge(other);
  ok(await waitUntil(() => edges(path.basename(other)) > 0, WAIT_MS, STEP_MS), 'another Edge runs');
  spawnSync('taskkill', ['/PID', String(child.pid), '/F'], { timeout: 300000, stdio: 'ignore', windowsHide: true });
  ok(await waitUntil(() => edges(own) === 0, WAIT_MS, STEP_MS), `the test was killed hard: its Edge ended (${edges(own)} left)`);
  ok(edges(path.basename(other)) > 0, 'the other Edge stays');
  spawnSync('taskkill', ['/PID', String(bystander.pid), '/T', '/F'], { timeout: 300000, stdio: 'ignore', windowsHide: true });
}

/** 2. a test that ends normally: the watcher must not bring the removed run folder back (PowerShell creates a missing TEMP). */
async function ended() {
  const system = tempDir('lh-eo-end-');
  const child = uiTest(system, 'await edgeStop(start);');
  await new Promise((r) => child.once('exit', r));
  await new Promise((r) => setTimeout(r, AFTER_END_MS));
  ok(!fs.readdirSync(system).length, `a test that ended leaves nothing in the system temp (${fs.readdirSync(system).join(', ')})`);
}

/** 3. the sweep and a held folder. */
async function swept() {
  const base = tempDir('lh-eo-base-');
  const dead = NO_PID;
  // a name of this run alone: the sweep ends by name, and another run of this script would lose its Edge
  const held = path.join(base, `lh-run-${dead}-${base.slice(-6)}`), young = path.join(base, `lh-run-${dead}-youngA`);
  fs.mkdirSync(path.join(held, 'edge-left'), { recursive: true });
  fs.mkdirSync(young);
  const proc = plainEdge(path.join(held, 'edge-left'));
  ok(await waitUntil(() => fs.existsSync(path.join(held, 'edge-left', 'DevToolsActivePort')), WAIT_MS, STEP_MS), 'a left-over Edge holds the folder of a dead run');
  const old = new Date(Date.now() - 2 * HOUR_MS);
  fs.utimesSync(held, old, old);
  const removed = sweepStale(base);
  const rest = edges(path.basename(held));
  ok(removed.join() === held && !fs.existsSync(held) && rest === 0, `sweep: Edge ended, folder removed (${removed.length}, ${rest} left)`);
  ok(fs.existsSync(young), 'sweep: a folder that is younger than an hour stays');
  spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { timeout: 300000, stdio: 'ignore', windowsHide: true });
}

/** 4. ended again and again: a copy of node named msedge.exe that another process starts anew each time it is ended. */
async function comesBack() {
  const dir = tempDir('lh-eo-back-'), tag = path.basename(dir), fake = path.join(dir, 'msedge.exe'), starter = path.join(dir, 'starter.mjs');
  fs.copyFileSync(process.execPath, fake);
  fs.writeFileSync(starter, `import { spawn } from 'node:child_process';
for (let i = 0; i < ${COMEBACKS}; i++) await new Promise((r) => spawn(${JSON.stringify(fake)}, ['-e', 'setTimeout(() => {}, ${LIFE_MS})', ${JSON.stringify(tag)}]).once('exit', r));
`);
  const proc = spawn(process.execPath, [starter], { stdio: 'ignore' });
  ok(await waitUntil(() => edges(tag) > 0, WAIT_MS, STEP_MS), 'a process that comes back runs');
  endEdgeNamed(tag);
  const rest = edges(tag);
  ok(rest === 0, `the sweep goes on until nothing is left (${rest} left)`);
  spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { timeout: 300000, stdio: 'ignore', windowsHide: true });
}

if (process.platform !== 'win32' || !EDGE) skip('Windows and Edge needed');
else {
  try {
    await killed();
    await ended();
    await swept();
    await comesBack();
  } catch (e) {
    ok(false, `error: ${/** @type {Error} */ (e).stack}`);
  }
}
