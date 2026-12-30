// One command for the whole check chain (R3): node tools/check.mjs
// Runs on Windows, Linux and macOS with Node 24, without npm packages. When a system program is missing (TypeScript, Python, fonts, ffmpeg ...),
// that step is "skipped" and names what is missing; it never turns red. Only what is really faulty turns red.
//
// Order (the quick checks first, the tests run only when everything before is green):
//   features   tools/check-features.mjs        feature switches equal in server and interface
//   code       tools/code-check.mjs            code rules and state (must not rise)
//   types      first tools/browser-scripts.mjs (create the file list of the browser type check from public/index.html, R16),
//              then tools/type-check.mjs: types via JSDoc (needs TypeScript, see docs/tests-and-checks.md section 2)
//   names      tools/global-names.mjs --check global names of the browser scripts, then tools/ambiguous-names.mjs (names with a double meaning, R26),
//              then tools/german-all.mjs (German names, state must not rise, diff lock)
//   compare    layerholm/shared/sync-check.mjs    shared files of app and gateway equal
//   selftest   tools/code-check-test.mjs       self test of the code checker
//   python     syntax of layerholm/ai/*.py and tests/python (R18; only with python3 or python, otherwise skipped)
//   unit       tests/all.mjs unit                unit tests (node --test)
//   tests      tests/all.mjs                        all test scripts and unit tests
// Options:
//   --no-tests          only the quick checks (without unit and tests)
//   --only <area>       only these steps (repeat or comma separated); "tests:sec+ssrf" passes the names on to the test runner
//   --sequential        test scripts one after another instead of up to four at once (tests/all.mjs)
//   --continue          start the tests even when a quick check is red
//   --strict            a skipped step counts as an error (return 2)
//   --show              show the whole output of every step
//   --no-fonts          run the tests as if there were no system fonts (tests/without-fonts.mjs)
// Old German step names (--only typ) still work through tools/legacy/step-names.json.
// Environment: LAYERHOLM_PYTHON=<program> chooses the Python call (otherwise python3, then python).
// Return: 0 = all green (skipped steps are named), 1 = at least one step red, 2 = wrong call or --strict with skipped steps.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeArgs } from './legacy-flags.mjs';
import { treeSpawn, abortInstall } from './process-tree.mjs';
import { runTempBegin, runWatch, sweepStale } from './temp-run.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const MAX_LINES_ERROR = 30;
/** Lines that name a place or a risen value: shown first and all of them when a step is red */
const FINDING = /^\S+\.(?:[cm]?js|json|ts|css|html):\d+[ :]|^Risen:|^(?:FAIL|✖) /;
const MAX_FINDINGS = 100;
const MS_PER_S = 1000;
const WIDTH_STATUS = 12, WIDTH_NAME = 11, WIDTH_TIME = 6;
const STEPS = ['features', 'code', 'types', 'names', 'compare', 'selftest', 'python', 'unit', 'tests'];
/** Old German step names -> new ones (tools/legacy/step-names.json). */
const OLD_STEPS = JSON.parse(fs.readFileSync(new URL('./legacy/step-names.json', import.meta.url), 'utf8')).steps;
const TEST_STEPS = new Set(['unit', 'tests']);

/** Switches without a value: option -> field in the options. */
const SWITCH = { '--no-tests': 'noTests', '--sequential': 'sequential', '--continue': 'continue', '--strict': 'strict', '--show': 'show',
  '--no-fonts': 'noFonts' };

/**
 * Read the command line.
 * @param {string[]} argv arguments without node and script
 * @returns {{ only: string[], testNames: string[], noTests: boolean, sequential: boolean, continue: boolean, strict: boolean,
 *   show: boolean, noFonts: boolean, error: string }}
 */
export function optionsRead(argv) {
  argv = normalizeArgs(argv);
  const o = { only: [], testNames: [], noTests: false, sequential: false, continue: false, strict: false, show: false, noFonts: false, error: '' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only') o.only.push(...(argv[++i] || '').split(',').filter(Boolean));
    else if (SWITCH[argv[i]]) o[SWITCH[argv[i]]] = true;
    else o.error = `Unknown option "${argv[i]}"`;
  }
  return areasSet(o);
}

/**
 * Check --only and split "tests:name+name" into the names for the test runner (old German step names are translated).
 * @param {ReturnType<typeof optionsRead>} o options
 * @returns {ReturnType<typeof optionsRead>}
 */
