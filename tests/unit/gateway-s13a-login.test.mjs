// Gateway sign-in (audit run 13, s13a-3): a refusal after the right password (access kind, missing second factor) counts for the
// throttle and is logged, the question for the code counts only for this name from this address - nobody else is locked out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createThrottle } from '../../layerholm/gateway/lib/throttle.js';
import { createAccounts } from '../../layerholm/gateway/lib/accounts.js';
import { createLog } from '../../layerholm/gateway/lib/log.js';
import { hashPassword } from '../../layerholm/gateway/lib/password-hash.js';
import { createSessions } from '../../layerholm/gateway/lib/sessions.js';
import { setSetting } from '../../layerholm/gateway/lib/helpers.js';

const T0 = 1_800_000_000;
const PW = 'Lila-Pinguin-Tanzt-77!';

/** Gateway building blocks with one account without and one with two-factor. */
function layout(fromOutside) {
  const db = openDb(':memory:');
  setSetting(db, 'from_outside', fromOutside ? '1' : '0');
  const fresh = db.prepare('INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, totp_secret, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1)');
  fresh.run('k1', 1, 'Anna', 'anna', hashPassword(PW), null, 'active');
  fresh.run('k2', 2, 'Bob', 'bob', hashPassword(PW), 'JBSWY3DPEHPK3PXP', 'active');
  const lines = [];
  const log = createLog({ write: (line) => lines.push(line), nowMs: () => T0 * 1000 });
  const accounts = createAccounts({ db, nowSec: () => T0, sessions: createSessions({ db, nowSec: () => T0 }),
    throttle: createThrottle({ nowMs: () => T0 * 1000 }), log });
  /** Status of one sign-in attempt (200 = signed in). */
  const attempt = async (name, address, outside = true) => {
    try { await accounts.signIn({ name, password: PW, outside, address }); return 200; } catch (e) { return e.status; } // the status is what the test asks for
  };
  return { attempt, lines };
}

/** Statuses of n attempts in a row. */
async function row(u, name, address, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(await u.attempt(name, address));
  return out;
}

for (const [label, fromOutside, name] of [['only at home', false, 'Anna'], ['two-factor required', true, 'Anna'], ['code asked', true, 'Bob']]) {
  test(`right password, ${label}: counted, logged, only this sender is blocked`, async () => {
    const u = layout(fromOutside);
    const refused = name === 'Bob' ? 401 : 403;
    assert.deepEqual(await row(u, name, '203.0.113.50', 7), [refused, refused, refused, refused, refused, 429, 429]);
    assert.ok(u.lines.some((line) => /login_failed .*ext_id=\d .*password=right/.test(line)), u.lines.join('\n'));
    assert.ok(!u.lines.join('\n').includes(PW));
    assert.equal(await u.attempt(name, '203.0.113.51'), refused, 'another address is not blocked');
  });
}

test('the question for the code alone never blocks a name for other addresses', async () => {
  const u = layout(true);
  for (let i = 0; i < 20; i++) await row(u, 'Bob', `198.51.100.${i}`, 5);
  assert.equal(await u.attempt('Bob', '203.0.113.9'), 401);
});
