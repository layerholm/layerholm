// p14c low 3: the status page counts with the same storage limit the uploads are refused by ('Mindestens frei halten').
import fs from 'node:fs';
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const S = await startServer(), call = client(S.H);
const MB = 1048576;
/** Status line and data drive. @returns {Promise<{ line: any, drive: any }>} */
async function state() {
  const st = (await call('GET', 'status')).body;
  return { line: st.items.find((i) => i.name === 'Speicherplatz'), drive: st.drives[0] };
}
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const fsStats = fs.statfsSync(S.data), free = Math.floor(fsStats.bavail * fsStats.bsize / MB), total = Math.floor(fsStats.blocks * fsStats.bsize / MB);
  const before = await state();
  ok(!before.line, `genug Platz: keine Zeile (${JSON.stringify(before.line)})`);
  await call('PUT', 'settings', { storage_min_free_mb: Math.min(total - 1, free + 2000) });
  const full = await state();
  ok(full.line?.state === 'error' && /lehnt Layerholm ab/.test(full.line.text), `Grenze über dem freien Platz: rot (${JSON.stringify(full.line)})`);
  ok(full.drive.state === 'error', `das Datenlaufwerk ist rot: ${full.drive.state}`);
  await call('PUT', 'settings', { storage_min_free_mb: 100, storage_warn_free_mb: free + 2000 });
  const low = await state();
  ok(low.line?.state === 'warn' && low.drive.state !== 'ok', `unter „Warnen ab“: gelb (${low.line?.state}, ${low.drive.state})`);
} catch (e) { ok(false, e.stack); } finally { await S.stop(); }
