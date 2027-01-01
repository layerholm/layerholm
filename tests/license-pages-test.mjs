// /license and /notice without a login, from the app and from the guest gateway: both hand out the files they are delivered with.
// Run: node tests/license-pages-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { APP, ok } from './helpers.mjs';
import { startWithApp } from './gateway-helpers.mjs';

const { gateway, app, stopServers } = await startWithApp('lh-license-');
try {
  for (const [who, base] of [['app', app.H], ['guest gateway', gateway.G]]) {
    for (const [page, file] of [['license', 'LICENSE'], ['notice', 'NOTICE']]) {
      const r = await fetch(`${base}/${page}`);
      const text = await r.text();
      ok(r.status === 200 && /^text\/plain/.test(r.headers.get('content-type') || ''), `${who}: /${page} is plain text without login (${r.status})`);
      // source guard: the served text is the delivered file, byte for byte
      ok(text === fs.readFileSync(path.join(APP, file), 'utf8'), `${who}: /${page} is the file ${file}`);
    }
  }
} finally { await stopServers(); }
