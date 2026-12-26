// Helper of tests/abort-test.mjs, not a test itself. Plays a test script that hangs and has started a server:
//   node abort-fixture.mjs middle <mark> [nowatch]   starts "leaf" as its own child, prints "LEAF <pid>", then hangs
//     Windows: the leaf breaks away from the job object of Node (libuv ends the Node children of a Node process that dies, but not
//     what lies outside that job: a server that was started detached, Edge, a program started by cmd). Only taskkill /T and parent-watch reach it.
//   node abort-fixture.mjs leaf <mark>               hangs (the server)
//   node abort-fixture.mjs starter <mark>            plays the shell that starts a run: starts tests/abort-parent.mjs (without parent-watch), hangs
//   node abort-fixture.mjs runner <mark>             plays the owner of a run folder (tools/temp-run.mjs): starts two processes outside its
//     tree, prints "INSIDE <pid>" (command line names the run folder) and "FOREIGN <pid>" (it does not), then hangs
// <mark> only makes the command line unique, so that a left-over process can be found by hand.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [, , role, mark, flag] = process.argv;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const HANG_MS = 600000;
const LIFETIME_MS = 90000; // whatever happens to the test: no helper lives longer than this

if (role === 'starter') spawn(process.execPath, [path.join(HERE, 'abort-parent.mjs'), mark, 'nowatch'], { stdio: 'inherit', detached: true });
if (role === 'runner') {
  delete process.env.LAYERHOLM_RUN_TEMP; // its own run folder, not the one of the test run around it
  const { runTempBegin, runWatch } = await import('../tools/temp-run.mjs');
  const dir = runTempBegin();
  runWatch(dir);
  const env = { ...process.env, NODE_OPTIONS: '' };
  for (const [name, extra] of [['INSIDE', [dir]], ['FOREIGN', []]]) {
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), 'leaf', mark, ...extra], { env, stdio: 'ignore', detached: true });
    console.log(`${name} ${p.pid}`);
  }
}

if (role === 'middle') {
  const watch = flag === 'nowatch' ? [] : [`--import=${pathToFileURL(path.join(HERE, 'parent-watch.mjs')).href}`];
  const leaf = spawn(process.execPath, [...watch, fileURLToPath(import.meta.url), 'leaf', mark, flag || ''],
    { env: { ...process.env, LAYERHOLM_PARENT_PID: String(process.pid) }, stdio: 'ignore', detached: process.platform === 'win32' });
  console.log(`LEAF ${leaf.pid}`);
}
setInterval(() => {}, HANG_MS);
setTimeout(() => process.exit(0), LIFETIME_MS);
