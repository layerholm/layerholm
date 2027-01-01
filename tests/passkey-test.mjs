// Passkeys through the running app: add with password, sign in, one use per challenge, same locks as with the password, gone with the account.
// The device is a software authenticator (tests/passkey-device.mjs); no browser. Call: node tests/passkey-test.mjs
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer } from './helpers.mjs';
import { passkeyDevice } from './passkey-device.mjs';

/** Change one bit of a signature. */
const flip = (b) => { b[10] ^= 1; };
const PW = crypto.randomBytes(9).toString('hex');
let s = await startServer();
const ORIGIN = `http://localhost:${s.port}`;
const jar = {};

/** A request under a chosen address (Host and Origin), with a cookie per account. */
function call(method, address, body, who = 'a', headers = {}) {
  const data = body === undefined ? '' : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: s.port, method, path: `/api/${address}`, headers: { host: `localhost:${s.port}`, origin: ORIGIN,
      'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...(jar[who] ? { cookie: jar[who] } : {}), ...headers } }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => {
        const cookie = String(res.headers['set-cookie'] || '').match(/layerholm_session=[a-f0-9]{64}/)?.[0];
        if (cookie) jar[who] = cookie;
        let json = text;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode, body: json });
      });
    });
    req.on('error', reject);
    req.end(data);
  });
}
/** Work on the database of the test server. */
const sql = (run) => { const db = new DatabaseSync(path.join(s.data, 'layerholm.db')); try { return run(db); } finally { db.close(); } };
/** Number of stored passkeys. */
const count = () => sql((db) => db.prepare('SELECT COUNT(*) AS n FROM passkeys').get().n);

