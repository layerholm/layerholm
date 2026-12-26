// Badges count own entries once the sample data is gone: sample data lights a badge but leaves no mark, own ones stay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client, startServer } from '../helpers.mjs';

/** Ids of the earned badges. @param {Function} call @returns {Promise<string[]>} */
const earned = async (call) => (await call('GET', 'badges')).body.badges.filter((b) => b.earned).map((b) => b.id);

test('removing the sample data takes its badges away and keeps the own ones', async () => {
  const app = await startServer({});
  const call = client(app.H);
  try {
    await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
    await call('POST', 'demo/seed', { mixed: true });
    assert.ok((await earned(call)).includes('prints_10'), 'with the samples the badge shows');
    const own = await call('POST', 'prints', { name: 'Haken', date: new Date().toISOString().slice(0, 10), items: [], duration_s: 600, result: 'good' });
    assert.ok(own.status < 300, `own print saved: ${own.status} ${own.text}`);
    assert.ok((await earned(call)).includes('first_print'));
    await call('POST', 'demo/remove', {});
    assert.deepEqual(await earned(call), ['first_print'], 'only the own print counts');
  } finally { await app.stop(); }
});
