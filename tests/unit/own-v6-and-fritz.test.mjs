// The home network has public IPv6 addresses too: such a caller is not "from outside", and a shop query must not go there. Plus the
// FRITZ!Box outlets: login, switching, new login when the session has expired, and no login without a password. No device is involved.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import { isExternalIp } from '../../layerholm/lib/auth/outside.js';
import { fetchShopPrice } from '../../layerholm/lib/inventory/prices.js';
import { createPowerSources } from '../../layerholm/lib/power/powersrc.js';

test('an address in the own IPv6 network counts as home for the sign-in rules and is closed to shop queries', async () => {
  /** One network address of this machine. */
  const entry = (address, internal = false) => ({ family: 'IPv6', internal, address });
  mock.method(os, 'networkInterfaces', () => ({ eth: [entry('2001:db8:1:2::10'), entry('fe80::1'), entry('::1', true)] }));
  try {
    assert.equal(isExternalIp('2001:db8:1:2::99'), false, 'same /64');
    assert.equal(isExternalIp('2001:db8:1:3::99'), true, 'the neighbouring network is outside');
    assert.equal(isExternalIp('fe80::5'), false);
    assert.equal(isExternalIp(''), false);
    for (const host of ['[2001:db8:1:2::99]', '[2001:db8:1:ff::1]']) { // /56 of the own prefix
      await assert.rejects(async () => { const r = await fetchShopPrice(`http://${host}/p`); if (r.error) throw new Error(r.error); },
        /Heimnetz|privat|nicht erlaubt|intern/i, host);
    }
  } finally { mock.restoreAll(); }
});

/** FRITZ!Box stand-in behind fetch: accepts one password, sessions can be expired. */
function box(password) {
  const b = { calls: [], expired: false, logins: 0 };
  const challenge = 'abc123';
  const answer = `${challenge}-${crypto.createHash('md5').update(Buffer.from(`${challenge}-${password}`, 'utf16le')).digest('hex')}`;
  /** Answer of the stand-in box. */
  const reply = (body, status = 200) => new Response(body, { status });
  mock.method(globalThis, 'fetch', async (url) => {
    const u = new URL(url);
    if (u.pathname === '/login_sid.lua') {
      const given = u.searchParams.get('response');
      if (!given) return reply(`<SessionInfo><Challenge>${challenge}</Challenge></SessionInfo>`);
      if (given !== answer) return reply('<SessionInfo><SID>0000000000000000</SID><BlockTime>8</BlockTime></SessionInfo>');
      b.logins++;
      return reply(`<SessionInfo><SID>s${b.logins}</SID></SessionInfo>`);
    }
    if (b.expired) { b.expired = false; return reply('', 403); }
    b.calls.push(`${u.searchParams.get('switchcmd')} ${u.searchParams.get('ain') ?? ''} ${u.searchParams.get('sid')}`);
    return reply(u.searchParams.get('switchcmd') === 'getswitchlist' ? '11111,22222\n' : '1\n');
  });
  return b;
}

test('FRITZ!DECT: switches exactly the named outlet, logs in again when the session has expired', async () => {
  const b = box('s3cret');
  try {
    const sources = createPowerSources({ getSettings: () => ({ fritz_user: 'u', fritz_pass: 's3cret' }), getMeter: () => null });
    await sources.setSwitch('fritz:11111', 0, true);
    b.expired = true;
    await sources.setSwitch('fritz:22222', 0, false);
    assert.deepEqual(b.calls, ['setswitchon 11111 s1', 'setswitchoff 22222 s2']);
    assert.deepEqual(await sources.expand(['fritz', 'fritz:22222']), ['fritz:11111', 'fritz:22222']);
  } finally { mock.restoreAll(); }
});

test('FRITZ!Box: wrong or missing password switches nothing and says why', async () => {
  const b = box('s3cret');
  try {
    const wrong = createPowerSources({ getSettings: () => ({ fritz_pass: 'wrong' }), getMeter: () => null });
    await assert.rejects(wrong.setSwitch('fritz:11111', 0, true), /Anmeldung abgelehnt \(gesperrt für 8 s\)/);
    const none = createPowerSources({ getSettings: () => ({}), getMeter: () => null });
    await assert.rejects(none.setSwitch('fritz:11111', 0, true), /Passwort/);
    assert.deepEqual(b.calls, []);
  } finally { mock.restoreAll(); }
});
