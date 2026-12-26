// Helper of tests/abort-test.mjs, not a test itself. Plays tools/check.mjs and tests/all.mjs: starts the hanging "test script" with
// treeSpawn(), as they do, prints "MIDDLE <pid>" and the line "LEAF <pid>" of the child, and ends the whole tree on an abort signal.
//   node abort-parent.mjs <mark> [nowatch]   nowatch: the child does not load tests/parent-watch.mjs (control)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { treeSpawn, abortInstall } from '../tools/process-tree.mjs';

const [, , mark, flag] = process.argv;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const HANG_MS = 600000;

abortInstall();
const watch = flag === 'nowatch' ? [] : [`--import=${pathToFileURL(path.join(HERE, 'parent-watch.mjs')).href}`];
const middle = treeSpawn(process.execPath, [...watch, path.join(HERE, 'abort-fixture.mjs'), 'middle', mark, flag || ''], { stdio: ['ignore', 'pipe', 'inherit'] });
console.log(`MIDDLE ${middle.pid}`);
middle.stdout?.pipe(process.stdout);
setInterval(() => {}, HANG_MS);
setTimeout(() => process.exit(0), 90000); // no helper lives longer, whatever happens to the test
