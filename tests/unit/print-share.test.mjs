// GET version names the network share to the print folder only where the app knows one (lib/core/print-share.js), and the status page
// names the share address only for the app's own share.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '../../tools/temp-run.mjs';
import { printShare } from '../../layerholm/lib/core/print-share.js';
import { createInfoRoutes } from '../../layerholm/lib/core/info-routes.js';

/**
 * Temp folder with a print folder and a writer for a Samba configuration whose print files share points at `shared`.
 * @returns {{ dir: string, folder: string, conf: (shared: string) => string }}
 */
function sandbox() {
  const dir = tempDir('print-share-');
  const folder = path.join(dir, 'printfiles');
  fs.mkdirSync(folder);
  /** Write the configuration. @param {string} shared folder of the share @returns {string} the file */
  const conf = (shared) => {
    const file = path.join(dir, 'smb.conf');
    fs.writeFileSync(file, `[global]\n   path = ${folder}\n\n[druckdateien]\n   comment = x\n   path = ${shared}\n   read only = no\n`);
    return file;
  };
  return { dir, folder, conf };
}

test('Linux: a share only when smb.conf shares the folder the app uses', () => {
  const { dir, folder, conf } = sandbox();
  assert.equal(printShare('Linux', folder, { smbConf: conf(folder) }), 'samba');
  assert.equal(printShare('Linux', folder, { smbConf: conf(`${folder}/`) }), 'samba');
  assert.equal(printShare('Linux', folder, { smbConf: conf(dir) }), 'none', 'another folder is shared');
  assert.equal(printShare('Linux', folder, { smbConf: path.join(dir, 'missing.conf') }), 'none');
  fs.writeFileSync(path.join(dir, 'foreign.conf'), `[media]\n   path = ${folder}\n`);
  assert.equal(printShare('Linux', folder, { smbConf: path.join(dir, 'foreign.conf') }), 'none', 'no section druckdateien');
});

test('Windows and Docker have no share, Home Assistant has one unless the inbox is private', () => {
  const { folder, conf } = sandbox();
  for (const platform of ['Windows', 'Docker']) assert.equal(printShare(platform, folder, { smbConf: conf(folder) }), 'none', platform);
  assert.equal(printShare('Home Assistant', '/share/layerholm', { env: {} }), 'ha');
  assert.equal(printShare('Home Assistant', '/share/layerholm', { env: { PRINTFILES_PRIVATE: '1' } }), 'none');
  assert.equal(printShare('Home Assistant', '/data/printfiles', { env: {} }), 'none');
});

test('GET version carries the share', () => {
  for (const [PLATFORM, share] of [['Windows', 'none'], ['Home Assistant', 'ha']]) {
    let reply;
    /** Keep the body of the answer. @param {unknown} _res @param {number} _code @param {any} body @returns {void} */
    const send = (_res, _code, body) => { reply = body; };
    const routes = createInfoRoutes({ db: /** @type {any} */ ({}), core: /** @type {any} */ ({}), APP_DIR: '', VERSION: '1', PLATFORM, REPO_URL: null,
      SHARE_DIR: '/share/layerholm', send });
    assert.ok(routes.handleInfoRoutes(/** @type {any} */ ({}), 'version', 'GET', new URL('http://x/api/version')));
    assert.equal(reply.share, share, PLATFORM);
  }
});

// source guard: the status page is built from the whole app state; that the address hangs on the share check is what counts
test('the status page names \\\\host\\druckdateien only through the share check', () => {
  const src = fs.readFileSync(new URL('../../layerholm/lib/core/status.js', import.meta.url), 'utf8');
  assert.match(src, /printShare\('Linux', shareDir\) === 'samba'/);
  // source guard: and the status row takes its text from that function
  assert.match(src, /serviceState\('smbd'\), sambaRunsText\(core\.SHARE_DIR\)/);
});
