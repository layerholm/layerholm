// The mail address for messages goes to the admin only, like the ntfy topic (audit run 19, p19b).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, setFeatures } from '../helpers.mjs';
import { loginTestAccounts } from '../roles-fixture.mjs';

test('GET notify/config: the mail address for the admin only', async () => {
  const S = await startServer();
  try {
    const call = client(S.H), password = 'notify-role-1';
    await call('POST', 'auth/setup', { name: 'chef', password });
    await loginTestAccounts(call, password);
    await setFeatures(call, { email: true });
    await call('PUT', 'notify/config', { channel: 'email', email_to: 'ich@example.org' });
    assert.equal((await call('GET', 'notify/config')).body.email_to, 'ich@example.org');
    for (const who of ['v', 'w']) {
      const { status, body } = await call('GET', 'notify/config', undefined, who);
      assert.equal(status, 200);
      assert.equal('email_to' in body, false, `${who} gets no address`);
    }
  } finally { await S.stop(); }
});
