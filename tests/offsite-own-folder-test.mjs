// p17e F1: the app's own backup folder is refused as the second target, also as a subfolder, through a link and in another spelling.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client } from './helpers.mjs';
import { tempDir } from '../tools/temp-run.mjs';

const S = await startServer(), call = client(S.H, { strictMode: true });
const outside = tempDir('offsite-own-');
/** Message of a refusal, '' if accepted. */
const refusal = (method, route, body) => call(method, route, body).then(() => '', (e) => e.message);

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const own = path.join(S.data, 'backups');
  fs.mkdirSync(path.join(own, 'sub'), { recursive: true });
  const link = path.join(outside, 'link');
  fs.symlinkSync(path.join(own, 'sub'), link, 'junction');
  const targets = [own, path.join(own, 'sub'), path.join(own, 'new'), `${own}${path.sep}sub${path.sep}..`, link];
  if (process.platform === 'win32') targets.push(own.toUpperCase());
  for (const target of targets) {
    const message = await refusal('PUT', 'offsite', { target, enabled: true });
    ok(/eigene Sicherungsordner/.test(message), `refused: ${target} (${message || 'accepted'})`);
  }
  ok(!(await refusal('PUT', 'offsite', { target: outside, enabled: true })), 'another folder is accepted');
  await call('PUT', 'settings', { ui: { features: { invoicing: true, customers: true, receipt_archive: true } } });
  const archive = await refusal('PUT', 'receipt-archive', { destination: 'own', target: own });
  ok(/eigene Sicherungsordner/.test(archive), `receipt archive refuses it too (${archive || 'accepted'})`);
} finally { await S.stop(); fs.rmSync(outside, { recursive: true, force: true }); }
