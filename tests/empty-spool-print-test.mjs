// A print on a spool that already had nothing left stays traceable (item with 0 g deducted, consumption counted; the print window says
// so, checked by printsWasEmptyHtml in tests/unit). A variety of samples only gets no row of zeros in the evaluation.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  const id = (await call('POST', 'spools', { manufacturer: 'Prusa', material: 'PLA', color: 'Rot', weight_g: 1000, remaining_g: 0, status: 'opened' })).body.id;
  await call('POST', 'prints', { name: 'Teil', date: '2026-12-24', duration_s: 60, items: [{ spool_id: id, grams: 50 }] });
  const item = [(await call('GET', 'prints')).body].map((b) => (b.prints || b.items || b)[0].items[0])[0];
  const rows = (await call('GET', `spoolusage/${id}`)).body.rows;
  ok(item.deducted_g === 0 && rows.some((r) => r.grams === 50 || r.grams === -50), `empty spool: 0 g deducted, consumption kept (${item.deducted_g})`);

  await call('POST', 'spools', { manufacturer: 'Nur Probe', material: 'ABS+', weight_g: 50, is_sample: 1 });
  const free = (await call('GET', 'stats')).body;
  ok(!free.byMaterial.some((m) => m.material === 'ABS+') && !free.byManufacturer.some((m) => m.manufacturer === 'Nur Probe'), 'a free sample gives no row of zeros');
  await call('POST', 'spools', { manufacturer: 'Nur Probe', material: 'ABS+', weight_g: 50, is_sample: 1, price: 2.5 });
  const paid = (await call('GET', 'stats')).body.byMaterial.find((m) => m.material === 'ABS+');
  ok(paid?.spent === 2.5, 'a paid sample stays in the spending');
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
}
await S.stop();