function areasSet(o) {
  const only = [];
  for (const n of o.only) {
    const [name, ...rest] = n.split(':');
    const area = Object.hasOwn(OLD_STEPS, name) ? OLD_STEPS[name] : name;
    if (!STEPS.includes(area)) o.error = `Unknown area "${area}" (${STEPS.join(', ')})`;
    if (rest.length) o.testNames.push(...rest.join(':').split('+').filter(Boolean));
    only.push(area);
  }
  o.only = [...new Set(only)];
  return o;
}

/**
 * Which steps run?
 * @param {ReturnType<typeof optionsRead>} o options
 * @returns {string[]}
 */
export function stepsChoose(o) {
  const all = o.only.length ? STEPS.filter((s) => o.only.includes(s)) : STEPS;
  const withoutDuplicate = all.includes('tests') ? all.filter((s) => s !== 'unit') : all;
  return o.noTests ? withoutDuplicate.filter((s) => !TEST_STEPS.has(s)) : withoutDuplicate;
}

/**
 * Run a program and collect its output (without a window, with timing). Asynchronous so that Ctrl+C and SIGTERM act at once and
 * end the whole process tree (tools/process-tree.mjs).
 * @param {string} program program
 * @param {string[]} args arguments
 * @param {Record<string, string>} [env] additional environment
 * @returns {Promise<{ code: number, out: string, ms: number }>}
 */
function run(program, args, env = {}) {
  const t0 = Date.now();
  return new Promise((done) => {
    // tests never ask GitHub for a new version (the check is on by default); nothing listens on port 9
    const p = treeSpawn(program, args, { cwd: ROOT, env: { LAYERHOLM_UPDATE_URL: 'http://127.0.0.1:9/update-off', ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = { stdout: '', stderr: '', error: '' };
    p.stdout?.setEncoding('utf8').on('data', (d) => { out.stdout += d; });
    p.stderr?.setEncoding('utf8').on('data', (d) => { out.stderr += d; });
    p.on('error', (e) => { out.error = `\n${e.message}`; });
    p.on('close', (code) => done({ code: code ?? 1, out: out.stdout + out.stderr + out.error, ms: Date.now() - t0 }));
  });
}

/**
 * Run a Node script of the repository.
 * @param {string[]} parts path from the root, then arguments
 * @returns {Promise<{ code: number, out: string, ms: number }>}
 */
const nodeScript = (...parts) => run(process.execPath, [path.join(ROOT, parts[0]), ...parts.slice(1)]);

/**
 * Find a Python that really runs (the Windows placeholder without Python does not count).
 * @param {NodeJS.ProcessEnv} [env] environment
 * @returns {string|null} program name or null
 */
export function pythonFind(env = process.env) {
  const candidates = env.LAYERHOLM_PYTHON ? [env.LAYERHOLM_PYTHON] : ['python3', 'python'];
  return candidates.find((candidate) => {
    const r = spawnSync(candidate, ['--version'], { encoding: 'utf8' });
    return r.status === 0 && /^Python 3\./.test(`${r.stdout}${r.stderr}`);
  }) || null;
}

/** Python source that only compiles all files (no __pycache__, nothing is run). */
const PYTHON_SYNTAX = 'import sys\nfor f in sys.argv[1:]:\n    compile(open(f, encoding="utf-8").read(), f, "exec")\nprint(len(sys.argv) - 1, "files without syntax errors")';

/**
 * Python part (R18): syntax of all .py files in layerholm/ai and tests/python, then the small unit tests.
 * @returns {Promise<{ code: number, out: string, ms: number, skipped?: string }>}
 */
export async function pythonCheck() {
  const py = pythonFind();
  if (!py) return { code: 0, out: '', ms: 0, skipped: 'python3/python missing (Debian/Ubuntu: apt install python3; Windows: python.org)' };
  const files = ['layerholm/ai', 'tests/python'].flatMap((dir) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.py')).map((f) => `${dir}/${f}`));
  const env = { PYTHONDONTWRITEBYTECODE: '1' };
  const syntax = await run(py, ['-B', '-c', PYTHON_SYNTAX, ...files], env);
  if (syntax.code !== 0) return syntax;
  const tests = await run(py, ['-B', '-m', 'unittest', 'discover', '-s', 'tests/python'], env);
  return { code: tests.code, out: `${syntax.out}${tests.out}`, ms: syntax.ms + tests.ms };
}

/**
 * Is TypeScript missing? (type-check.mjs reports that with return 2 and "NOT possible".)
 * @param {{ code: number, out: string }} r result of the type check
 * @returns {boolean}
 */
const typeMissing = (r) => r.code === 2 && /NOT possible/.test(r.out);

/**
 * Check names: global names of the browser scripts, identifiers with a double meaning (R26), German names of every kind (tools/german-all.mjs).
 * @returns {Promise<{ code: number, out: string, ms: number }>}
 */
async function namesCheck() {
  const globals = await nodeScript('tools/global-names.mjs', '--check');
  const ambiguous = await nodeScript('tools/ambiguous-names.mjs');
  const german = await nodeScript('tools/german-all.mjs');
  return { code: globals.code || ambiguous.code || german.code, out: `${globals.out}${ambiguous.out}${german.out}`, ms: globals.ms + ambiguous.ms + german.ms };
}

/**
 * Type check: first create the file list of the browser scripts from index.html so that a new file is checked at once (R16).
 * @returns {Promise<{ code: number, out: string, ms: number }>}
 */
async function typeCheck() {
  const list = await nodeScript('tools/browser-scripts.mjs');
  if (list.code !== 0) return list;
  const type = await nodeScript('tools/type-check.mjs');
  return { ...type, ms: type.ms + list.ms };
}

/**
 * Run one quick step.
 * @param {string} name step
 * @returns {Promise<{ code: number, out: string, ms: number, skipped?: string }>}
 */
async function fasterStep(name) {
  const table = {
    features: () => nodeScript('tools/check-features.mjs'),
    code: () => nodeScript('tools/code-check.mjs'),
    types: () => typeCheck(),
    names: () => namesCheck(),
    compare: () => nodeScript('layerholm/shared/sync-check.mjs'),
    selftest: () => nodeScript('tools/code-check-test.mjs'),
    python: () => pythonCheck(),
  };
  const r = await table[name]();
  if (name === 'types' && typeMissing(r)) return { ...r, code: 0, skipped: 'TypeScript is not set up (instructions: docs/tests-and-checks.md section 2)' };
  return r;
}

/**
 * Start the tests through the test runner; the output runs live.
 * @param {string} name "unit" or "tests"
 * @param {ReturnType<typeof optionsRead>} o options
 * @returns {Promise<{ code: number, out: string, ms: number }>}
 */
function testsRun(name, o) {
  const args = [path.join(ROOT, 'tests', 'all.mjs'), ...(name === 'unit' ? ['unit'] : o.testNames), ...(o.sequential ? ['--sequential'] : []),
    ...(o.noFonts ? ['--no-fonts'] : []), ...(o.show ? ['--show'] : [])];
  const t0 = Date.now();
  return new Promise((done) => {
    const p = treeSpawn(process.execPath, args, { cwd: ROOT, stdio: 'inherit', env: process.env });
    p.on('close', (code) => done({ code: code ?? 1, out: '', ms: Date.now() - t0 }));
    p.on('error', () => done({ code: 1, out: '', ms: Date.now() - t0 }));
  });
}

/**
 * Line from the output of a step that names the measured values after "must not rise):".
 * @param {string} out output
 * @returns {string}
 */
function stateLine(out) {
  const line = out.split(/\r?\n/).find((l) => /must not rise\):/.test(l));
  return line ? line.split('must not rise):')[1].trim() : '';
}

/**
 * Number of the justified exceptions (tools/code-exceptions.json).
 * @returns {number}
 */
function exceptionsNumber() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(HERE, 'code-exceptions.json'), 'utf8'));
    return (Array.isArray(j) ? j : j.exceptions || []).length;
  } catch { return 0; /* file missing or broken: the number is only decoration in the barometer, the code checker reports it itself */ }
}

