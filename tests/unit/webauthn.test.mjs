// Checks of WebAuthn answers (lib/auth/webauthn.js, lib/auth/cbor.js) with a software authenticator: right answers pass, every bent one is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyRegistration, verifyAssertion, PasskeyError } from '../../layerholm/lib/auth/webauthn.js';
import { cborRead } from '../../layerholm/lib/auth/cbor.js';
import { createChallenges, passkeyPlace } from '../../layerholm/lib/auth/passkeys.js';
import { passkeyDevice, cbor } from '../passkey-device.mjs';

const ORIGIN = 'https://app.example.org', RP = 'app.example.org';
const CREATE = { challenge: 'Y2hhbGxlbmdl', rp: { id: RP }, user: { id: 'aGFuZGxl' } };
const GET = { challenge: 'YW5vdGhlcg', rpId: RP };
const EXPECT = { challenge: CREATE.challenge, origin: ORIGIN, rpId: RP };

/** Registered device and what the server stored. */
function registered(opt) {
  const device = passkeyDevice(opt);
  const key = verifyRegistration(device.create(CREATE, ORIGIN).response, EXPECT);
  return { device, stored: { challenge: GET.challenge, origin: ORIGIN, rpId: RP, alg: key.alg, jwk: key.jwk, signCount: key.signCount } };
}

for (const alg of /** @type {const} */ ([-7, -257])) {
  test(`register and sign in, algorithm ${alg}`, () => {
    const { device, stored } = registered({ alg, counter: 5 });
    assert.equal(stored.signCount, 5);
    assert.deepEqual(verifyAssertion(device.get(GET, ORIGIN).response, stored), { signCount: 6 });
  });
}

test('a device without counter (synced passkey) may stay at 0', () => {
  const { device, stored } = registered();
  assert.equal(verifyAssertion(device.get(GET, ORIGIN).response, stored).signCount, 0);
});

/** Change the last bit of a signature. */
const flip = (s) => { s[s.length - 1] ^= 1; };

/** Manipulated sign-ins: what is bent, and the reason in the refusal. */
const BENT = [
  ['wrong challenge', { challenge: 'ZmFsc2No' }, 'challenge'],
  ['foreign origin', { origin: 'https://evil.example.org' }, 'origin'],
  ['other scheme', { origin: 'http://app.example.org' }, 'origin'],
  ['foreign relying party', { rpId: 'example.org' }, 'relying party'],
  ['wrong type', { type: 'webauthn.create' }, 'type'],
  ['cross origin', { client: { crossOrigin: true } }, 'cross origin'],
  ['inside a foreign frame', { client: { topOrigin: 'https://evil.example.org' } }, 'cross origin'],
  ['user not present', { flags: 0x04 }, 'user not present'],
  ['user not verified', { flags: 0x01 }, 'user not verified'],
  ['backed up without being eligible', { flags: 0x15 }, 'flags'],
  ['attested data in a sign-in', { flags: 0x45 }, 'flags'],
  ['extension flag without extensions', { flags: 0x85 }, 'unreadable'],
  ['changed signature', { signature: flip }, 'signature'],
  ['signature of another key', { key: crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey }, 'signature'],
  ['counter set back', { count: 3 }, 'counter'],
  ['counter repeated', { count: 5 }, 'counter'],
  ['counter back to 0', { count: 0 }, 'counter'],
];
for (const [name, bend, reason] of BENT) {
  test(`sign-in refused: ${name}`, () => {
    const { device, stored } = registered({ counter: 5 });
    const answer = device.get(GET, ORIGIN, bend).response;
    assert.throws(() => verifyAssertion(answer, stored), (e) => e instanceof PasskeyError && e.message === reason);
  });
}

test('sign-in refused: changed data after signing', () => {
  const { device, stored } = registered({ counter: 5 });
  const answer = device.get(GET, ORIGIN).response;
  const data = Buffer.from(answer.authenticatorData, 'base64url');
  data.writeUInt32BE(99, 33);
  assert.throws(() => verifyAssertion({ ...answer, authenticatorData: data.toString('base64url') }, stored), /signature/);
});

