// p14c: a full storage refuses the background image and the print graphic like every other upload.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { ok, startServer, client } from './helpers.mjs';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c626001000000050001'
  + '0d0a2db40000000049454e44ae426082', 'hex');
const S = await startServer(), call = client(S.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  /** Upload the background and the print graphic. */
  const uploads = () => Promise.all(['ui/background', 'ui/image'].map((path) => call('PUT', path, PNG, undefined, 'image/png')));
  ok((await uploads()).every((r) => r.status === 200), 'mit Platz gespeichert');
  const fsStats = fs.statfsSync(S.data);
  await call('PUT', 'settings', { storage_min_free_mb: Math.floor(fsStats.bavail * fsStats.bsize / 1048576) + 2000 });
  const full = await uploads();
  ok(full.every((r) => r.status === 507 && /Speicher fast voll/.test(r.body.error)), `voll: ${full.map((r) => `${r.status} ${r.text.slice(0, 80)}`).join(' | ')}`);
} catch (e) { ok(false, e.stack); } finally { await S.stop(); }
