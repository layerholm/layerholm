// Practice installation for the Windows update helper (tools/windows/update-helper): a program folder with version, service description, trusted key
// and data folder, a stand-in for GitHub and the running app on 127.0.0.1, and a stand-in for the setup. The helper itself runs for real, on every
// system; what needs Windows (setup, services, scheduled task) is checked by tools/windows/setup-check.ps1 in the Windows test machine.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { tempDir } from '../tools/temp-run.mjs';
import { setupManifestText } from '../tools/windows/update-helper/setup-manifest.mjs';
import { updateRun } from '../tools/windows/update-helper/helper.mjs';
import { INSTALLED, TAG, signature, testKey } from './update-helper-world.mjs';

const NEW_VERSION = '2026-12-24 (def5678)';

/** Stand-in for a setup: some bytes with the product version as in the file properties. @param {string} [version] @returns {Buffer} */
export function setupBytes(version = NEW_VERSION) {
  const property = Buffer.from(`ProductVersion\0\0${version}\0\0`, 'utf16le');
  return Buffer.concat([crypto.randomBytes(3000), property, crypto.randomBytes(3000)]);
}

/**
 * The questions to the app: is it there, may it be stopped?
 * @param {any} w
 * @param {string} url
 * @param {unknown} nonce the word the helper sends along
 * @param {(code: number, body?: string, head?: Record<string, string>) => void} send
 */
function appAnswer(w, url, nonce, send) {
  const s = w.serve;
  if (url === '/elsewhere') { w.led += 1; return send(200, '{"printing":false}'); }
  if (s.elsewhere) return send(302, '', { Location: '/elsewhere' });
  if (url === '/health') return send(s.health ? 200 : 503);
  if (!s.answer || nonce !== w.read('update-state/ask-nonce')) return send(404);
  return send(200, (s.long ? ' '.repeat(1e6) : '') + JSON.stringify({ printing: s.printing }));
}

/** The stand-in: GitHub (API and downloads, the setup behind a redirect) and the question to the app. */
function answer(w, req, res) {
  const s = w.serve, url = String(req.url);
  /** @param {number} code @param {string|Buffer} [body] @param {Record<string, string>} [head] */
  const send = (code, body = '', head = {}) => { res.writeHead(code, { 'Content-Length': Buffer.byteLength(body), ...head }); res.end(body); };
  if (/^\/(health|elsewhere)/.test(url)) return appAnswer(w, url, req.headers['x-layerholm-nonce'], send);
  if (url === `/api/releases/tags/${TAG}`) return send(200, JSON.stringify(s.release));
  const file = url.startsWith(`/repo/releases/download/${TAG}/`) ? url.slice(url.lastIndexOf('/') + 1) : '';
  if (file === 'layerholm-setup.txt' && s.manifest) return send(200, s.manifest);
  if (file === 'layerholm-setup.txt.sig' && s.sig) return send(200, s.sig);
  if (file === 'Layerholm-Setup.exe') return send(302, '', { Location: s.redirect });
  if (url !== '/files/setup') return send(404);
  if (!s.truncate) return send(200, s.setup);
  res.writeHead(200, { 'Content-Length': s.setup.length });
  return res.write(s.setup.subarray(0, s.setup.length >> 1), () => res.destroy());
}

/** What the stand-in serves; a test changes single parts. */
const served = () => ({
  release: /** @type {Record<string, any>} */ ({ tag_name: TAG, draft: false, prerelease: false }), setup: setupBytes(), manifest: '',
  redirect: '/files/setup', sig: /** @type {Buffer|null} */ (null), printing: false, answer: true, health: true, truncate: false,
  /** The app answers with a redirect, or with far too much */
  elsewhere: false, long: false,
});

/** Files of the installation and what the stand-in serves. @param {string} root @param {{ file: string, line: string }} key */
function practice(root, key) {
  const w = {
    root, key, data: path.join(root, 'data'), started: /** @type {any[]} */ ([]), checked: /** @type {any[]} */ ([]),
    serve: served(), led: 0, // led = how often the helper followed the redirect of the app
    /** What the setup and the look afterwards say */
    result: { code: /** @type {number|null} */ (0), blocked: false, before: true, version: NEW_VERSION },
    /** @param {string} rel @param {string|Buffer} text */
    put(rel, text) {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), text);
    },
    /** Manifest and signature for the current setup (a test may change them afterwards). @param {string} [release] @param {string} [keyFile] */
    sign(release = TAG, keyFile = key.file) {
      w.serve.manifest = setupManifestText(release, crypto.createHash('sha256').update(w.serve.setup).digest('hex'), w.serve.setup.length);
      w.serve.sig = signature(keyFile, root, w.serve.manifest);
    },
    request: (text = `${TAG}\n`) => w.put('data/update-request', text),
    read: (/** @type {string} */ rel) => (fs.existsSync(path.join(root, rel)) ? fs.readFileSync(path.join(root, rel), 'utf8') : ''),
    status: () => JSON.parse(w.read('update-state/status.json') || 'null'),
    log: () => w.read('update-state/update.log'),
    installed: () => w.read('app/VERSION').trim(),
  };
  return w;
}

/** The stand-ins for the parts that need Windows. @param {any} w */
const windowsFakes = (w) => ({
  /** The setup: remember the call, install the version. */
  runSetup: async (v) => {
    w.started.push({ ...v, bytes: fs.readFileSync(v.setup) });
    if (w.result.code === 0) w.put('app/VERSION', `${w.result.version}\n`);
    return { code: w.result.code, blocked: w.result.blocked };
  },
  /** The look after a failed setup. */
  runsBefore: async (v) => { w.checked.push(v); return w.result.before; },
  /** Free space. */
  free: () => w.free ?? 1e12,
});

/** Create the practice installation with its stand-in server. */
export async function windowsWorld() {
  const root = tempDir('lh-helper-win-');
  const key = testKey(root);
  const w = practice(root, key);
  const server = http.createServer((req, res) => answer(w, req, res));
  await new Promise((r) => { server.listen(0, '127.0.0.1', () => r(null)); });
  const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
  w.put('app/VERSION', `${INSTALLED}\n`);
  w.put('update-helper/release-signers', `# test\n${key.line}\n`);
  w.put('data/keep.txt', 'x');
  w.put('layerholm-service.xml', `<service><env name="PORT" value="${port}"/><env name="DATA_DIR" value="${w.data.replaceAll('&', '&amp;')}"/></service>`);
  w.sign();
  const source = { repo: `http://127.0.0.1:${port}/repo`, api: `http://127.0.0.1:${port}/api`, protocol: 'http:' };
  return Object.assign(w, { port, source, run: () => updateRun({ root, source, ...windowsFakes(w) }),
    close: () => new Promise((r) => { server.close(() => r(null)); server.closeAllConnections(); }) });
}