test('sign-in refused: missing, oversized and garbage fields', () => {
  const { device, stored } = registered();
  const good = device.get(GET, ORIGIN).response;
  for (const field of ['clientDataJSON', 'authenticatorData', 'signature']) {
    for (const value of [undefined, '', 5, 'a b', 'A'.repeat(20000), 'AAAA']) {
      assert.throws(() => verifyAssertion({ ...good, [field]: value }, stored), PasskeyError, `${field} ${String(value).slice(0, 9)}`);
    }
  }
});

test('registration refused: origin, relying party, challenge, type, flags, key kind, weak or broken key', () => {
  const weak = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey.export({ format: 'jwk' });
  const bends = [{ origin: 'https://evil.example.org' }, { rpId: 'evil.example.org' }, { challenge: 'eA' }, { type: 'webauthn.get' }, { flags: 0x41 },
    { flags: 0x05 }, { cose: new Map([[1, 2], [3, -8], [-1, 1], [-2, Buffer.alloc(32)], [-3, Buffer.alloc(32)]]) },
    { cose: new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.alloc(32, 1)], [-3, Buffer.alloc(32, 1)]]) }, // not on the curve
    { cose: new Map([[1, 3], [3, -257], [-1, Buffer.from(String(weak.n), 'base64url')], [-2, Buffer.from([1, 0, 1])]]) },
    { extra: Buffer.from([0]) }];
  for (const bend of bends) {
    const answer = passkeyDevice().create(CREATE, ORIGIN, bend).response;
    assert.throws(() => verifyRegistration(answer, EXPECT), PasskeyError, JSON.stringify(Object.keys(bend)));
  }
});

test('CBOR: only the subset, strictly', () => {
  assert.equal(cborRead(cbor(new Map([['a', [1, -2, Buffer.from('x')]]]))).value.get('a')[1], -2);
  const bad = { indefinite: [0x5f, 0xff], tag: [0xc0, 0x00], float: [0xfa, 0, 0, 0, 0], '64 bit': [0x1b, 0, 0, 0, 0, 0, 0, 0, 1], 'not shortest': [0x18, 0x01],
    'duplicate key': [0xa2, 0x01, 0x02, 0x01, 0x03], truncated: [0x43, 1], 'deep nesting': [0x81, 0x81, 0x81, 0x81, 0x81, 0x00], 'huge array': [0x98, 0xff],
    'buffer key': [0xa1, 0x41, 0x00, 0x00], 'bad utf-8': [0x61, 0xff], undefined: [0xf7], empty: [] };
  for (const [name, bytes] of Object.entries(bad)) assert.throws(() => cborRead(Buffer.from(bytes)), name);
});

test('challenges: once, not after their time, limited per address', async () => {
  const c = createChallenges(30);
  const first = c.issue({ address: 'a', purpose: 'login' });
  assert.equal(c.take(first)?.purpose, 'login');
  assert.equal(c.take(first), null, 'second use');
  const late = c.issue({ address: 'a' });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(c.take(late), null, 'expired');
  const many = createChallenges();
  const issued = Array.from({ length: 25 }, () => many.issue({ address: 'a' }));
  assert.equal(many.size(), 10);
  assert.equal(many.take(issued[0]), null, 'the oldest is gone');
  assert.ok(many.take(issued[24]));
});

test('the address: https or localhost, with a name, the same as the request', () => {
  /** Result for an Origin and Host header. */
  const place = (origin, host) => passkeyPlace({ headers: { origin, host } });
  assert.deepEqual(place('https://app.example.org:8443', 'app.example.org:8443'), { origin: 'https://app.example.org:8443', rpId: 'app.example.org' });
  assert.equal(place('http://localhost:3000', 'localhost:3000').rpId, 'localhost');
  for (const [origin, host] of [['http://box.local', 'box.local'], ['https://192.168.1.5', '192.168.1.5'], ['http://127.0.0.1:3000', '127.0.0.1:3000'],
    ['https://[fd00::1]', '[fd00::1]'], ['https://evil.example.org', 'app.example.org'], [undefined, 'box.local']]) {
    assert.ok(place(origin, host).reason, `${origin} at ${host}`);
  }
});
