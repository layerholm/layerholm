// Liability notice for the "I sell" usage type: the server stores the name and time of the confirmation itself (setting sale_liability);
// values sent along by the browser do not count, without confirmation nothing is created, the usage type can still be set.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const app = await startServer();
const call = client(app.H);

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') }, 'a');
  const before = (await call('GET', 'settings', undefined, 'a')).body;
  ok(!before.sale_liability, 'fresh: no confirmation stored');

  const without = (await call('PUT', 'settings', { usage_type: 'selling' }, 'a')).body;
  ok(without.usage_type === 'selling', 'The usage type for selling can still be set without confirmation (API stays compatible)');
  ok(!without.sale_liability, 'without the confirmation flag nothing is stamped');

  const forged = (await call('PUT', 'settings', { sale_liability: { name: 'someone', at: '2020-01-01T00:00:00Z' } }, 'a')).body;
  ok(!forged.sale_liability, 'a sale_liability sent by the browser is discarded');

  const beforeTime = Date.now() - 5000;
  const best = (await call('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true, sale_liability: { name: 'someone', at: '2020-01-01T00:00:00Z' } }, 'a')).body;
  ok(best.sale_liability?.name === 'chef', `The server sets the name: ${JSON.stringify(best.sale_liability)}`);
  ok(Date.parse(best.sale_liability?.at) >= beforeTime && Date.parse(best.sale_liability?.at) <= Date.now() + 5000, 'The server sets the time (now, not the one sent along)');
  ok(!('liability_confirmed' in best), 'the confirmation flag itself is not stored');

  const later = (await call('GET', 'settings', undefined, 'a')).body;
  ok(later.sale_liability?.name === 'chef', 'stays after reloading');
} catch (err) {
  ok(false, `Aborted: ${err.message}`);
} finally {
  await app.stop();
}
