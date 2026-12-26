// No new test may check behaviour by reading source text (tools/test-source-checks.mjs). Run: node --test tests/unit/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STATE_FILE, risen, sourceChecks, typescript, unmarkedChecks } from '../../tools/test-source-checks.mjs';

const ts = typescript();
const skip = ts ? false : 'TypeScript not found (see tools/type-check.mjs)';

/** A made-up test file that reads an app file; the reads are built from parts so that this file does not count itself. */
const HEAD = "const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');\nconst js = read('layerholm/public/a.js');\n";
/** Lines with a finding in this made-up file. @param {string} body @returns {boolean[]} marked, per finding */
const marks = (body) => sourceChecks('x.test.mjs', HEAD + body, ts).map((c) => c.marked);

test('a check on source text is found, also through helpers, lists and loops', { skip }, () => {
  assert.deepEqual(marks("assert.match(js, /x/);"), [false]);
  assert.deepEqual(marks("ok(read('layerholm/public/b.js').includes('x'), 'm');"), [false]);
  assert.deepEqual(marks("for (const t of [js]) assert.ok(t.length > 1);"), [false]);
  assert.deepEqual(marks("const part = js.slice(1); assert.equal(part.split('a').length, 2);"), [false]);
});

test('running the code and reading test data do not count', { skip }, () => {
  assert.deepEqual(marks("const f = vm.runInNewContext(js); assert.equal(f(1), 2);"), []);
  assert.deepEqual(marks("assert.equal(fs.readFileSync(path.join(s.data, 'x.json'), 'utf8'), '1');"), []);
  assert.deepEqual(marks("assert.equal(total, 3, js);"), [], 'the message is not the condition');
});

test('a program run over a project file is behaviour, reading in the same helper is not', { skip }, () => {
  const bash = "const sh = (t) => spawnSync('bash', ['-c', t], { timeout: 5000 }).stdout;\n";
  assert.deepEqual(marks(`${bash}assert.equal(sh(js), 'ok');`), []);
  assert.deepEqual(marks("const run = (t) => { const r = spawnSync('bash', ['-c', js], { timeout: 5000 }); return r; };\nassert.equal(run(1).status, 0);"), []);
  assert.deepEqual(marks("const out = execFileSync('git', ['log', 'layerholm'], { timeout: 5000 });\nassert.match(out, /x/);"), []);
  assert.deepEqual(marks("const all = () => String(execFileSync('git', ['ls-files'], { timeout: 5000 })).split('\\n').map((f) => read(f));\nassert.ok(all().length);"), [false]);
  assert.deepEqual(marks("assert.ok(/x/.exec(js));"), [false], 'a regular expression on the text stays a source check');
  assert.deepEqual(marks("const has = (w) => { execFileSync('x', [], { timeout: 5000 }); return js.includes(w); };\nassert.ok(has('a'));"), [false]);
});

test('app functions, API calls and test functions built on a program run answer with behaviour', { skip }, () => {
  const app = "import { pick } from '../../layerholm/lib/a.js';\n";
  assert.deepEqual(marks(`${app}assert.equal(pick(js), 1);`), []);
  assert.deepEqual(marks("import { strip } from '../../tools/a.mjs';\nassert.ok(strip(js));"), [false], 'a tool may only rewrite the text');
  assert.deepEqual(marks("const call = client(s.H);\nconst r = await call('POST', 'x', js);\nassert.equal(r.status, 200);"), []);
  const nested = "const sh = (t) => spawnSync('bash', [t], { timeout: 5000 }).stdout;\nconst twice = (t) => sh(sh(t));\n";
  assert.deepEqual(marks(`${nested}assert.equal(twice(js), 'ok');`), []);
  assert.deepEqual(marks("assert.equal(await page.inPage(js), 1);\nassert.ok(await page.open(js, 'x'));"), [], 'the browser answers');
  assert.deepEqual(marks("const get = async (u) => (await fetch(u)).status;\nassert.equal(await get(js), 200);"), []);
});

