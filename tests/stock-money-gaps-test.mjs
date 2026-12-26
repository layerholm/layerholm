// Gaps a mutation test found, through the running app: the minimum stock suggestion stops at the minimum (M7), the rest cents of a
// line go to the last pieces (M10), and the "counts for print" mark from the cost form reaches the cost rates (M4).
import fs from 'node:fs';
import path from 'node:path';
import { ok, APP, sharedServer } from './helpers.mjs';

const { s, admin, peer } = await sharedServer();
await admin('POST', 'auth/setup', { name: 'chef', password: 'stock-gaps-password' });
const call = peer({ strictMode: true });

try {
  const variety = { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot' };
  await call('PUT', 'sorts', { ...variety, min_stock: 2 });
  /** Variety in the order suggestion. */
  const suggested = async () => (await call('GET', 'order/suggest')).items.find((i) => i.color === 'Rot');
  await call('POST', 'spools', { ...variety, weight_g: 1000, status: 'new' });
  ok((await suggested())?.need === 1, 'one spool below the minimum of 2 is suggested');
  await call('POST', 'spools', { ...variety, weight_g: 1000, status: 'new' });
  ok(!(await suggested()), 'at the minimum nothing is suggested');

  await call('POST', 'receipt', { date: '2026-12-01', shop: 'Shop', items: [{ kind: 'spool', manufacturer: 'Extrudr', material: 'PETG', color: 'Blau',
    qty: 3, price: '10', price_mode: 'total' }] });
  const prices = (await call('GET', 'spools')).filter((s) => s.manufacturer === 'Extrudr').sort((a, b) => a.id - b.id).map((s) => s.price);
  ok(JSON.stringify(prices) === '[3.33,3.33,3.34]', `10 € for 3 spools: the rest cent goes to the last piece (${JSON.stringify(prices)})`);

  // the form (producer of the field name) and the server (reader) together
  const form = fs.readFileSync(path.join(APP, 'public', 'stock-basics.js'), 'utf8');
  const field = /k: '(\w+)', l: 'zählt zu den Druckkosten/.exec(form)[1];
  const today = new Date().toISOString().slice(0, 10);
  await call('POST', 'expenses', { category: 'x', description: 'Fett', date: today, price: '12', [field]: true });
  await call('POST', 'expenses', { category: 'x', description: 'Zange', date: today, price: '30', [field]: false });
  const sum = (await call('GET', 'costrates')).consumables_sum;
  ok(sum === 12, `only the marked expense counts as consumables (${sum})`);
} catch (e) { ok(false, `Aborted: ${e.stack}`); }

await s.stop();
