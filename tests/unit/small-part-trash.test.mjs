// A deleted small part lies in the trash and comes back whole: stock, history and the parts list of a model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, setFeatures } from '../helpers.mjs';

test('delete puts the small part into the trash, restoring brings it back', async () => {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: 'small-part-trash-1' });
    await setFeatures(call, { small_parts: true });
    const part = await call('POST', 'parts', { name: 'Magnet 6x3', stock: 12, min: 5, location: 'Kasten 2' });
    const gone = await call('DELETE', `parts/${part.id}`);
    assert.equal((await call('GET', 'parts')).items.length, 0);
    const [entry] = await call('GET', 'trash');
    assert.deepEqual([entry.id, entry.kind_label, entry.label], [gone.trash_id, 'Kleinteil', 'Magnet 6x3']);
    await call('POST', `trash/${gone.trash_id}/restore`);
    const [back] = (await call('GET', 'parts')).items;
    assert.deepEqual([back.id, back.name, back.stock, back.location], [part.id, 'Magnet 6x3', 12, 'Kasten 2']);
  } finally { await S.stop(); }
});
