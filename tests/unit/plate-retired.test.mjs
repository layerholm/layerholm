// A retired build plate lies in no printer; the undo of the page puts it back, a shared plate keeps its further printers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { startServer, client, setFeatures } from '../helpers.mjs';

test('retiring takes the plate out of its printer, undo brings it back', async () => {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: 'plate-retired-test-1' });
    await setFeatures(call, { plates: true });
    const [first] = await call('GET', 'printers');
    const second = await call('POST', 'printers', { name: 'Zwei', model: 'P1S' });
    const plate = await call('POST', 'plates', { name: 'Glatt', printer_id: first.id, other_printers: [second.id], is_default: true });
    const retired = await call('PUT', `plates/${plate.id}`, { retired: true });
    assert.deepEqual([retired.retired, retired.is_default, retired.printer_id], [1, 0, first.id]);
    await call('PUT', `plates/${plate.id}`, { retired: false });
    const back = await call('PUT', `plates/${plate.id}`, { printer_id: first.id, other_printers: [second.id], is_default: true });
    assert.deepEqual([back.is_default, back.other_printers], [1, retired.other_printers]);
    assert.equal((await call('POST', 'plates', { name: 'Alt', printer_id: first.id, retired: true, is_default: true })).is_default, 0);
  } finally { await S.stop(); }
});

test('the page offers the undo only when a plate leaves a printer by retiring', () => {
  const code = fs.readFileSync(new URL('../../layerholm/public/plates.js', import.meta.url), 'utf8');
  const said = [];
  const page = vm.createContext({ feat: () => true, toast: (text) => said.push(text), actionToast: (text, label) => said.push(label) });
  vm.runInContext(`${code.match(/^function plateSaved\([\s\S]*?^}/m)[0]}
    plateSaved({ id: 1, name: 'A', is_default: 1, retired: 0 }, { retired: 'on' });
    plateSaved({ id: 1, name: 'A', is_default: 0, retired: 0 }, { retired: 'on' });`, page);
  assert.deepEqual(said, ['Rückgängig', 'Gespeichert']);
});
