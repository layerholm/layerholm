// Shared practice runner of the install swap checks (install-swap.test.mjs and install-swap-legacy.test.mjs): the install.sh parts, stubs and runner.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';

export const SCRIPT = fs.readFileSync(process.env.INSTALL_SH || new URL('../../layerholm/install.sh', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const START = SCRIPT.indexOf('if [ "$SRC_DIR" != "$APP_DIR" ]; then');
export const BLOCK = SCRIPT.slice(START, SCRIPT.indexOf('\nfi\n', START) + '\nfi\n'.length);
const R0 = SCRIPT.indexOf('# ---- Start check and rollback');
const R1 = SCRIPT.indexOf('# ---- End start check');
if (R0 < 0 || R1 < 0) throw new Error('install.sh: Abschnitt „Start-Prüfung und Rückweg“ fehlt (BT10-01)');
export const REGION = SCRIPT.slice(R0, R1);
// data folder renaming (bt12d3-1): the functions from install.sh that the swap block calls after the trial start. An older install.sh
// (counter-test) has no such section; there the renaming sits as plain lines in front of the block, and they run in front of it here too.
const D0 = SCRIPT.indexOf('data_dirs_prepare() {'), D1 = SCRIPT.indexOf('# ---- End data folders');
const DIRS = SCRIPT.slice(D0, D1 >= 0 ? D1 : START);
export const BASH = spawnSync('bash', ['-c', 'echo ok'], { timeout: 300000, encoding: 'utf8' }).stdout?.trim() === 'ok';
export const CURL = BASH && spawnSync('bash', ['-c', 'curl --version'], { timeout: 300000, encoding: 'utf8' }).status === 0;
/**
 * Runs a bash script from a file (the command line is limited to ~32,000 characters on Windows, the script is longer).
 * @param {string} text script text
 * @param {NodeJS.ProcessEnv} [env] Environment
 * @returns {import('node:child_process').SpawnSyncReturns<string>}
 */
export function bashText(text, env) {
  const d = tempDir('lh-sh-');
  const f = path.join(d, 'run.sh');
  fs.writeFileSync(f, text);
  return spawnSync('bash', [f.split(path.sep).join('/')], { timeout: 300000, encoding: 'utf8', env: env || process.env });
}
/**
 * Starts a small HTTP server in its own process (spawnSync blocks the event loop of the test) on a port the OS chooses.
 * Resolves as soon as the server reports its port or the process ends (port null, e.g. no IPv6 loopback): no fixed waiting time, so a slow start under load cannot matter.
 * @param {string} host loopback address to listen on
 * @param {number} [crashMs] milliseconds after listening until the process exits with 1 (0 = never)
 * @returns {Promise<{ port: number|null, code: number|null, kill: () => Promise<void> }>}
 */
export async function startServer(host, crashMs = 0) {
  const { spawn } = await import('node:child_process');
  const crash = crashMs ? `setTimeout(()=>process.exit(1),${crashMs});` : '';
  const js = `const s=require('http').createServer((q,r)=>r.end('ok')).listen(0,'${host}',()=>{console.log(s.address().port);${crash}}).on('error',()=>process.exit(3))`;
  const child = spawn(process.execPath, ['-e', js], { stdio: ['ignore', 'pipe', 'ignore'] });
  let ended = false;
  const state = { port: /** @type {number|null} */ (null), code: /** @type {number|null} */ (null),
    // resolves when the process has really ended (so a later "nobody listens" check cannot race the shutdown)
    kill: () => new Promise((done) => { if (ended) { done(undefined); return; } child.once('exit', () => done(undefined)); child.kill(); }) };
  child.once('exit', () => { ended = true; });
  await new Promise((resolve) => {
    child.stdout.once('data', (d) => { state.port = Number(String(d).trim()); resolve(undefined); });
    child.once('exit', (c) => { state.code = c; resolve(undefined); });
  });
  return state;
}

/**
 * Port of the check: real = 0 (the checker reads the port from the start line), otherwise port 9 (discard), where nobody ever listens.
 * @param {{ real?: boolean }} fall
 * @returns {string}
 */
const checkPort = ({ real }) => (real ? '0' : '9');

/**
 * A path with forward slashes (for bash).
 * @param {string} p Path
 * @returns {string}
 */
export const slash = (p) => p.replace(/\\/g, '/');

// Stub helper: start the version in <folder> and wait until /health answers (return value 0) or it ends / time is up
const CHECKER = `import { spawn } from 'node:child_process';
const [dir, sek] = process.argv.slice(2);
// PORT=0: das Programm wählt selbst, der Prüfer liest den Port aus seiner Startzeile (ein vorher freigegebener Port könnte inzwischen einem anderen gehören)
const k = spawn(process.execPath, ['server.js'], { cwd: dir, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'ignore'] });
let aus = false, port = 0; k.on('exit', () => { aus = true; });
k.stdout.on('data', (d) => { const m = /Port (\\d+)/.exec(String(d)); if (m) port = Number(m[1]); });
let ok = false;
for (const bis = Date.now() + Number(sek) * 1000; Date.now() < bis && !aus;) {
  try { if (port && (await fetch('http://127.0.0.1:' + port + '/health')).ok) { ok = true; break; } } catch { /* noch nicht bereit */ }
  await new Promise((r) => setTimeout(r, 150)); // polling step of the script
}
k.kill(); process.exit(ok ? 0 : 1);
`;

/**
 * Source text of a small startable server.js (answers every request with 200).
 * @param {string} marker Marker of the version ("old"/"new"), stored as a comment in server.js
 * @param {boolean} needsModule server.js imports ./lib/required.js
 */
export const serverJs = (marker, needsModule) => `// ${marker}\n${needsModule ? "import './lib/required.js';\n" : ''}import http from 'node:http';\n`
  + "const srv = http.createServer((q, s) => s.end('ok'));\n"
  + "srv.listen(Number(process.env.PORT), process.env.HOST || '127.0.0.1', () => console.log('Port ' + srv.address().port));\n";

/** Program folders of the current version */
const PROGRAM_FOLDERS = ['public', 'lib', 'ai', 'shared', 'legacy'];

/**
 * Creates a version (all program parts) in a folder.
 * @param {string} dir target folder
 * @param {string} version Marker ("old"/"new")
 * @param {boolean|undefined} real real, startable server.js instead of text files
 * @param {boolean} withoutModule server.js imports ./lib/required.js, which does not exist
 * @param {string[]} [folders] program folders of the version (default: the current ones)
 */
export function versionCreate(dir, version, real, withoutModule, folders = PROGRAM_FOLDERS) {
  // a current version carries the marker of the folder names (shared/install-folders.txt)
  if (folders === PROGRAM_FOLDERS) {
    fs.mkdirSync(path.join(dir, 'shared'), { recursive: true }); fs.writeFileSync(path.join(dir, 'shared', 'install-folders.txt'), 'x');
    // and the marker of every version since the beta, without which the way back refuses it
    fs.mkdirSync(path.join(dir, 'lib', 'db'), { recursive: true }); fs.writeFileSync(path.join(dir, 'lib', 'db', 'names-migration.js'), 'export const NAMES_VERSION = 23;\n');
  }
  for (const d of folders) {
    fs.mkdirSync(path.join(dir, d), { recursive: true }); fs.writeFileSync(path.join(dir, d, 'a.js'), version);
  }
  for (const f of ['server.js', 'package.json', 'LICENSE', 'NOTICE', 'THIRD-PARTY.md', 'VERSION']) fs.writeFileSync(path.join(dir, f), version);
  if (!real) return;
  fs.writeFileSync(path.join(dir, 'server.js'), serverJs(version, withoutModule));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  if (!withoutModule) fs.writeFileSync(path.join(dir, 'lib', 'required.js'), `export default '${version}';\n`);
}

/**
 * Creates source (new version) and target (old version), runs the block.
 * @param {{ lacksIt?: string, swapFails?: boolean, errorAfter?: boolean, real?: boolean, freshWithoutModule?: boolean, oldBroken?: boolean,
 *   probe?: boolean, signal?: boolean, start?: 'new'|'old'|'back', first?: boolean, previousVersion?: boolean, sameVersion?: boolean, oldRest?: boolean,
 *   serviceName?: boolean, oldFolders?: string[], halfNew?: boolean, dataFile?: string }} fall
 *   lacksIt: this part is missing in the source; swapFails: mv of lib into the target fails; errorAfter: after the swap one more
 *   command fails (Samba, apt); real: real server.js (startable) instead of text files; freshWithoutModule: the new version imports a module
 *   that is missing; oldBroken: the old version does not start either; probe: enable the pre-check; start: after the swap restart and
 *   after_start (new), the old flow with immediate deletion of .alt (old) or --rollback (back); first: first install;
 *   previousVersion: target already has a .vorige; sameVersion: target has the same version as the source; oldRest: an .alt ("rest") from
 *   an aborted update is present; serviceName: create old service file (.service.old) and new service file;
 *   oldFolders: program folders of the previous version (and of the .alt remains); halfNew: the previous version already has the current
 *   folders (update half swapped); dataFile: file below the data folder to create (path relative to it)
 * @returns {{ status: number|null, app: string, tmp: string, log: string, outText: string }}
 */
export function run(fall) {
  const tmp = tempDir('lh-install-');
  const src = path.join(tmp, 'src'), app = path.join(tmp, 'app');
  versionCreate(src, 'new', fall.real, !!fall.freshWithoutModule);
  if (fall.first) fs.mkdirSync(app, { recursive: true });
  else versionCreate(app, fall.sameVersion ? 'new' : 'old', fall.real, !!fall.oldBroken, fall.halfNew ? undefined : fall.oldFolders);
  if (fall.oldRest) versionCreate(`${app}.old`, 'rest', fall.real, false, fall.oldFolders);
  if (fall.serviceName) { fs.writeFileSync(path.join(tmp, 'unit.service'), 'new-unit-file'); fs.writeFileSync(`${app}.service.old`, 'old-unit-file'); }
  if (fall.previousVersion || fall.start === 'back') {
    // .previous = version before "old"
    const v = `${app}.previous`; fs.mkdirSync(path.join(v, 'lib'), { recursive: true });
    fs.mkdirSync(path.join(v, 'shared')); fs.writeFileSync(path.join(v, 'shared', 'install-folders.txt'), 'x');
    fs.writeFileSync(path.join(v, 'server.js'), serverJs('beforeprevious', false)); fs.writeFileSync(path.join(v, 'VERSION'), 'beforeprevious');
    fs.writeFileSync(path.join(v, 'package.json'), '{"type":"module"}');
  }
  if (fall.dataFile) {
    fs.mkdirSync(path.dirname(path.join(tmp, 'data', fall.dataFile)), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'data', fall.dataFile), 'x');
  }
  if (fall.lacksIt) fs.rmSync(path.join(src, fall.lacksIt), { recursive: true });
  return bashRun(fall, tmp, src, app);
}

/** A machine with Layerholm installed has the app user, but it may not read the private folder of this test (the switch itself: install-preflight-user.test.mjs) */
const NO_APP_USER = 'id() { [ "${1:-}" != "$NAME" ] && command id "$@"; }';
/** Search path of a run: fake commands of the test (LH_FAKE_BIN) first, as node can lie in /usr/bin next to the real ones. @returns {string} */
const searchPath = () => [process.env.LH_FAKE_BIN, path.dirname(process.execPath), process.env.PATH].filter(Boolean).join(path.delimiter);

/**
 * Assembles the bash script from header, start check, stubs and block and runs it.
 * @param {Parameters<typeof run>[0]} fall Case description as in run()
 * @param {string} tmp Temp folder of the case
 * @param {string} src Folder of the new version
 * @param {string} app Program folder (old version)
 * @returns {{ status: number|null, app: string, tmp: string, log: string, outText: string }}
 */
export function bashRun(fall, tmp, src, app) {
  const log = path.join(tmp, 'systemctl.log');
  const checker = path.join(tmp, 'checker.mjs');
  fs.writeFileSync(checker, CHECKER);
  const port = checkPort(fall);
  const head = [
    `set -euo pipefail\n${NO_APP_USER}`,
    `SRC_DIR='${slash(src)}'; APP_DIR='${slash(app)}'; DATA_DIR='${slash(tmp)}/data'; NAME=layerholm; ENV_FILE='${slash(tmp)}/env'`,
    `systemctl() { echo "$*" >> '${slash(log)}'; }`,
    fall.swapFails ? 'mv() { case "$1" in "$NEW_DIR"/lib) return 1;; esac; command mv "$@"; }' : '',
  ].join('\n');
  // Health check stub (no systemd): really start the version; with fall.signal the update gets SIGTERM during the check
  const stub = fall.signal ? 'healthy() { kill -TERM $$; return 0; }' : fall.real ? `healthy() { node '${slash(checker)}' "$APP_DIR" "$2"; }` : '';
  const end = fall.start === 'new' ? `\nsystemctl restart "$NAME"\nafter_start '${port}'\n`
    : fall.start === 'old' ? '\nsystemctl restart "$NAME"\nrm -rf "$APP_DIR.old"\nUPDATE_RUNNING=0\n'
      : fall.start === 'back' ? `\nrestore_previous '${port}'\n`
        // End of script without error: in the real script after_start has already set UPDATE_RUNNING to 0
        : (fall.errorAfter ? '\nfalse\n' : '\nUPDATE_RUNNING=0\n');
  const parts = [head, REGION, DIRS, stub, fall.start === 'back' ? '' : BLOCK, end];
  const env = { ...process.env, PATH: searchPath(),
    NO_PROBE: fall.probe ? '0' : '1', PROBE_SECONDS: '6', STABLE_SECONDS: '2', UPDATE_LOG: path.join(tmp, 'update.log'),
    UNIT_FILE: path.join(tmp, 'unit.service') };
  const r = bashText(parts.join('\n'), env);
  return { status: r.status, app, tmp, log: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', outText: r.stdout + r.stderr };
}
/**
 * The content of a program part: the marker of a folder (file a.js in it) or the text of a file.
 * @param {string} app
 * @param {string} part
 * @returns {string}
 */
export const content = (app, part) => { const p = path.join(app, part); return fs.statSync(p).isDirectory() ? fs.readFileSync(path.join(p, 'a.js'), 'utf8') : fs.readFileSync(p, 'utf8');
  };
/**
 * The marker of the version from the comment line of server.js.
 * @param {string} app
 * @returns {string}
 */
export const versionFrom = (app) => fs.readFileSync(path.join(app, 'server.js'), 'utf8').split('\n')[0].replace('// ', '');
