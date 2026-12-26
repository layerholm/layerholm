// Abort of the check chain ends the whole process tree (tools/process-tree.mjs, tests/parent-watch.mjs):
//   1. treeKill() ends a hanging test script together with the server below it (what the time limit of tests/all.mjs does);
//      control: a plain kill() leaves the server running
//   2. a parent that is killed without any chance to react (SIGKILL, taskkill /F): script and server end themselves within seconds;
//      control: without tests/parent-watch.mjs both keep running
//   4. the process that started a run is gone: the run ends itself and everything below it; control: LAYERHOLM_KEEP_ORPHAN=1 keeps it
//   5. Windows: what left the process tree of a killed run, but names its run folder, is ended too; control: a process that does not stays
//   3. Linux/macOS: SIGTERM to the parent (Ctrl+C, `timeout`) ends script and server at once
// Helpers: tests/abort-parent.mjs (plays check.mjs/all.mjs), tests/abort-fixture.mjs (plays the test script and its server).
// Every process carries the mark ABORT_MARK_<id> in its command line, so that a left-over one can be found by hand.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { ok, skip, waitUntil, TESTS } from './helpers.mjs';
import { treeSpawn, treeKill } from '../tools/process-tree.mjs';

const FIXTURE = path.join(TESTS, 'abort-fixture.mjs');
const PARENT = path.join(TESTS, 'abort-parent.mjs');
const WINDOWS = process.platform === 'win32';
const SHORT_MS = 1500, END_MS = 12000;
/** Unique mark for the command line of one helper tree. */
const mark = () => `ABORT_MARK_${crypto.randomBytes(4).toString('hex')}`;

/**
 * Environment of the helpers without the watch that tests/all.mjs puts into NODE_OPTIONS for every test process: the controls must run without it.
 * @type {NodeJS.ProcessEnv}
 */
const ENV = { ...process.env, NODE_OPTIONS: (process.env.NODE_OPTIONS || '').replace(/--import=\S*parent-watch\.mjs/g, '').trim() };

/** Does the process exist? */
const alive = (/** @type {number} */ pid) => { try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e).code === 'EPERM'; } };
/** Process ends (best effort, for the cleanup of a control). */
const end = (/** @type {number[]} */ ...pids) => { for (const pid of pids) { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } } };
/** Pids of all helpers that were started. */
const known = /** @type {Set<number>} */ (new Set());
/** Cleanup at the end, also when the test fails or aborts: no helper stays behind. */
const cleanup = () => { for (const pid of known) end(pid); };
process.on('exit', cleanup);

/**
 * Collect the pids a helper prints ("MIDDLE <pid>", "LEAF <pid>") until all wanted ones are there.
 * @param {import('node:child_process').ChildProcess} proc Helper process
 * @param {string[]} names Wanted names
 * @returns {Promise<Record<string, number>>}
 */
async function pidsRead(proc, names) {
  const found = /** @type {Record<string, number>} */ ({});
  if (proc.pid) known.add(proc.pid);
  let text = '';
  proc.stdout?.on('data', (d) => { text += d; });
  await waitUntil(() => names.every((n) => new RegExp(`^${n} (\\d+)`, 'm').test(text)), 20000);
  for (const n of names) { found[n] = Number((text.match(new RegExp(`^${n} (\\d+)`, 'm')) || [])[1] || 0); known.add(found[n]); }
  return found;
}

/**
 * 1. treeKill() against a plain kill(): is the server below the script gone?
 * @returns {Promise<void>}
 */
async function treeKillTest() {
  const m = mark();
  const tree = treeSpawn(process.execPath, [FIXTURE, 'middle', m, 'nowatch'], { stdio: ['ignore', 'pipe', 'inherit'], env: ENV });
  const p = await pidsRead(tree, ['LEAF']);
  ok(p.LEAF > 0 && alive(p.LEAF), 'Baum steht: Testskript und Server darunter laufen');
  treeKill(tree);
  ok(await waitUntil(() => !alive(p.LEAF) && !alive(tree.pid || 0), 8000), 'treeKill: Server unter dem Testskript ist mit beendet');
  end(p.LEAF);
  const control = spawn(process.execPath, [FIXTURE, 'middle', mark(), 'nowatch'], { stdio: ['ignore', 'pipe', 'inherit'], env: ENV });
  const c = await pidsRead(control, ['LEAF']);
  control.kill();
  await new Promise((r) => setTimeout(r, SHORT_MS));
  ok(alive(c.LEAF), 'Gegenprobe: ein einfaches kill() lässt den Server darunter laufen (so blieb der Rest liegen)');
  end(c.LEAF);
}

