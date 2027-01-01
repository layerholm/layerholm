// Runner for all Layerholm tests (platform independent, Node only):
//   node tests/all.mjs                  all test scripts (*-test.mjs), at most 4 at a time, then the scripts of the list ALONE one by one,
//                                        at the end the unit tests (node --test tests/unit/)
//   node tests/all.mjs sec ssrf         only these test scripts (name with or without "-test.mjs"), without unit tests; a name also stands for all
//                                        scripts that begin with "<name>-" ("gateway" = gateway-test, gateway-app-test, gateway-accounts-test …)
//   node tests/all.mjs unit          only the unit tests
//   --sequential                       all scripts one after the other as before (no parallel test servers)
//   --no-fonts                     imitate a machine without system fonts (tests/without-fonts.mjs): PDF parts must report SKIPPED, not fail
//   LAYERHOLM_TEST_WORKERS=8              up to 8 scripts at a time (environment variable), for a machine with nothing else to do
//   --show                             show the full output of every test (otherwise only on failures)
// One line per script (green/RED, number of checks, duration) in the order they finish; the sum at the end.
// Exit code 1 when a test is red. Running in parallel works because every script starts its server through tests/helpers.mjs
// (free port, temporary folder). A script that needs a fixed port is listed in ALONE - a script with "const PORT =" in its
// source counts as "alone" automatically (not converted yet).
// The runner sets
//   LAYERHOLM_HMS_URL=http://127.0.0.1:9/hms-off   never fetch the Bambu HMS list from the network (tests with a dummy set their own)
//   LAYERHOLM_UPDATE_URL=http://127.0.0.1:9/update-off   the update check (on by default) never asks GitHub
//   LAYERHOLM_NO_NETWORK_PROFILE=1                 no PowerShell query of the Windows network profile
//   NODE_OPTIONS=--import=…/network-block.mjs          no connection except to this machine, also for the test servers
//   LAYERHOLM_NETWORK_BLOCK_LOG=…                  one own file per script (refused connections are listed in the line)
// Abort: every test process runs in its own process group (Windows: taskkill /T); Ctrl+C, SIGTERM, the time limit (10 min per script, 25 for a button sweep) and the end of this
// runner end the whole tree with the test servers and Edge. When this runner is killed hard, the children end themselves (tests/parent-watch.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { environmentLines } from './environment.mjs';
import { failingList } from './failing-list.mjs';
import { normalizeArgs, envValue } from '../tools/legacy-flags.mjs';
import { treeSpawn, treeKill, abortInstall } from '../tools/process-tree.mjs';
import { runTempBegin, runWatch, sweepStale } from '../tools/temp-run.mjs';

const TESTS = path.dirname(fileURLToPath(import.meta.url));
/** Scripts next to each other: 4, or LAYERHOLM_TEST_WORKERS up to 8. Never two runners at once instead: both would hand out the same port ranges */
const CONCURRENT = Math.min(Math.max(Number(process.env.LAYERHOLM_TEST_WORKERS) || 4, 1), 8);
/** Longest run of one test script (or of the whole unit run) before it is ended with everything below it and counts as red.
 * LAYERHOLM_TEST_TIMEOUT_S shortens it (tests/abort-test.mjs). */
