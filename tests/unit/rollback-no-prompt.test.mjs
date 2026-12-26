// Way back without a password (bt12d3-2): a hidden console (Windows setup /VERYSILENT) reports stdin.isTTY = true, so the tool used to ask for
// the password in an invisible window and hung forever. Now an explicit switch (--no-prompt / LAYERHOLM_NO_PROMPT=1) means "never ask", and the
// question itself has a time limit. The tool runs in a child whose stdin looks like a TTY and is never answered.
// Counter-check: without the switch handling (old secretGet) the --no-prompt cases run into the test time limit (status null).
// Run: node --test tests/unit/rollback-no-prompt.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { dataAfterUpdate, versionFolders } from './rollback-fixture.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

const TOOL = pathToFileURL(path.join(import.meta.dirname, '..', '..', 'layerholm', 'lib', 'db', 'names-rollback.js')).href;
const ISS = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'tools', 'windows', 'layerholm.iss'), 'utf8');
const SCRIPT = path.join(import.meta.dirname, '..', '..', 'tools', 'windows', 'rollback-windows.ps1');
const WINDOWS = process.platform === 'win32';
const LIMIT_MS = 15000;

/**
 * Run the tool with a fake TTY on stdin that nobody answers.
 * @param {string[]} extra switches after --data/--previous
 * @param {Record<string,string>} env extra environment
 * @returns {Promise<{ status: number|null, out: string, ms: number }>} status null = killed by the time limit
 */
async function runFakeTty(extra, env = {}) {
  const root = tempDir('lh-np-'), data = path.join(root, 'data'), app = path.join(root, 'app'), alt = path.join(root, 'app.old');
  for (const d of [data, app, alt]) fs.mkdirSync(d, { recursive: true });
  versionFolders(app, alt, false);
  const live = await dataAfterUpdate(data, true);
  const before = fs.readFileSync(live);
  const args = JSON.stringify(['--data', data, '--previous', alt, ...extra]);
  const harness = `process.stdin.isTTY = true; const { main } = await import(${JSON.stringify(TOOL)});\nprocess.exitCode = await main(${args}); process.exit();`;
  const started = Date.now();
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', harness],
    { env: { ...process.env, LAYERHOLM_BACKUP_PASSWORD: '', ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (b) => { out += b; }); child.stderr.on('data', (b) => { out += b; });
  const status = await new Promise((resolve) => {
    const kill = setTimeout(() => { child.kill(); resolve(null); }, LIMIT_MS);
    child.on('close', (code) => { clearTimeout(kill); resolve(code); });
  });
  child.stdin.destroy();
  assert.ok(before.equals(fs.readFileSync(live)), 'database untouched');
  return { status, out, ms: Date.now() - started };
}

test('--no-prompt: fake TTY, encrypted copy, no password: exit 5 within seconds, no question', async () => {
  const r = await runFakeTty(['--yes', '--no-prompt']);
  assert.equal(r.status, 5, r.out);
  assert.ok(r.ms < 10000, `took ${r.ms} ms`);
  assert.doesNotMatch(r.out, /Passwort \(oder Wiederherstellungscode\)/);
});

test('LAYERHOLM_NO_PROMPT=1 works like the switch (--auto as the setup passes it)', async () => {
  const r = await runFakeTty(['--auto'], { LAYERHOLM_NO_PROMPT: '1' });
  assert.equal(r.status, 5, r.out);
});

test('without the switch the question has a time limit: exit 5 after LAYERHOLM_PROMPT_TIMEOUT_S, no endless wait', async () => {
  const r = await runFakeTty(['--yes'], { LAYERHOLM_PROMPT_TIMEOUT_S: '2' });
  assert.match(r.out, /Passwort \(oder Wiederherstellungscode\)/, 'interactive terminals are still asked');
  assert.equal(r.status, 5, r.out);
});

/**
 * Run the real way-back script after a failed update (-Auto) with a stand-in for node that writes down its arguments.
 * @param {string[]} flags further switches of the script
 * @returns {{ status: number|null, calls: string[] }} exit code and the argument line of every call of the tool
 */
function scriptCalls(flags) {
  const root = tempDir('lh-ps-'), data = path.join(root, 'data'), tool = path.join(root, 'app', 'lib', 'db');
  for (const d of [data, tool, path.join(root, 'app.old')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(tool, 'names-rollback.js'), "// knows '--previous'\n");
  fs.writeFileSync(path.join(root, 'app.old', 'server.js'), ''); // a previous version without the new names
  fs.writeFileSync(path.join(root, 'node.cmd'), '@echo %* >> "%~dp0node.log"\r\n@exit /b 0\r\n');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Program', root, '-Node', path.join(root, 'node.cmd'),
    '-Data', data, '-Auto', ...flags], { encoding: 'utf8', timeout: 120000 });
  const log = path.join(root, 'node.log');
  return { status: r.status, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split(/\r?\n/) : [] };
}

test('the way-back script turns -NoPrompt into --no-prompt for every call of the tool, without it nothing is added', { skip: !WINDOWS && 'Windows script' }, () => {
  const silent = scriptCalls(['-NoPrompt']);
  assert.equal(silent.status, 20, 'data restored');
  assert.equal(silent.calls.length, 2, silent.calls.join(' | '));
  assert.ok(silent.calls.every((c) => / --no-prompt(\s|$)/.test(c)), silent.calls.join(' | '));
  const window = scriptCalls([]);
  assert.equal(window.calls.length, 2, window.calls.join(' | '));
  assert.ok(window.calls.every((c) => !c.includes('--no-prompt')), window.calls.join(' | '));
});

// source guard: Inno Setup code of the installer, which cannot be built or run here; it has to hand -NoPrompt to the script only in the silent run
test('the setup passes -NoPrompt in the silent run only', () => {
  const call = ISS.slice(ISS.indexOf('function NamesBack'), ISS.indexOf('function VersionRollBack'));
  assert.match(call, /if WizardSilent then begin Shown := SW_HIDE; Question := ' -NoPrompt'; end else begin Shown := SW_SHOWNORMAL; Question := ''; end/);
  assert.match(call, /-Auto' \+ Question/);
});