/**
 * 2./3. Parent ends: hard (no chance to react) or with SIGTERM.
 * @param {{ watch: boolean, signal?: NodeJS.Signals }} how With parent watch? Which signal (without: hard exit)?
 * @returns {Promise<{ leaf: number, middle: number, gone: boolean }>}
 */
async function parentEnd({ watch, signal }) {
  const parent = spawn(process.execPath, [PARENT, mark(), ...(watch ? [] : ['nowatch'])], { stdio: ['ignore', 'pipe', 'inherit'], env: ENV });
  const p = await pidsRead(parent, ['MIDDLE', 'LEAF']);
  const running = alive(p.MIDDLE) && alive(p.LEAF);
  if (!running) return { leaf: p.LEAF, middle: p.MIDDLE, gone: false };
  parent.kill(signal || 'SIGKILL');
  const gone = await waitUntil(() => !alive(p.LEAF) && !alive(p.MIDDLE), watch || signal ? END_MS : SHORT_MS * 3);
  return { leaf: p.LEAF, middle: p.MIDDLE, gone };
}

/**
 * 4. The starter of a run is killed: does the run notice?
 * @param {boolean} keep set LAYERHOLM_KEEP_ORPHAN (control)
 * @returns {Promise<boolean>} the run and its test script are gone
 */
async function starterEnd(keep) {
  const env = keep ? { ...ENV, LAYERHOLM_KEEP_ORPHAN: '1' } : ENV;
  const starter = spawn(process.execPath, [FIXTURE, 'starter', mark()], { stdio: ['ignore', 'pipe', 'inherit'], env });
  const p = await pidsRead(starter, ['MIDDLE', 'LEAF']);
  if (!(alive(p.MIDDLE) && alive(p.LEAF))) throw new Error('the helpers of the orphan case did not start');
  starter.kill('SIGKILL');
  // without parent-watch the server below the script is only reached by the runner that notices its own orphaning
  const gone = await waitUntil(() => !alive(p.MIDDLE) && !alive(p.LEAF), keep ? SHORT_MS * 3 : END_MS);
  end(p.MIDDLE, p.LEAF);
  return gone;
}

/**
 * 5. Kill the owner of a run folder hard: which of its two detached processes end?
 * @returns {Promise<void>}
 */
async function runFolderTest() {
  const runner = spawn(process.execPath, [FIXTURE, 'runner', mark()], { stdio: ['ignore', 'pipe', 'inherit'], env: ENV });
  const p = await pidsRead(runner, ['INSIDE', 'FOREIGN']);
  ok(alive(p.INSIDE) && alive(p.FOREIGN), 'Lauf mit eigenem Temp-Ordner: beide Prozesse außerhalb des Baums laufen');
  runner.kill('SIGKILL');
  ok(await waitUntil(() => !alive(p.INSIDE), 60000, 200), 'Lauf hart beendet: der Prozess mit dem Laufordner in der Befehlszeile ist beendet');
  ok(alive(p.FOREIGN), 'Gegenprobe: ein Prozess ohne den Laufordner bleibt unberührt');
  end(p.INSIDE, p.FOREIGN);
}

try {
  await treeKillTest();
  ok(await starterEnd(false), 'Starter des Laufs beendet: der Lauf beendet sich selbst samt Testskript und Server');
  ok(!(await starterEnd(true)), 'Gegenprobe: mit LAYERHOLM_KEEP_ORPHAN=1 läuft er weiter');
  if (WINDOWS) await runFolderTest();
  else skip('Prozesse außerhalb des Baums mit dem Laufordner in der Befehlszeile: nur unter Windows nötig, sonst reicht die Prozessgruppe');
  const hard = await parentEnd({ watch: true });
  ok(hard.gone, 'Elternprozess hart beendet: Testskript und Server beenden sich selbst (parent-watch)');
  const control = await parentEnd({ watch: false });
  ok(!control.gone && alive(control.leaf), 'Gegenprobe: ohne parent-watch bleiben Testskript und Server liegen');
  end(control.leaf, control.middle);
  if (WINDOWS) skip('SIGTERM an den Elternprozess: unter Windows gibt es kein abfangbares Signal von außen (Strg+C im Fenster geht, nicht im Test)');
  else {
    const term = await parentEnd({ watch: false, signal: 'SIGTERM' });
    ok(term.gone, 'SIGTERM an den Elternprozess: Testskript und Server sind sofort mit beendet (ohne parent-watch)');
  }
} catch (e) {
  ok(false, `Abbruch: ${/** @type {Error} */ (e).stack}`);
}
process.exit(process.exitCode || 0);
