// What a Prometheus server reads at /metrics: every line well-formed, the numbers of the stock, odd names escaped, the key required
// and gone once deleted. Only 127.0.0.1.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
/** Scrape with a key. @param {string} [key] */
const scrape = async (key) => {
  const r = await fetch(`${s.H}/metrics`, { headers: key ? { authorization: `Bearer ${key}` } : {} });
  return { status: r.status, type: r.headers.get('content-type') || '', text: await r.text() };
};
// name{label="value",…} number – the text format 0.0.4
const SAMPLE = /^[a-z_][a-z0-9_]*(\{[a-z_]+="(\\[\\"n]|[^"\\\n])*"(,[a-z_]+="(\\[\\"n]|[^"\\\n])*")*\})? -?\d+(\.\d+)?(e[+-]?\d+)?$/;
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { prometheus: true });
  ok((await scrape()).status === 401, 'without a key: 401');
  const key = (await call('POST', 'metrics/token', {})).body.token;
  for (const material of ['PLA', 'PLA', 'PETG "matt" \\ soft']) {
    await call('POST', 'spools', { manufacturer: 'Acme', material, color: 'Rot', weight_g: 1000, price: 20, status: 'new' });
  }
  const got = await scrape(key);
  ok(got.status === 200 && got.type.startsWith('text/plain; version=0.0.4'), `200 as text format (${got.status} ${got.type})`);
  const lines = got.text.split('\n').filter(Boolean);
  const bad = lines.filter((l) => !/^# (HELP|TYPE) [a-z_0-9]+ \S/.test(l) && !SAMPLE.test(l));
  ok(!bad.length && got.text.endsWith('\n'), `every line well-formed (${bad.join(' | ')})`);
  const names = lines.filter((l) => l.startsWith('# TYPE ')).map((l) => l.split(' ')[2]);
  ok(new Set(names).size === names.length, 'each series announced once');
  ok(lines.includes('layerholm_spools{status="new"} 3'), 'three new spools');
  ok(lines.includes('layerholm_filament_remaining_grams{material="PLA"} 2000'), 'remaining weight of PLA');
  ok(lines.includes('layerholm_filament_remaining_grams{material="PETG \\"matt\\" \\\\ soft"} 1000'), 'quotes and backslash escaped');
  ok((await scrape(`${key}x`)).status === 401, 'wrong key: 401');
  await call('DELETE', 'metrics/token');
  ok((await scrape(key)).status === 401, 'deleted key: 401');
} finally { await s.stop(); }