/**
 * Sums for the debt barometer from the outputs of the steps.
 * @param {Record<string, { out: string }>} results results per step
 * @returns {string[]} lines to print (empty when code and types did not run)
 */
export function barometer(results) {
  const code = results.code ? stateLine(results.code.out) : '', type = results.types ? stateLine(results.types.out) : '';
  const lines = [code, type].filter(Boolean);
  if (code) lines.push(`justified exceptions ${exceptionsNumber()}`);
  const goals = results.code ? results.code.out.split(/\r?\n/).find((l) => l.startsWith('Goals: ')) : '';
  if (goals) lines.push(goals);
  return lines.length ? ['Debt barometer (must not rise):', ...lines.map((l) => `  ${l}`)] : [];
}

/**
 * What a red step shows: the findings first, then the end of everything else.
 * @param {string[]} lines output of the step
 * @returns {string[]}
 */
function redLines(lines) {
  const findings = lines.filter((l) => FINDING.test(l));
  const more = findings.length > MAX_FINDINGS ? [`… ${findings.length - MAX_FINDINGS} more findings (run with --show)`] : [];
  return [...findings.slice(0, MAX_FINDINGS), ...more, ...lines.filter((l) => !FINDING.test(l)).slice(-MAX_LINES_ERROR)];
}

/**
 * One line per step; when red, first the findings with their place, then the last lines of the rest.
 * @param {string} name step
 * @param {{ code: number, out: string, ms: number, skipped?: string }} r result
 * @param {boolean} show show everything
 * @returns {void}
 */
