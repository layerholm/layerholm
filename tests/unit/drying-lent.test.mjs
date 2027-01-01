// A lent roll is not at home: neither the drying advice nor the shelf warmers name it (bot and weekly message read the same two).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, setFeatures } from '../helpers.mjs';

test('lent rolls leave drying advice and shelf warmers until they are back', async () => {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: 'drying-lent-test-1' });
    await setFeatures(call, { lent: true });
    /** A new opened roll. @param {string} color */
    const add = (color) => call('POST', 'spools', { manufacturer: 'A', material: 'PETG', color, weight_g: 1000, remaining_g: 500, status: 'opened', opened_at: '2025-01-10' });
    const home = await add('Rot');
    const away = await add('Blau');
    await call('PUT', `spools/${away.id}`, { lent_to: 'Kim', lent_at: '2025-02-01' });
    /** Roll numbers of both lists. */
    const names = async () => [(await call('GET', 'dryadvice')).spools, (await call('GET', 'shelfwarmers')).spools].map((list) => list.map((s) => s.id).sort());
    assert.deepEqual(await names(), [[home.id], [home.id]]);
    await call('PUT', `spools/${away.id}`, { lent_to: null, lent_at: null });
    assert.deepEqual(await names(), [[home.id, away.id], [home.id, away.id]]);
  } finally { await S.stop(); }
});