/** Add a passkey for the account signed in as `who`. */
async function add(who, device, name = 'Handy', bend = {}) {
  const options = await call('POST', 'auth/passkeys/options', { password: PW }, who);
  if (options.status !== 200) return options;
  const answer = device.create(options.body.publicKey, ORIGIN, bend);
  return call('POST', 'auth/passkeys', { ...answer, name }, who);
}
/** Sign in with the device; `who` gets the cookie. */
async function signIn(device, who = 'p', bend = {}, headers = {}, origin = ORIGIN) {
  delete jar[who];
  const options = await call('POST', 'auth/passkey/options', {}, who, headers);
  if (options.status !== 200) return { ...options, options };
  const answer = device.get(options.body.publicKey, origin, bend);
  return { ...(await call('POST', 'auth/passkey/login', answer, who, headers)), answer };
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('POST', 'users', { name: 'worker', password: PW, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'worker', password: PW }, 'w');

  const device = passkeyDevice({ counter: 3 }), chefDevice = passkeyDevice({ alg: -257 });
  ok((await call('POST', 'auth/passkeys/options', { password: 'wrong-password' }, 'w')).status === 400, 'adding needs the password');
  ok((await call('POST', 'auth/passkeys/options', { password: PW }, 'x')).status === 401, 'adding needs a sign-in');
  ok((await add('w', device)).status === 201, 'added');
  ok((await add('a', chefDevice, 'Chef-Stick')).status === 201, 'admin added (RS256)');
  ok((await add('w', device)).status === 400 && count() === 2, 'the same key is not stored twice');
  ok((await add('w', passkeyDevice(), 'x', { origin: 'http://localhost:1' })).status === 400, 'foreign origin refused when adding');
  ok((await add('w', passkeyDevice(), 'x', { rpId: 'evil.example.org' })).status === 400, 'foreign relying party refused when adding');
  // a challenge of one account does not add a key to another, not even with the right password
  const forChef = await call('POST', 'auth/passkeys/options', { password: PW }, 'a');
  const stolen = passkeyDevice().create(forChef.body.publicKey, ORIGIN);
  ok((await call('POST', 'auth/passkeys', { ...stolen, name: 'x' }, 'w')).status === 400 && count() === 2, 'challenge is bound to account and session');

  const stored = sql((db) => db.prepare('SELECT * FROM passkeys WHERE user_id = 2').get());
  ok(!/"d"/.test(stored.public_key) && JSON.parse(stored.public_key).kty === 'EC', 'only the public key is stored');
  const list = await call('GET', 'auth/passkeys', undefined, 'w');
  ok(list.body.items.length === 1 && list.body.items[0].name === 'Handy' && !('public_key' in list.body.items[0]), 'own list without keys');
  ok((await call('PUT', `auth/passkeys/${stored.id}`, { name: 'iPhone' }, 'a')).status === 404, 'nobody renames a foreign passkey');
  ok((await call('DELETE', `auth/passkeys/${stored.id}`, undefined, 'a')).status === 404, 'nobody deletes a foreign passkey');
  ok((await call('PUT', `auth/passkeys/${stored.id}`, { name: 'iPhone' }, 'w')).status === 200, 'renamed');

  const first = await signIn(device);
  ok(first.status === 200 && first.body.user.name === 'worker', `signed in with the passkey (${first.status})`);
  ok((await call('GET', 'auth/me', undefined, 'p')).body.name === 'worker', 'the session works');
  ok((await call('POST', 'auth/passkey/login', first.answer, 'q')).status === 401, 'the same answer a second time is refused');
  ok((await signIn(device, 'q', { challenge: 'ZmFsc2No' })).status === 401, 'wrong challenge');
  ok((await signIn(device, 'q', {}, {}, 'http://localhost:1')).status === 401, 'foreign origin');
  ok((await signIn(device, 'q', { rpId: 'example.org' })).status === 401, 'foreign relying party');
  for (let i = 0; i < 3; i++) ok((await signIn(device, 'q', { signature: flip })).status === 401, 'changed signature');
  sql((db) => db.prepare('DELETE FROM sessions WHERE user_id = 2').run());
  // the failed tries count like wrong passwords: from the fifth on the account waits, with the password too
  const locked = await call('POST', 'auth/login', { name: 'worker', password: PW }, 'q');
  ok(locked.status === 429, `too many failed tries block the account (${locked.status})`);
  s = await s.restartServer();
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  ok((await signIn(device, 'q', { count: 1 })).status === 401, 'counter set back');
  ok((await signIn(device, 'q', { handle: Buffer.from('lh-user-1').toString('base64url') })).status === 401, 'another account named by the device');
  ok((await signIn(passkeyDevice(), 'q', { handle: Buffer.from('lh-user-2').toString('base64url') })).status === 401, 'unknown key');
  sql((db) => db.prepare("UPDATE users SET blocked_at = '2026-12-30' WHERE id = 2").run());
  ok((await signIn(device, 'q')).status === 401, 'blocked account');
  sql((db) => db.prepare('UPDATE users SET blocked_at = NULL WHERE id = 2').run());
  ok((await signIn(device, 'q')).status === 200, 'released again: works');

  const ip = `127.0.0.1:${s.port}`;
  const byIp = await call('POST', 'auth/passkey/options', {}, 'q', { host: ip, origin: `http://${ip}` });
  ok(byIp.status === 400 && /IP-Adresse/.test(byIp.body.error), 'by IP address: one sentence why');
  const plain = await call('POST', 'auth/passkey/options', {}, 'q', { host: 'box.local', origin: 'http://box.local' });
  ok(plain.status === 400 && /HTTPS/.test(plain.body.error), 'without HTTPS: one sentence why');
  const foreign = await call('POST', 'auth/passkey/options', {}, 'q', { host: 'evil.example.com', origin: 'https://evil.example.com' });
  ok(foreign.status === 421, 'an unknown public host name is refused');
  const key = (await call('POST', 'interface/keys', { name: 'k', rights: 'write' })).body.key;
  if (key) ok((await call('GET', 'auth/passkeys', undefined, 'none', { authorization: `Bearer ${key}` })).status === 403, 'API key: no passkeys');

  // from outside: like the password, only for accounts with two-factor sign-in
  sql((db) => db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('external_access', '{\"enabled\":true}')").run());
  s = await s.restartServer();
  const outside = { 'x-forwarded-for': '203.0.113.7', 'x-forwarded-proto': 'https' };
  const away = await signIn(device, 'o', {}, outside);
  ok(away.status === 401 && /Zwei-Faktor/.test(away.body.error), 'from outside without two-factor: refused like the password');
  sql((db) => db.prepare("UPDATE users SET totp_secret = 'JBSWY3DPEHPK3PXP' WHERE id = 2").run());
  const withTwoFactor = await signIn(device, 'o', {}, outside);
  ok(withTwoFactor.status === 200 && (await call('GET', 'auth/me', undefined, 'o', outside)).status === 200, 'with two-factor: the passkey stands for both');

  // the data of all accounts, without keys
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  const zip = (await call('GET', 'comfort/all.zip')).status;
  ok(zip === 200, 'data export');
  // admin sets a new password: sessions and passkeys of that account are gone
  ok((await call('PUT', 'users/2', { password: `${PW}x` })).status === 200, 'new password by the admin');
  ok(sql((db) => db.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = 2').get().n) === 0, 'its passkeys are removed');
  ok((await signIn(device, 'q')).status === 401, 'the old passkey does not sign in');
  ok((await call('POST', 'auth/passkeys/options', { password: PW }, 'w')).status === 401, 'its sessions are gone');
  // own password change keeps the own passkeys and ends the other sessions
  await signIn(chefDevice, 'c2');
  ok((await call('POST', 'auth/password', { old: PW, password: `${PW}y` })).status === 200, 'own password changed');
  ok((await call('GET', 'auth/me', undefined, 'c2')).status === 401 && count() === 1, 'other session ended, own passkey stays');
  ok((await signIn(chefDevice, 'c3')).status === 200, 'and still signs in');
  // a version without passkeys sets a new password and leaves the rows: they must not open anything afterwards
  const before = sql((db) => db.prepare('SELECT pass FROM users WHERE id = 1').get().pass);
  sql((db) => db.prepare('UPDATE users SET pass = ? WHERE id = 1').run(`${before}0`));
  ok((await signIn(chefDevice, 'c4')).status === 401, 'password set elsewhere: the passkey is refused');
  sql((db) => db.prepare('UPDATE users SET pass = ? WHERE id = 1').run(before));
  // deleting an account deletes its passkeys
  await call('POST', 'users', { name: 'brief', password: PW, role: 'view' });
  await call('POST', 'auth/login', { name: 'brief', password: PW }, 'k');
  ok((await add('k', passkeyDevice())).status === 201 && count() === 2, 'third account added one');
  ok((await call('DELETE', 'users/3')).status === 200 && count() === 1, 'gone with the account');
} finally {
  await s.stop();
}
