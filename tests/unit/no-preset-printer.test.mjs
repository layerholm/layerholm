// A new installation has no printer until somebody enters one: no invented "Drucker" in lists, after a restart neither. Without a printer the
// cost calculation keeps the power a new entry starts with, otherwise the first prints would look cheaper than they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, lineRead } from '../helpers.mjs';

test('no printer after the first start, the main pages answer, and the first entry is the main printer', async () => {
  const S = await startServer({ keepData: true, noPrinter: true }), call = client(S.H);
  try {
    await call('POST', 'auth/setup', { name: 'boss', password: 'Test-pass-4711x' });
    assert.deepEqual((await call('GET', 'printers')).body, []);
    for (const route of ['printer/list', 'printer/live', 'printer/config', 'status', 'costs', 'costs/printers', 'stats', 'ams', 'queue', 'waiting', 'dashboard', 'prints']) {
      const answer = await call('GET', route);
      assert.ok(answer.status < 500, `${route}: ${answer.status} ${answer.text?.slice(0, 200)}`);
    }
    await call('PUT', 'settings', { power_price: 0.4 });
    assert.equal((await call('GET', 'costrates')).body.power_per_h, 0.06, '150 W at 0.40 EUR');
    const print = await call('POST', 'prints', { name: 'Haken', date: '2026-12-29', duration_s: 3600, items: [] });
    assert.ok(print.status < 300, print.text);
    const made = await call('POST', 'printers', { name: 'P1S' });
    assert.equal((await call('GET', 'printer/list')).body.find((/** @type {any} */ p) => p.main).id, made.body.id);
    assert.equal((await call('GET', 'costrates')).body.power_per_h, 0.06, 'a new entry starts with the same power');
    assert.equal(lineRead(S.data, 'SELECT COUNT(*) AS n FROM printers').n, 1);
  } finally { await S.stop(); }
});
