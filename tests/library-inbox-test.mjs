// Inbox folder of the model library: a finished file is moved into the library (not copied), also across drives; a file that is still
// being written stays.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startServer, client, ok, tempDir, waitUntil, TESTS } from './helpers.mjs';

const share = tempDir('share-');
const inbox = path.join(share, 'Bibliothek');
const stl = 'solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid a\n';
const s = await startServer({ args: [`--import=${pathToFileURL(path.join(TESTS, 'cross-device-preload.mjs')).href}`], env: { PRINTFILES_DIR: share } });
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await call('PUT', 'settings', { ui: { features: { library: true } } });
  fs.mkdirSync(inbox, { recursive: true });
  const old = new Date(Date.now() - 60000);
  for (const name of ['local.stl', 'cross-device.stl']) {
    fs.writeFileSync(path.join(inbox, name), stl);
    fs.utimesSync(path.join(inbox, name), old, old);
  }
  fs.writeFileSync(path.join(inbox, 'fresh.stl'), stl); // modified just now: may still be copying
  /** Models of the library. @returns {Promise<any[]>} */
  const models = async () => { const body = (await call('GET', 'library')).body; return body.models || body.items || []; };
  ok(await waitUntil(() => !fs.existsSync(path.join(inbox, 'local.stl')) && !fs.existsSync(path.join(inbox, 'cross-device.stl')), 45000),
    'both finished files left the inbox');
  const list = await models();
  ok(['local', 'cross-device'].every((name) => list.some((m) => m.name === name && m.size === stl.length)), `both are models with the full size (${list.map((m) => m.name)})`);
  ok(fs.existsSync(path.join(inbox, 'fresh.stl')) || list.some((m) => m.name === 'fresh'), 'the fresh file is not lost');
  ok(fs.readdirSync(inbox).every((f) => f === 'fresh.stl'), 'nothing was set aside as broken or left behind');
} finally {
  await s.stop();
}
