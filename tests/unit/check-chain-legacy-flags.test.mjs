// german-all: allow legacy names (checks that the old German step name and switches of tools/check.mjs still work)
// R3, R16, R18: the combined command tools/check.mjs: order, "skipped" instead of red, tests only after green checks,
// file list of the browser type check from index.html, Python part only with Python. Call: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { barometer, optionsRead, check, pythonFind, pythonCheck, stepsChoose } from '../../tools/check.mjs';
import { configNew, scriptsOutIndex } from '../../tools/browser-scripts.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/**
 * Result of a step.
 * @param {number} code return code
 * @param {string} [out] output
 * @param {string} [skipped] reason
 * @returns {any}
 */
const result = (code, out = '', skipped) => ({ code, out, ms: 0, ...(skipped ? { skipped } : {}) });

test('R3: options: --only, --no-tests, --sequential and wrong input', () => {
  assert.deepEqual(stepsChoose(optionsRead([])), ['features', 'code', 'types', 'names', 'compare', 'selftest', 'python', 'tests']);
  assert.deepEqual(stepsChoose(optionsRead(['--no-tests'])), ['features', 'code', 'types', 'names', 'compare', 'selftest', 'python']);
  assert.deepEqual(stepsChoose(optionsRead(['--only', 'types'])), ['types']);
  assert.deepEqual(stepsChoose(optionsRead(['--only', 'code,unit'])), ['code', 'unit']);
  const o = optionsRead(['--only', 'tests:sec+ssrf', '--sequential']);
  assert.deepEqual([o.testNames, o.sequential, o.error], [['sec', 'ssrf'], true, '']);
  assert.match(optionsRead(['--only', 'nonsense']).error, /Unknown area "nonsense"/);
  assert.match(optionsRead(['--gibberish']).error, /Unknown option "--gibberish"/);
});

test('R3: a red quick step stops the tests; counterproof: without red they run', async () => {
  const started = [];
  /**
   * Test runner dummy: remembers what was started.
   * @param {string} name step
   * @returns {Promise<any>}
   */
  const runTest = async (name) => { started.push(name); return result(0); };
  const red = await check({ quick: (n) => result(n === 'code' ? 1 : 0, 'error in a file'), testRunner: runTest });
  assert.deepEqual(red.red, ['code']);
  assert.equal(red.green, false);
  assert.deepEqual(started, [], 'tests must not start while a check is red');
  const on = await check({ quick: (n) => result(n === 'code' ? 1 : 0), testRunner: runTest, continue: true });
  assert.deepEqual(started, ['tests'], '--continue starts them anyway');
  assert.deepEqual(on.red, ['code']);
  const green = await check({ quick: () => result(0), testRunner: runTest });
  assert.equal(green.green, true);
  assert.deepEqual(started, ['tests', 'tests']);
});

test('R3: a red test run makes the chain red', async () => {
  const r = await check({ quick: () => result(0), testRunner: async () => result(1) });
  assert.deepEqual(r.red, ['tests']);
});

test('R3: a skipped step is not red, with --strict or as required it is (and then "onlyMissing")', async () => {
  /**
   * Step dummy: TypeScript is missing.
   * @param {string} n step
   * @returns {any}
   */
  const fast = (n) => (n === 'types' ? result(0, '', 'TypeScript is not set up') : result(0));
  const tolerant = await check({ quick: fast, noTests: true });
  assert.equal(tolerant.green, true);
  assert.deepEqual(tolerant.skipped, ['types']);
  const strict = await check({ quick: fast, noTests: true, strict: true });
  assert.deepEqual([strict.green, strict.red, strict.onlyMissing], [false, ['types'], true]);
  const required = await check({ quick: fast, noTests: true, required: ['types'] });
  assert.deepEqual(required.red, ['types']);
  const realRed = await check({ quick: (n) => (n === 'code' ? result(1) : fast(n)), noTests: true, strict: true });
  assert.equal(realRed.onlyMissing, false, 'a real error stays return code 1');
});

test('R3: debt barometer shows the sums of code and types; without these steps nothing', () => {
  const code = 'State (must not rise): magic numbers 5 · one-liners without JSDoc 6';
  const type = 'Type state (must not rise): noImplicitAny 7 · strictNullChecks 8';
  const lines = barometer({ code: { out: code }, types: { out: type } }).join('\n');
  for (const part of ['magic numbers 5', 'one-liners without JSDoc 6', 'noImplicitAny 7', 'strictNullChecks 8', 'justified exceptions']) assert.ok(lines.includes(part), part);
  assert.deepEqual(barometer({}), []);
});

test('R22/R23: the barometer names the line "Goals:" (factories, long files) from the code report', () => {
  const goals = 'Goals: factories > 150 lines 86 (goal 70, still 16 above) · of them > 250 lines 23 · files > 1100 lines 4';
  const code = `State (must not rise): magic numbers 5\n${goals}`;
  assert.ok(barometer({ code: { out: code } }).join('\n').includes(goals));
  assert.ok(!barometer({ code: { out: 'State (must not rise): magic numbers 5' } }).join('\n').includes('Goals:'), 'counterproof: without the line no goals');
});