test('files below a temp folder are test data, a path variable counts only where it is declared', { skip }, () => {
  const dir = "const dir = tempDir('x-');\n";
  assert.deepEqual(marks(`${dir}const file = path.join(dir, 'server.js');\nassert.equal(fs.readFileSync(file, 'utf8'), '1');`), []);
  assert.deepEqual(marks(`${dir}assert.equal(fs.readFileSync(path.join(dir, 'lib', 'a.js'), 'utf8'), '1');`), []);
  const one = "test('a', () => { const file = path.join(ROOT, 'layerholm/a.js'); });\n";
  const two = `${one}test('b', () => { const file = other(); assert.match(fs.readFileSync(file, 'utf8'), /x/); });`;
  assert.deepEqual(marks(two), []);
  assert.deepEqual(marks("const file = path.join(ROOT, 'layerholm/a.js');\nassert.match(fs.readFileSync(file, 'utf8'), /x/);"), [false]);
});

test('a data file whose name starts like a project folder is not that folder', { skip }, () => {
  assert.deepEqual(marks("const { dir } = world();\nassert.equal(fs.readFileSync(path.join(dir, 'gateway-capsules.json'), 'utf8'), '1');"), []);
  assert.deepEqual(marks("assert.equal(fs.readFileSync(path.join(x, 'gateway.env'), 'utf8'), '1');"), []);
  assert.deepEqual(marks("assert.equal(fs.readFileSync(path.join(x, 'gateway', 'a.js'), 'utf8'), '1');"), [false]);
  assert.deepEqual(marks("assert.equal(fs.readFileSync('x/gateway/a.js', 'utf8'), '1');"), [false]);
});

/** Findings in a made-up unit test that imports from a real helper module. @param {string} body @returns {number} */
const hits = (body) => sourceChecks('unit/x.test.mjs', body, ts).length;

test('source text and project paths handed over by a helper module count, its test folders do not', { skip }, () => {
  assert.equal(hits("import { SCRIPT } from './docker-entrypoint.helpers.mjs';\nassert.match(SCRIPT, /x/);"), 1);
  const src = "import { APP_SRC } from './rollback-fixture.mjs';\n";
  assert.equal(hits(`${src}assert.match(fs.readFileSync(path.join(APP_SRC, 'install.sh'), 'utf8'), /x/);`), 1);
  const env = "import { read, environment } from './docker-entrypoint.helpers.mjs';\nconst u = environment();\n";
  assert.equal(hits(`${env}const dir = path.join(u.data, 'gateway');\nassert.equal(read(path.join(dir, 'gateway.db')), 'DB');`), 0);
  assert.equal(hits(`${env}assert.match(read('layerholm/install.sh'), /x/);`), 1);
});

test('a reader that gets the folder or file from its caller is judged at the call, a list of project files by its items', { skip }, () => {
  const at = "const first = (app) => fs.readFileSync(path.join(app, 'server.js'), 'utf8').split('\\n')[0];\n";
  assert.deepEqual(marks(`${at}assert.equal(first(r.app), 'new');`), []);
  assert.deepEqual(marks(`${at}assert.equal(first(path.join(ROOT, 'layerholm')), 'new');`), [false]);
  assert.deepEqual(marks("for (const f of ['README.md', 'x']) assert.ok(fs.readFileSync(f, 'utf8'));"), [false]);
  const made = "const world = () => { const tmp = tempDir('x-'); const tsv = `${tmp}/layerholm/a.tsv`; return { env: fs.readFileSync(tsv, 'utf8') }; };\n";
  assert.deepEqual(marks(`${made}assert.equal(world().env, '1');`), []);
});

test('a marker with a reason counts, without a reason it does not', { skip }, () => {
  assert.deepEqual(marks("assert.match(js, /x/); // source guard: name is gone"), [true]);
  assert.deepEqual(marks("// source guard: link contract\nassert.match(js, /x/);"), [true]);
  assert.deepEqual(marks("// source guard: texts\ntest('t', () => {\n  assert.match(js, /x/);\n});"), [true]);
  assert.deepEqual(marks("// source guard:\nassert.match(js, /x/);"), [false]);
  assert.deepEqual(marks("// source guard: a\nassert.match(js, /x/);\nassert.match(js, /y/);"), [true, false], 'a marker covers one statement');
});

test('more unmarked checks than recorded are reported', () => {
  assert.equal(risen({ 'a.test.mjs': [{ line: 1 }] }, {}).length, 1);
  assert.equal(risen({ 'a.test.mjs': [{ line: 1 }] }, { 'a.test.mjs': 1 }).length, 0);
});

// source guard: the recorded counts in tools/test-source-state.json are the thing this test compares with
test('no test file has more unmarked source checks than recorded', { skip }, () => {
  assert.deepEqual(risen(unmarkedChecks(ts), JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))), []);
});
