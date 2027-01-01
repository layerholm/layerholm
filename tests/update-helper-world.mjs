// Practice installation for the update helper (layerholm/helper/update-helper.sh): a root folder with program, settings, signing
// key and request, a stand-in for GitHub and for the running app on 127.0.0.1, and a package with a stand-in install.sh. The
// script runs for real in bash; only what needs a Linux machine (setpriv, flock, df, opening without following links) is replaced through its test hooks.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { tempDir } from '../tools/temp-run.mjs';
import { KEYGEN, manifestText, signerLine } from '../tools/release-keys.mjs';

/** The script under test; LAYERHOLM_TEST_HELPER_SCRIPT: a changed copy (counter-checks) */
export const HELPER = process.env.LAYERHOLM_TEST_HELPER_SCRIPT || path.resolve(import.meta.dirname, '../layerholm/helper/update-helper.sh');
export const BASH = spawnSync('bash', ['-c', 'echo ok'], { timeout: 300000, encoding: 'utf8' }).stdout?.trim() === 'ok'
  && spawnSync(KEYGEN, ['-?'], { timeout: 300000, encoding: 'utf8' }).error === undefined;
/** Where the practice installation keeps the script */
const INSTALLED_HELPER = 'usr/local/lib/layerholm/update-helper.sh';
export const INSTALLED = '2026-12-10 (abc1234)';
export const TAG = 'v2026.12.24';

