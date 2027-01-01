// A software authenticator for tests: builds the answers of navigator.credentials.create()/get() with real keys, and can bend each part.
// Not a browser: tests/passkey-edge-test.mjs walks the same way with the virtual authenticator of Edge.
import crypto from 'node:crypto';

/** SHA-256. */
const sha256 = (data) => crypto.createHash('sha256').update(data).digest();
/** base64url text. */
const b64 = (data) => Buffer.from(data).toString('base64url');

/** CBOR head. @param {number} major @param {number} n @returns {Buffer} */
function head(major, n) {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  if (n < 65536) return Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  const out = Buffer.alloc(5, (major << 5) | 26);
  out.writeUInt32BE(n, 1);
  return out;
}

/** CBOR of numbers, strings, buffers, arrays, Maps. @param {unknown} v @returns {Buffer} */
export function cbor(v) {
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'string') return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  if (Array.isArray(v)) return Buffer.concat([head(4, v.length), ...v.map(cbor)]);
  const pairs = [.../** @type {Map<unknown, unknown>} */ (v)];
  return Buffer.concat([head(5, pairs.length), ...pairs.flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}

/** COSE key of a public key. @param {crypto.KeyObject} key @param {number} alg @returns {Map<number, unknown>} */
function coseOf(key, alg) {
  const jwk = key.export({ format: 'jwk' });
  /** Bytes of a base64url text. */
  const bytes = (t) => Buffer.from(String(t), 'base64url');
  if (alg === -7) return new Map([[1, 2], [3, -7], [-1, 1], [-2, bytes(jwk.x)], [-3, bytes(jwk.y)]]);
  return new Map([[1, 3], [3, -257], [-1, bytes(jwk.n)], [-2, bytes(jwk.e)]]);
}

/** Client data. @returns {Buffer} */
const clientData = (type, challenge, origin, more) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false, ...more }));

/** Head of the authenticator data. @returns {Buffer} */
function authHead(rpId, flags, count) {
  const out = Buffer.alloc(37);
  sha256(rpId).copy(out, 0);
  out[32] = flags;
  out.writeUInt32BE(count, 33);
  return out;
}

/** The answer of create(); bend: type, challenge, rpId, flags, client, cose, extra. */
function createAnswer(device, options, origin, bend) {
  device.handle = options.user.id;
  const cose = cbor(bend.cose || coseOf(device.pair.publicKey, device.alg));
  const head = authHead(bend.rpId || options.rp.id, bend.flags ?? 0x45, device.counter);
  const authData = Buffer.concat([head, Buffer.alloc(16), Buffer.from([0, device.id.length]), device.id, cose, bend.extra || Buffer.alloc(0)]);
  const attestationObject = cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
  const data = clientData(bend.type || 'webauthn.create', bend.challenge || options.challenge, bend.origin || origin, bend.client);
  return { id: b64(device.id), response: { clientDataJSON: b64(data), attestationObject: b64(attestationObject) } };
}

/** The answer of get(); bend: type, challenge, rpId, flags, client, count, handle, signature, key. */
function getAnswer(device, options, origin, bend) {
  if (device.counter) device.counter++;
  const authData = authHead(bend.rpId || options.rpId, bend.flags ?? 0x05, bend.count ?? device.counter);
  const data = clientData(bend.type || 'webauthn.get', bend.challenge || options.challenge, bend.origin || origin, bend.client);
  const signature = crypto.sign('sha256', Buffer.concat([authData, sha256(data)]), bend.key || device.pair.privateKey);
  if (bend.signature) bend.signature(signature);
  return { id: b64(device.id), response: { clientDataJSON: b64(data), authenticatorData: b64(authData), signature: b64(signature),
    userHandle: bend.handle ?? device.handle } };
}

/**
 * A device with one key.
 * @param {{ alg?: -7|-257, counter?: number }} [opt]
 */
export function passkeyDevice({ alg = -7, counter = 0 } = {}) {
  const pair = alg === -7 ? crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }) : crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const device = { id: crypto.randomBytes(32), alg, counter, handle: '', pair };
  return Object.assign(device, {
    /** @param {any} options publicKey options of the server @param {string} origin @param {Record<string, any>} [bend] */
    create: (options, origin, bend = {}) => createAnswer(device, options, origin, bend),
    /** @param {any} options publicKey options of the server @param {string} origin @param {Record<string, any>} [bend] */
    get: (options, origin, bend = {}) => getAnswer(device, options, origin, bend),
  });
}
