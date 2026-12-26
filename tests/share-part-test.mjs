// p14c low 7: an upload into the share that the end of the server interrupted leaves no half file after the next start; .part files of other
// programs stay.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { ok, startServer, client, waitUntil, tempDir } from './helpers.mjs';

const share = tempDir('lh-share-'), prints = path.join(share, 'Drucke');
let S = await startServer({ env: { PRINTFILES_DIR: share } });
const call = client(S.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const req = http.request(`${S.H}/api/printfiles/upload?name=half.gcode`, { method: 'POST',
    headers: { cookie: call.jar.a, origin: S.H, 'content-type': 'application/octet-stream', 'content-length': 100000 } });
  req.on('error', () => {}); // the server ends under it
  req.write('G1 X1\n'.repeat(100));
  await waitUntil(() => fs.existsSync(prints) && fs.readdirSync(prints).some((n) => n.startsWith('half.')));
  fs.writeFileSync(path.join(prints, 'other.gcode.part'), 'another program');
  S = await S.restartServer();
  const left = fs.readdirSync(prints);
  ok(!left.some((n) => n.startsWith('half.')), `der halbe Upload ist weg: ${left.join(' ')}`);
  ok(left.includes('other.gcode.part'), 'die .part-Datei eines anderen Programms bleibt');
  req.destroy();
} catch (e) { ok(false, e.stack); } finally { await S.stop(); fs.rmSync(share, { recursive: true, force: true }); }