test('R3 on the real repository: --only selftest is green (return 0), a wrong area gives 2', () => {
  /**
   * check.mjs as its own process.
   * @param {string[]} args arguments
   * @returns {import('node:child_process').SpawnSyncReturns<string>}
   */
  const run = (args) => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'check.mjs'), ...args], { encoding: 'utf8', timeout: 300000 });
  const good = run(['--only', 'selftest']);
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /green\s+selftest/);
  assert.match(good.stdout, /Result: GREEN/);
  const old = run(['--only', 'selbsttest']);
  assert.equal(old.status, 0, 'old step name still works');
  const bad = run(['--only', 'nonsense']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /Unknown area/);
});

test('R18: without Python the Python part is skipped and names what is missing (never red)', async () => {
  assert.equal(pythonFind({ LAYERHOLM_PYTHON: path.join(os.tmpdir(), 'no-such-python') }), null);
  const before = process.env.LAYERHOLM_PYTHON;
  process.env.LAYERHOLM_PYTHON = path.join(os.tmpdir(), 'no-such-python');
  try {
    const r = await pythonCheck();
    assert.equal(r.code, 0);
    assert.match(r.skipped || '', /python3\/python missing .*apt install python3/);
  } finally {
    if (before === undefined) delete process.env.LAYERHOLM_PYTHON; else process.env.LAYERHOLM_PYTHON = before;
  }
});

test('R18: the Python files that are checked exist, and the test folder holds the check', () => {
  const ai = fs.readdirSync(path.join(ROOT, 'layerholm', 'ai')).filter((f) => f.endsWith('.py'));
  assert.deepEqual(ai.sort(), ['bridge.py', 'extract_order.py', 'parsers.py']);
  assert.ok(fs.existsSync(path.join(ROOT, 'tests', 'python', 'test_ai.py')));
});

// source guard: tsconfig.browser.json in git must match index.html; the two functions under test get the real files and their results are checked
test('R16: the file list of the browser type check comes from index.html: new file, counterproof, vendor/ and gen/ are missing', () => {
  const html = fs.readFileSync(path.join(ROOT, 'layerholm', 'public', 'index.html'), 'utf8');
  const config = fs.readFileSync(path.join(ROOT, 'tools', 'type-check', 'tsconfig.browser.json'), 'utf8');
  const scripts = scriptsOutIndex(html);
  assert.ok(!scripts.some((s) => s.startsWith('vendor/') || s.startsWith('gen/')));
  assert.equal(configNew(config, scripts), config, 'current state: the file in git fits index.html');
  const withNew = configNew(config, [...scripts, 'new-sample-file.js']);
  assert.ok(withNew && withNew.includes('"../../layerholm/public/new-sample-file.js"'), 'the new file comes into the list');
  assert.notEqual(withNew, config);
  assert.equal(JSON.parse(withNew || '{}').files.at(-1), '../../layerholm/public/new-sample-file.js', 'result stays valid JSON, order as in index.html');
  assert.equal(configNew('{ "files": 1 }', scripts), null, 'without a files list: no result');
});

/**
 * A copy of tools/ in which browser-scripts.mjs and type-check.mjs only note that they ran.
 * @param {number} listCode exit code of the stand-in that creates the file list
 * @returns {{ code: number|null, ran: string[] }} result of `check.mjs --only types` in that copy
 */
function typesStep(listCode) {
  const root = tempDir('lh-check-'), log = path.join(root, 'ran.txt');
  fs.cpSync(path.join(ROOT, 'tools'), path.join(root, 'tools'), { recursive: true });
  for (const [name, code] of [['browser-scripts', listCode], ['type-check', 0]]) {
    fs.writeFileSync(path.join(root, 'tools', `${name}.mjs`), `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(log)}, '${name}\\n');\nprocess.exit(${code});\n`);
  }
  const r = spawnSync(process.execPath, [path.join(root, 'tools', 'check.mjs'), '--only', 'types'], { encoding: 'utf8', timeout: 60000 });
  return { code: r.status, ran: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [] };
}

test('R16: the step "types" creates the file list from index.html first; without it the type check does not run', () => {
  assert.deepEqual(typesStep(0), { code: 0, ran: ['browser-scripts', 'type-check'] });
  assert.deepEqual(typesStep(2), { code: 1, ran: ['browser-scripts'] });
});

test('E1c-a: the old German switches (--ohne-tests, --nur, --nacheinander) act like the English ones; a typo stays unknown', () => {
  assert.deepEqual(stepsChoose(optionsRead(['--ohne-tests'])), stepsChoose(optionsRead(['--no-tests'])));
  const o = optionsRead(['--nur', 'tests:sec+ssrf', '--nacheinander']);
  assert.deepEqual([o.testNames, o.sequential, o.error], [['sec', 'ssrf'], true, '']);
  assert.match(optionsRead(['--ohne-testz']).error, /Unknown option/);
});
