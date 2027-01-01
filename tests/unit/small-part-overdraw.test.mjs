// Taking more small parts than are there is refused with the number that is there; maintenance takes what is there and says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { startServer, client, setFeatures } from '../helpers.mjs';

test('booking out more than the stock is refused and changes nothing', async () => {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: 'small-part-over-1' });
    await setFeatures(call, { small_parts: true });
    const part = await call('POST', 'parts', { name: 'Magnet', stock: 2 });
    await assert.rejects(call('POST', `parts/${part.id}/move`, { delta: -3, reason: 'removed' }), /: 400 .*Nur 2 Stk vorhanden/);
    assert.equal((await call('GET', 'parts')).items[0].stock, 2);
    assert.equal((await call('POST', `parts/${part.id}/move`, { delta: -2, reason: 'removed' })).stock, 0);
  } finally { await S.stop(); }
});

test('maintenance books off what is there and names the rest', async () => {
  const code = fs.readFileSync(new URL('../../layerholm/public/maintenance.js', import.meta.url), 'utf8');
  const sent = [], said = [];
  const page = vm.createContext({ api: async (m, url, body) => sent.push(body.delta), toast: (text) => said.push(text), fail: assert.fail, fmtNum: String });
  const done = await vm.runInContext(`${code.match(/^async function maintenancePartOff\([\s\S]*?^}/m)[0]}
    const task = { title: 'Düse', part_qty: 3, part: { id: 1, name: 'Düse 0,4', unit: 'Stk', stock: 1 } };
    maintenancePartOff(task, task);`, page);
  assert.deepEqual([done, sent], [false, [-1]]);
  assert.match(said[0], /nur 1 Stk da/);
});
