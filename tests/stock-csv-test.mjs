// p14c question 5: the stock CSV carries German status words, and the own import reads them like the stored ones.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { toSpools } from '../layerholm/lib/util/importer.js';

const S = await startServer(), call = client(S.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  for (const status of ['new', 'opened', 'empty']) await call('POST', 'spools', { manufacturer: 'Muster', material: 'PLA', status });
  const csv = (await call('GET', 'export/stock.csv')).text;
  ok([';Neu;', ';Angebrochen;', ';Verbraucht;'].every((word) => csv.includes(word)) && !/;(new|opened|empty);/.test(csv), `Lager-CSV mit deutschen Wörtern:\n${csv}`);
  const rows = ['Neu', 'Angebrochen', 'Verbraucht', 'new', 'opened', 'empty'].map((word) => ['Muster', 'PLA', word]);
  const read = /** @type {any} */ (toSpools(rows, { manufacturer: 0, material: 1, status: 2 }, { today: () => '2026-12-24' }));
  ok(read.spools.map((s) => s.status).join() === 'new,opened,new,opened' && read.skipped.length === 2, 'der Import liest beide Schreibweisen gleich');
} catch (e) { ok(false, e.stack); } finally { await S.stop(); }