/** A path as bash sees it (D:/x → /d/x on Windows: GNU tar takes "D:" for a remote machine). @param {string} p @returns {string} */
export const posix = (p) => p.replaceAll('\\', '/').replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`);

/** A test key without password, generated at run time. @param {string} folder @param {string} [name] */
export function testKey(folder, name = 'key') {
  const file = path.join(folder, name);
  const r = spawnSync(KEYGEN, ['-q', '-t', 'ed25519', '-N', '', '-C', name, '-f', file], { timeout: 300000 });
  if (r.status !== 0) throw new Error(`ssh-keygen: ${r.stderr}`);
  return { file, line: signerLine(fs.readFileSync(`${file}.pub`, 'utf8')) };
}

/** Sign a text as tools/release-sign.mjs does. @param {string} keyFile @param {string} folder @param {string} text @returns {Buffer} */
export function signature(keyFile, folder, text) {
  const file = path.join(folder, 'to-sign');
  fs.writeFileSync(file, text);
  fs.rmSync(`${file}.sig`, { force: true });
  const r = spawnSync(KEYGEN, ['-Y', 'sign', '-f', keyFile, '-n', 'layerholm-release', file], { timeout: 300000 });
  if (r.status !== 0) throw new Error(`sign: ${r.stderr}`);
  return fs.readFileSync(`${file}.sig`);
}

/** The install.sh of the practice package. It records its environment, asks before the stop and "installs" the version. */
const STUB = `#!/usr/bin/env bash
set -eu
env > "$LH_TEST_PREFIX/install-env"
echo "Einrichtungscode für das erste Konto:  ABCD-1234"
echo "SMB_PASSWORD=geheim123"
echo "==> Stub install.sh"
"$LAYERHOLM_BEFORE_STOP" ready || exit 3
# the run is stopped from outside (systemctl stop, shutdown) while install.sh works
[ -f "$LH_TEST_PREFIX/stop-helper" ] && { kill -TERM "$LH_HELPER_PID"; sleep 1; exit 0; }
[ -f "$LH_TEST_PREFIX/fail-install" ] && { echo "FEHLER: startet nicht"; exit 1; }
cp layerholm/VERSION "$LH_TEST_PREFIX/opt/layerholm/VERSION"
`;

/**
 * A package as tools/build-packages.mjs makes it, with the stand-in install.sh.
 * @param {string} folder work folder
 * @param {{ version?: string, extra?: (root: string) => string[] }} [opt] extra: adds entries, returns tar arguments
 * @returns {Buffer}
 */
export function packageBytes(folder, { version = '2026-12-24 (def5678)', extra } = {}) {
  const root = fs.mkdtempSync(path.join(folder, 'pkg-'));
  fs.mkdirSync(path.join(root, 'layerholm'));
  fs.writeFileSync(path.join(root, 'layerholm', 'install.sh'), STUB);
  fs.writeFileSync(path.join(root, 'layerholm', 'VERSION'), `${version}\n`);
  const args = extra ? extra(root) : ['layerholm'];
  const r = spawnSync('bash', ['-c', 'tar -czf out.tar.gz "$@"', 'tar', ...args], { timeout: 300000,
    cwd: root, encoding: 'utf8', env: { ...process.env, MSYS2_ARG_CONV_EXCL: '*' } });
  if (r.status !== 0) throw new Error(`tar: ${r.stderr}`);
  return fs.readFileSync(path.join(root, 'out.tar.gz'));
}

/**
 * Create the practice installation with its stand-in server.
 * @param {{ installed?: string }} [opt]
 */
export async function helperWorld({ installed = INSTALLED } = {}) {
  const root = tempDir('lh-helper-');
  /** @param {string} rel @param {string|Buffer} text */
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  const key = testKey(root);
  put('opt/layerholm/VERSION', `${installed}\n`);
  put('usr/local/lib/layerholm/release-signers', `# test\n${key.line}\n`);
  put('usr/local/lib/layerholm/install-options', 'DATA_DIR=/data\nNO_SAMBA=1\nWITH_GATEWAY=1\nWITH_PROXY=$(touch /pwned)\nNO_PROBE=1\nUNKNOWN=1\n');
  for (const d of ['data', 'var/lib/layerholm-update', 'var/log']) fs.mkdirSync(path.join(root, d), { recursive: true });
  const world = practice(root, put, key);
  const server = http.createServer((req, res) => answer(world, req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)));
  const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
  put('etc/default/layerholm', `PORT=${port}\n`);
  put('hooks.sh', hooks(posix(root), port));
  put(INSTALLED_HELPER, fs.readFileSync(HELPER));
  fs.chmodSync(path.join(root, INSTALLED_HELPER), 0o755); // as install.sh puts it: executable (it is not in the repository)
  world.sign();
  return { ...world, run: (/** @type {string[]} */ args = []) => runHelper(root, args), runRaw: (/** @type {string[]} */ args) => spawnHelper(root, args),
    close: () => new Promise((r) => { server.close(() => r(null)); server.closeAllConnections(); }) };
}

/**
 * Files, what the stand-in serves and the ways to read the result.
 * @param {string} root
 * @param {(rel: string, text: string|Buffer) => void} put
 * @param {{ file: string, line: string }} key
 */
function practice(root, put, key) {
  const data = packageBytes(root);
  const world = {
    root, key, data: path.join(root, 'data'),
    /** What the stand-in serves; a test changes single parts */
    serve: {
      release: /** @type {Record<string, any>} */ ({ tag_name: TAG, draft: false, prerelease: false }),
      package: data, manifest: '', sig: /** @type {Buffer|null} */ (null), printing: false, answer: true, truncate: false, asked: 0,
    },
    /** Manifest and signature for the current package (a test may change them afterwards). @param {string} [release] @param {string} [keyFile] */
    sign(release = TAG, keyFile = key.file) {
      const sha = crypto.createHash('sha256').update(world.serve.package).digest('hex');
      world.serve.manifest = manifestText(release, sha, world.serve.package.length);
      world.serve.sig = signature(keyFile, root, world.serve.manifest);
    },
    put,
    /** Write the request as the app does. @param {string} [text] */
    request: (text = `${TAG}\n`) => put('data/update-request', text),
    read: (/** @type {string} */ rel) => (fs.existsSync(path.join(root, rel)) ? fs.readFileSync(path.join(root, rel), 'utf8') : ''),
    status: () => JSON.parse(world.read('var/lib/layerholm-update/status.json') || 'null'),
    log: () => world.read('var/log/layerholm-update.log'),
    installed: () => world.read('opt/layerholm/VERSION').trim(),
  };
  return world;
}

