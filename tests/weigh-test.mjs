// Spool empty according to the app, the printer keeps pulling (30.11.: Sunlu spool had more than 1000 g): the print books as much as is there,
// the spool remembers the rest (weigh_g) as "bitte wiegen" (please weigh); a weighed (higher) rest or "leer" (empty) clears the marker.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { localDay } from './local-day.mjs';

const s = await startServer();
const call = client(s.H);
const today = localDay();
const prints = (spoolId, grams) => call('POST', 'prints', { name: 'Test', date: today, duration_s: 600, items: [{ spool_id: spoolId, grams }] });
const spool = async (id) => (await call('GET', `spools/${id}`)).body;
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const sp = (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Weiß', weight_g: 1000 })).body;
  await call('PUT', `spools/${sp.id}`, { ...sp, status: 'opened', remaining_g: 100 });
  ok((await prints(sp.id, 60)).status === 201 && (await spool(sp.id)).weigh_g == null, 'genug da: kein Merker');
  await prints(sp.id, 90); // 40 there → 50 g missing
  let r = await spool(sp.id);
  ok(r.remaining_g === 0 && Math.abs(r.weigh_g - 50) < 0.01, `zu wenig da: Rest 0, 50 g gemerkt (${r.remaining_g}, ${r.weigh_g})`);
  await prints(sp.id, 30); // already 0 → another 30 g
  r = await spool(sp.id);
  ok(Math.abs(r.weigh_g - 80) < 0.01 && r.status !== 'empty', `weiterer Druck: 80 g gemerkt, Rolle nicht leer gebucht (${r.weigh_g}, ${r.status})`);
  await call('PUT', `spools/${sp.id}`, { ...r, remaining_g: 120 });
  ok((await spool(sp.id)).weigh_g == null, 'gewogen (Rest höher): Merker weg');
  await prints(sp.id, 150);
  r = await spool(sp.id);
  ok(Math.abs(r.weigh_g - 30) < 0.01, `wieder zu wenig: 30 g gemerkt (${r.weigh_g})`);
  await call('PUT', `spools/${sp.id}`, { ...r, status: 'empty' });
  ok((await spool(sp.id)).weigh_g == null, 'als leer gebucht: Merker weg');
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  s.stop();
}