const TIMEOUT_MS = (Number(process.env.LAYERHOLM_TEST_TIMEOUT_S) || 10 * 60) * 1000;
/** The sweeps that press every button take 4 to 5 minutes alone and more than 10 next to seven others (measured 25.12.); f7-edge and clock-times take 5 to 7 minutes alone */
const SWEEP_TIMEOUT_MS = (Number(process.env.LAYERHOLM_TEST_TIMEOUT_S) || 25 * 60) * 1000;
/** The same for the whole unit run: about 6 minutes on an idle machine, more than 10 next to other runs (measured 23.12.) */
const UNIT_RUN_TIMEOUT_MS = (Number(process.env.LAYERHOLM_TEST_TIMEOUT_S) || 30 * 60) * 1000;
/** Lines of details of the failed unit tests that the summary shows (every name is listed anyway) */
const FAILING_LINES = 60;
/** Lines shown of a script that ended without naming a reason */
const SILENT_LINES = 8;
/** Longest run of one single unit test (node --test --test-timeout) */
const UNIT_TEST_TIMEOUT_MS = 5 * 60000;
abortInstall(); // Ctrl+C, SIGTERM or the end of this process also ends every test process and the servers below it
sweepStale();
const runFolder = runTempBegin(); // TEMP, TMP and TMPDIR of every test process; removed at the end (after the children, see abortInstall)
runWatch(runFolder); // ends what leaves the process tree (Edge helpers, Git Bash scripts), also after a hard kill
// Start long scripts first so that not one is left alone at the end (otherwise alphabetical)
const LONG = ['start-wait', 'receipt-archive', 'guide-images', 'upload-min-rate', 'hms-text', 'backup', 'long-term', 'paging', 'guest-deadline', 'certificate-relearn', 'diagnosis']
  .map((n) => `${n}-test.mjs`);
// Scripts that must not run next to others - they run one by one after the rest, with a reason
const ALONE = {
  'camera-rtsps-test.mjs': 'dummy printer on 127.0.0.2:322 (the port is dictated by the printer camera); searches the process list of the machine for the access code',
};
/** Start order: LONG first, then the rest. */
const priority = (n) => (LONG.includes(n) ? LONG.indexOf(n) : LONG.length);
/** Folder of the test scripts; LAYERHOLM_TEST_SCRIPTS_DIR names another one (tests/temp-cleanup-test.mjs runs examples through this runner). */
const SCRIPT_DIR = process.env.LAYERHOLM_TEST_SCRIPTS_DIR || TESTS;
const SCRIPTS = fs.readdirSync(SCRIPT_DIR).filter((n) => n.endsWith('-test.mjs')).sort().sort((a, b) => priority(a) - priority(b));

const args = normalizeArgs(process.argv.slice(2));
const show = args.includes('--show');
const sequentially = args.includes('--sequential');
const withoutFonts = args.includes('--no-fonts') || envValue('LAYERHOLM_TEST_NO_FONTS') === '1';
const names = args.filter((a) => !a.startsWith('--'));
const selected = [...new Set(names.filter((n) => n !== 'unit').flatMap((n) => {
  const file = n.endsWith('.mjs') ? n : `${n.replace(/-test$/, '')}-test.mjs`;
  // A name also stands for its group: "gateway" starts gateway-test, gateway-app-test, gateway-accounts-test … (test run 10, pass 2)
  const group = n.endsWith('.mjs') ? [] : SCRIPTS.filter((s) => s.startsWith(`${n.replace(/-test$/, '')}-`));
  return SCRIPTS.includes(file) || !group.length ? [file, ...group] : group;
}))];
const unknown = selected.filter((n) => !SCRIPTS.includes(n));
if (unknown.length) {
  console.error(`Unknown: ${unknown.join(', ')}\nAvailable: ${SCRIPTS.map((s) => s.replace('-test.mjs', '')).join(', ')}, unit`);
  process.exit(2);
}
const list = names.length ? selected : SCRIPTS;
const withUnit = !names.length || names.includes('unit');

const lockFolder = fs.mkdtempSync(path.join(runFolder, 'lh-alle-'));
/**
 * Node argument that loads a file from tests/ before every test process.
 * @param {string} file file name in tests/
 * @returns {string}
 */
const beforeImport = (file) => `--import=${pathToFileURL(path.join(TESTS, file)).href}`;
const baseEnv = {
  ...process.env,
  LAYERHOLM_HMS_URL: 'http://127.0.0.1:9/hms-off',
  LAYERHOLM_UPDATE_URL: 'http://127.0.0.1:9/update-off', // the update check is on by default: never ask GitHub
  LAYERHOLM_NO_NETWORK_PROFILE: '1', // test processes never ask PowerShell for the Windows network profile
  NODE_OPTIONS: (`${process.env.NODE_OPTIONS || ''} ${beforeImport('network-block.mjs')} ${beforeImport('parent-watch.mjs')}`
    + `${withoutFonts ? ` ${beforeImport('without-fonts.mjs')}` : ''}`).trim(),
};
if (withoutFonts) await import('./without-fonts.mjs'); // also for the header line below
for (const line of await environmentLines()) console.log(line);