/** Run the helper (or `ready`) as systemd would. @param {string} root @param {string[]} args */
function runHelper(root, args) {
  fs.rmSync(path.join(root, 'var/lib/layerholm-update/test.lock'), { recursive: true, force: true });
  return spawnHelper(root, args);
}
/**
 * Like runHelper, but an existing lock stays.
 * @param {string} root
 * @param {string[]} args
 * @returns {Promise<{ code: number|null, out: string }>}
 */
function spawnHelper(root, args) {
  return new Promise((done) => {
    const child = spawn('bash', [posix(path.join(root, INSTALLED_HELPER)), ...args], {
      env: { ...process.env, LAYERHOLM_HELPER_TEST: posix(path.join(root, 'hooks.sh')), LH_TEST_PATH: `${path.dirname(process.execPath)}` },
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => done({ code, out }));
  });
}

/** The test hooks of the script for this folder. @param {string} root as bash sees it @param {number} port @returns {string} */
function hooks(root, port) {
  return `PREFIX='${root}'
REPO='http://127.0.0.1:${port}/repo'
API='http://127.0.0.1:${port}/api'
PROTOCOLS='=http'
APP_GROUP=''
PATH="/usr/bin:/bin:$(cygpath -u "$LH_TEST_PATH" 2>/dev/null || echo "$LH_TEST_PATH"):/ucrt64/bin:/mingw64/bin:$PATH"
as_app() { local a=() x; for x in "$@"; do a+=("\${x/nofollow,/}"); done; "\${a[@]}"; }
command -v dd >/dev/null; if dd if=/dev/null iflag=nofollow 2>/dev/null; then as_app() { "$@"; }; fi
take_lock() { mkdir "$STATE/test.lock" 2>/dev/null; }
free_kb() { cat "$PREFIX/free" 2>/dev/null || echo 999999999; }
INSTALL_ENV=(LH_HELPER_PID="$$" LH_TEST_PREFIX="$PREFIX" LH_TEST_PATH="$LH_TEST_PATH" \\
  LAYERHOLM_HELPER_TEST="$LAYERHOLM_HELPER_TEST" SYSTEMROOT="\${SYSTEMROOT:-}" TMP="\${TMP:-/tmp}")
`;
}

/** The stand-in: GitHub (API and downloads) and the question to the app. */
function answer(world, req, res) {
  const s = world.serve, url = String(req.url);
  /** @param {number} code @param {string|Buffer} [body] */
  const send = (code, body = '') => { res.writeHead(code, { 'Content-Length': Buffer.byteLength(body) }); res.end(body); };
  if (url === '/health/update-ready') {
    const nonce = world.read('var/lib/layerholm-update/ask-nonce').trim();
    if (!s.answer || !nonce || req.headers['x-layerholm-nonce'] !== nonce) return send(404);
    s.asked += 1;
    return send(200, JSON.stringify({ printing: typeof s.printing === 'function' ? s.printing(s.asked) : s.printing }));
  }
  if (url === `/api/releases/tags/${TAG}`) return send(200, JSON.stringify(s.release));
  const file = url.startsWith(`/repo/releases/download/${TAG}/`) ? url.slice(url.lastIndexOf('/') + 1) : '';
  if (file === 'layerholm-release.txt' && s.manifest) return send(200, s.manifest);
  if (file === 'layerholm-release.txt.sig' && s.sig) return send(200, s.sig);
  if (file === 'layerholm.tar.gz') {
    if (!s.truncate) return send(200, s.package);
    res.writeHead(200, { 'Content-Length': s.package.length });
    res.write(s.package.subarray(0, s.package.length >> 1), () => res.destroy());
    return undefined;
  }
  return send(404);
}
