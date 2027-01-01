// The stock export names the roll number and who has a lent roll, behind the old columns. Only accounts that see the name in the app can export.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, setFeatures } from '../helpers.mjs';
import { readTable } from '../../layerholm/lib/util/importer.js';

test('Lager.csv: roll number and borrower at the end, no export without the right to see names', async () => {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: 'stock-csv-number-1' });
    await setFeatures(call, { lent: true });
    const spool = await call('POST', 'spools', { manufacturer: 'A', material: 'PLA', color: 'Rot', weight_g: 1000 });
    await call('PUT', `spools/${spool.id}`, { lent_to: 'Kim' });
    const [header, row] = readTable(Buffer.from(String(await call('GET', 'export/stock.csv'))), 'x.csv');
    assert.equal(header[0], 'Hersteller');
    assert.deepEqual([header.at(-2), header.at(-1), row.at(-2), row.at(-1)], ['Rollennummer', 'Verliehen an', String(spool.id), 'Kim']);
    for (const [name, role] of [['visitor', 'view'], ['hand', 'workshop']]) {
      await call('POST', 'users', { name, password: 'stock-csv-number-1', role, ...(role === 'workshop' && { areas: { customers: false } }) });
      const other = client(S.H, { strictMode: true });
      await other('POST', 'auth/login', { name, password: 'stock-csv-number-1' });
      await assert.rejects(other('GET', 'export/stock.csv'), /: 403 /, name);
    }
  } finally { await S.stop(); }
});