/**
 * Why a script has to run alone (ALONE or still "const PORT =" in its source); '' = may run next to others.
 * @param {string} file file name in tests/
 * @returns {string}
 */
function aloneReason(file) {
  if (ALONE[file]) return ALONE[file];
  return /\bconst PORT\s*=/.test(fs.readFileSync(path.join(SCRIPT_DIR, file), 'utf8')) ? 'fester Port („const PORT =“, noch nicht auf tests/helpers.mjs umgestellt)' : '';
}

/**
 * Run a program and collect its output (an own log file of the network block per run).
 * @param {string[]} argv arguments for node
 * @param {string} name name for the log file
 * @param {number} [slot] number of the worker: its part of the fixed ports (tests/helpers.mjs, fixedPort)
 * @param {number} [limit] longest run in ms
 * @returns {Promise<{ code: number, out: string, ms: number, blocked: string[] }>}
 */
function run(argv, name, slot = 0, limit = TIMEOUT_MS) {
  const lockLog = path.join(lockFolder, `${name}.log`);
  fs.writeFileSync(lockLog, '');
  const t0 = Date.now();
  const env = { ...baseEnv, LAYERHOLM_NETWORK_BLOCK_LOG: lockLog, LAYERHOLM_TEST_SLOT: String(slot) };
  const p = treeSpawn(process.execPath, argv, { cwd: path.dirname(TESTS), env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
  p.stderr.setEncoding('utf8').on('data', (d) => { out += d; });
  const timeLimit = setTimeout(() => { out += `\nZeitlimit ${limit / 60000} min überschritten – abgebrochen`; treeKill(p); }, limit);
  return new Promise((resolve) => {
    p.on('close', (code) => {
      clearTimeout(timeLimit);
      const lock = [...new Set(fs.readFileSync(lockLog, 'utf8').split('\n').filter(Boolean))];
      resolve({ code: code ?? 1, out, ms: Date.now() - t0, blocked: lock });
    });
  });
}

/**
 * Count the lines OK, FAIL and SKIPPED (older scripts print the German words, they count too).
 * @param {string} out output
 * @returns {{ ok: number, failures: string[], skip: number }}
 */
function count(out) {
  const lines = out.split(/\r?\n/);
  return { ok: lines.filter((l) => /^OK\b/.test(l)).length, failures: lines.filter((l) => /^(?:FAIL|FEHLER)\b/.test(l)),
    skips: lines.filter((l) => /^(?:SKIPPED|ÜBERSPRUNGEN)\b/.test(l)).map((l) => l.replace(/^\S+\s+/, '')) };
}

/**
 * Print the result of a test.
 * @param {string} name display name
 * @param {{ code: number, out: string, ms: number, blocked: string[] }} r run
 * @param {string} numbers short note (e.g. "12 OK")
 * @param {boolean} green passed?
 * @returns {void}
 */
function report(name, r, numbers, green) {
  console.log(`${green ? 'green' : 'RED  '}  ${name.padEnd(26)} ${numbers.padEnd(28)} ${(r.ms / 1000).toFixed(1).padStart(6)} s`);
  if (r.blocked.length) console.log(`      network block refused: ${r.blocked.slice(0, 5).join(' · ')}`);
  // node --test repeats the failed tests with their reason in a section of its own at the end
  const failing = green || show ? -1 : r.out.search(/^✖ failing tests:/m);
  if (failing >= 0) { console.log(failingList(r.out.slice(failing), FAILING_LINES).map((l) => `      ${l}`).join('\n')); return; }
  if (!show && green) return;
  const all = r.out.split(/\r?\n/).filter(Boolean);
  const reasons = all.filter((l) => show || /^(?:FAIL|FEHLER|Zeitlimit)|Error|skipped|übersprungen/i.test(l)).slice(0, show ? Infinity : 15);
  const lines = reasons.length ? reasons : [`no report from the script itself, exit code ${r.code} (ended from outside?); last lines:`, ...all.slice(-SILENT_LINES)];
  console.log(lines.map((l) => `      ${l}`).join('\n'));
}

const result = [];
/**
 * Run one test script, print the line and remember the result.
 * @param {string} file file name in tests/
 * @param {number} slot number of the worker
 * @returns {Promise<void>}
 */
async function scriptRun(file, slot) {
  const long = /^(?:every-button-|double-sweep-|access-windows-|access-names|f7-edge|clock-times-test|guide-images-test)/.test(file);
  const r = await run([path.join(SCRIPT_DIR, file)], file, slot, long ? SWEEP_TIMEOUT_MS : TIMEOUT_MS);
  const z = count(r.out);
  const green = r.code === 0 && !z.failures.length;
  report(file, r, `${z.ok} OK${z.failures.length ? `, ${z.failures.length} FAIL` : ''}${z.skips.length ? `, ${z.skips.length} skipped` : ''}`, green);
  result.push({ name: file, green: green, skips: z.skips });
}

/**
 * Work through the scripts, at most n at a time.
 * @param {string[]} files file names in tests/
 * @param {number} n parallel runs
 * @returns {Promise<void>}
 */
async function drainQueue(files, n) {
  const queue = [...files];
  /** One worker takes the next open script until none is left. @param {unknown} _ @param {number} slot */
  const worker = async (_, slot) => { for (let d = queue.shift(); d; d = queue.shift()) await scriptRun(d, slot); };
  await Promise.all(Array.from({ length: Math.min(n, queue.length) }, worker));
}

/**
 * Run the unit tests (node --test, every file in an own process) and report.
 * @returns {Promise<void>}
 */
async function unitRun() {
  // Every file in an own process (index.js loads all in one: from about 134 files on that process no longer ended).
  // A pattern, not the file list: with a few hundred files the list exceeds the Windows command line (spawn ENAMETOOLONG).
  // --test-force-exit: a test that fails before its cleanup (an open server or socket) ends the file instead of hanging the whole run
  const r = await run(['--test', '--test-force-exit', `--test-timeout=${UNIT_TEST_TIMEOUT_MS}`, 'tests/unit/*.test.mjs'], 'unit', 0, UNIT_RUN_TIMEOUT_MS);
  const number = (k) => Number((r.out.match(new RegExp(`^ℹ ${k} (\\d+)`, 'm')) || [])[1] || 0);
  const green = r.code === 0;
  report('unit (node --test)', r, `${number('pass')} passed, ${number('fail')} failed`, green);
  // node --test marks a skipped test with "﹣ name (0.1ms) # reason"
  const skips = [...r.out.matchAll(/^\s*﹣ (.+?) \([\d.]+ms\)(?: # (.*))?$/gm)].map((m) => `${m[1]} – ${m[2] || 'no reason given'}`);
  result.push({ name: 'unit', green: green, skips });
}

const start = Date.now();
const alone = sequentially ? [] : list.filter((d) => aloneReason(d));
await drainQueue(list.filter((d) => !alone.includes(d)), sequentially ? 1 : CONCURRENT);
if (alone.length) console.log(`— alone, one by one: ${alone.map((d) => `${d.replace('-test.mjs', '')} (${aloneReason(d)})`).join('; ')}`);
await drainQueue(alone, 1);
if (withUnit) await unitRun();
const red = result.filter((e) => !e.green);
// Named at the end so that nobody takes a skipped check for a checked one
const skipped = result.flatMap((e) => e.skips.map((s) => `${e.name.replace('-test.mjs', '')}: ${s}`));
if (skipped.length) console.log(`\nNOT CHECKED on this machine (${skipped.length} skipped):\n${skipped.map((s) => `  ${s}`).join('\n')}`);
console.log(`\n${result.length - red.length} of ${result.length} green${red.length ? ` – red: ${red.map((e) => e.name).join(', ')}` : ''}`
  + `${skipped.length ? ` · ${skipped.length} checks skipped (see above)` : ''}`
  + ` · Duration ${((Date.now() - start) / 1000).toFixed(0)} s (${sequentially ? 'one by one' : `up to ${CONCURRENT} at once`})`);
process.exit(red.length ? 1 : 0);