function report(name, r, show) {
  const status = r.skipped ? 'skipped' : (r.code === 0 ? 'green' : 'RED');
  const time = (r.ms / MS_PER_S).toFixed(1).padStart(WIDTH_TIME);
  console.log(`${status.padEnd(WIDTH_STATUS)} ${name.padEnd(WIDTH_NAME)} ${time} s${r.skipped ? `  - ${r.skipped}` : ''}`);
  if (!r.out || (r.code === 0 && !show)) return;
  const lines = r.out.split(/\r?\n/).filter((l) => l.trim() && !/\[(Exception:|factory function\])/.test(l)); // allowed exceptions are no errors
  console.log((show ? lines : redLines(lines)).map((l) => `    ${l}`).join('\n'));
}

/**
 * Run all chosen steps: first the quick ones, then (when everything is green or with --continue) the tests.
 * @param {Partial<ReturnType<typeof optionsRead>> & { required?: string[], quick?: typeof fasterStep, testRunner?: typeof testsRun }} [opt]
 *   options; required = steps that must never be skipped; quick/testRunner = replacement for the real runs (tests of the chain itself)
 * @returns {Promise<{ green: boolean, red: string[], skipped: string[], onlyMissing: boolean, results: Record<string, any> }>}
 */
export async function check(opt = {}) {
  const o = { ...optionsRead([]), ...opt };
  const steps = stepsChoose(o), results = {}, red = [], skipped = [];
  for (const name of steps.filter((s) => !TEST_STEPS.has(s))) {
    const r = results[name] = await (opt.quick || fasterStep)(name);
    report(name, r, o.show);
    if (r.skipped) skipped.push(name);
    if (r.code !== 0 || (r.skipped && (o.strict || (opt.required || []).includes(name)))) red.push(name);
  }
  const lines = barometer(results);
  if (lines.length) console.log(lines.join('\n'));
  for (const name of steps.filter((s) => TEST_STEPS.has(s))) await testStep(name, o, red, results, opt.testRunner || testsRun);
  return { green: red.length === 0, red, skipped, onlyMissing: red.every((s) => skipped.includes(s)), results };
}

/**
 * Run a test step or, when a quick check is red, do not start it.
 * @param {string} name unit | tests
 * @param {ReturnType<typeof optionsRead>} o options
 * @param {string[]} red red steps so far (is extended)
 * @param {Record<string, any>} results results (is extended)
 * @param {typeof testsRun} test runner for the tests
 * @returns {Promise<void>}
 */
async function testStep(name, o, red, results, test) {
  if (red.length && !o.continue) { console.log(`not started ${name}: fix the red check first (${red.join(', ')}); with --continue anyway`); return; }
  console.log(`--- ${name === 'unit' ? 'Unit tests' : 'Test scripts and unit tests'} (tests/all.mjs) ---`);
  const r = results[name] = await test(name, o);
  if (r.code !== 0) red.push(name);
}

/**
 * The whole output of every red step. The report shows only the last lines; a caller that stops because of the chain
 * (the package build) prints this, so the first line with the cause is not lost.
 * @param {{ red: string[], results: Record<string, { out: string }> }} chain result of check()
 * @returns {string}
 */
export const redOutput = (chain) => chain.red.map((name) => `--- ${name} ---\n${chain.results[name]?.out.trimEnd() || '(no output)'}`).join('\n');

/**
 * Call from the command line.
 * @param {string[]} argv arguments
 * @returns {Promise<number>} return code (0 green, 1 red, 2 wrong call or --strict with skipped steps)
 */
async function main(argv) {
  const o = optionsRead(argv);
  if (o.error) { console.error(`${o.error}. See the head of tools/check.mjs.`); return 2; }
  abortInstall(); // Ctrl+C, SIGTERM, SIGHUP: end all started steps together with their children
  sweepStale();
  runWatch(runTempBegin()); // one temp folder for this run and everything it starts, removed at the end (also when red or aborted)
  const t0 = Date.now();
  const r = await check(o);
  const duration = `${((Date.now() - t0) / MS_PER_S).toFixed(0)} s`;
  if (r.red.length && r.onlyMissing) {
    console.log(`\nResult: incomplete, ${r.red.join(', ')} missing (${duration})`);
    return 2;
  }
  if (r.red.length) { console.log(`\nResult: RED, ${r.red.join(', ')} (${duration})`); return 1; }
  if (r.skipped.length) console.log(`\nNot checked (skipped): ${r.skipped.join(', ')}; see the notes above.`);
  console.log(`\nResult: GREEN (${duration})`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
