// Shared by the update tests: a stand-in for „releases/latest“ on 127.0.0.1 and a copy of the program with a VERSION file (the clone
// has none, and a development state never counts as older than a release).
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { packageCopy } from '../tools/package-contents.mjs';
import { tempDir } from './helpers.mjs';

export const REPO = 'https://github.com/layerholm/layerholm';

/** A release as GitHub returns it. @param {string} tag @param {string} body @returns {Record<string, any>} */
export function release(tag, body) {
  /** One file of the release. @param {string} name */
  const file = (name) => ({ name, browser_download_url: `${REPO}/releases/download/${tag}/${name}` });
  return { tag_name: tag, html_url: `${REPO}/releases/tag/${tag}`, draft: false, prerelease: false, published_at: '2026-12-24T09:00:00Z', body,
    assets: [{ ...file('layerholm.tar.gz'), digest: `sha256:${'c3'.repeat(32)}` }, file('Layerholm-Setup.exe')] };
}

/**
 * Start the stand-in. `answer` can be exchanged at any time; `requests` holds what came in.
 * @param {Record<string, any>} first first release
 */
export async function fakeGithub(first) {
  /** Shut the stand-in down. */
  function close() { server.close(); server.closeAllConnections(); }
  const fake = { answer: first, status: 200, headers: /** @type {Record<string, string>} */ ({}), requests: /** @type {any[]} */ ([]), url: '', close };
  const server = http.createServer((req, res) => {
    fake.requests.push({ method: req.method, url: req.url, headers: req.headers });
    res.writeHead(fake.status, { 'Content-Type': 'application/json', ...fake.headers });
    res.end(JSON.stringify(fake.answer));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)));
  fake.url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/releases/latest`;
  return fake;
}

/** The program as the package has it, with the given version. @param {string} version @returns {string} program folder */
export function programCopy(version) {
  const folder = path.join(tempDir('lh-update-app-'), 'layerholm');
  packageCopy('main', folder);
  fs.writeFileSync(path.join(folder, 'VERSION'), `${version}\n`);
  return folder;
}

/**
 * Create accounts and keep their cookies: `chef` is the first account, the others are created by it.
 * @param {ReturnType<typeof import('./helpers.mjs').client>} call
 * @returns {{ cookie: Record<string, string>, account: (name: string, userRole: string) => Promise<void> }}
 */
export function accounts(call) {
  const cookie = /** @type {Record<string, string>} */ ({});
  /** Create one account. @param {string} name @param {string} userRole */
  async function account(name, userRole) {
    const password = crypto.randomBytes(9).toString('hex');
    if (name === 'chef') await call('POST', 'auth/setup', { name, password }, name);
    else {
      await call('POST', 'users', { name, password, role: userRole }, 'chef');
      await call('POST', 'auth/login', { name, password }, name);
    }
    cookie[name] = call.jar[name];
  }
  return { cookie, account };
}
