// „Anbrechen“ of a full new spool: its remainder is the full weight, the stock in grams stays the same.
import { ok, sharedServer } from './helpers.mjs';

const { s, admin, peer } = await sharedServer();
await admin('POST', 'auth/setup', { name: 'chef', password: 'opened-password' });
const call = peer({ strictMode: true });
/** All spools by color. @returns {Promise<Record<string, any>>} */
const byColor = async () => Object.fromEntries((await call('GET', 'spools')).map((x) => [x.color, x]));
const base = { manufacturer: 'eSun', material: 'PLA', price: 20 };
await call('POST', 'spools', { ...base, color: 'Rot', weight_g: 1000 });
await call('POST', 'spools', { ...base, color: 'Blau', weight_g: 3000 });
await call('POST', 'spools', { ...base, color: 'Gelb', weight_g: 1000, status: 'opened' });
await call('POST', 'spools', { ...base, color: 'Grau', weight_g: 750, refill: 1 });
let all = await byColor();
for (const color of ['Rot', 'Blau', 'Grau']) await call('PUT', `spools/${all[color].id}`, { status: 'opened' });
all = await byColor();
ok(all['Rot'].remaining_g === 1000 && all['Blau'].remaining_g === 3000 && all['Grau'].remaining_g === 750,
  `angebrochen, voller Rest (${all['Rot'].remaining_g}, ${all['Blau'].remaining_g}, ${all['Grau'].remaining_g})`);
ok(all['Gelb'].remaining_g === null, 'von Hand angebrochen angelegt: Rest bleibt unbekannt');
await call('PUT', `spools/${all['Gelb'].id}`, { status: 'opened' });
ok((await byColor())['Gelb'].remaining_g === null, 'schon angebrochen: nichts erfunden');

await s.stop();
