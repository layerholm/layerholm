// Checks of WebAuthn answers (W3C "Web Authentication", level 2/3), with node:crypto only. Pure functions, no database.
// verifyRegistration: the new public key of navigator.credentials.create(). verifyAssertion: the signature of navigator.credentials.get().
// Always required: the right challenge, origin and relying party, "user present" and "user verified", no cross-origin frame.
// Attestation is not asked for ("none") and not relied on: which make of device it is does not matter here.
import crypto from 'node:crypto';
import { sameConstantTime } from '../util/util.js';
import { cborRead } from './cbor.js';

const FLAG_PRESENT = 0x01, FLAG_VERIFIED = 0x04, FLAG_BACKUP_ELIGIBLE = 0x08, FLAG_BACKED_UP = 0x10, FLAG_ATTESTED = 0x40, FLAG_EXTENSIONS = 0x80;
const RP_HASH_END = 32, FLAGS_AT = 32, COUNT_AT = 33, HEAD_LENGTH = 37, AAGUID_LENGTH = 16;
const MAX_CLIENT_DATA = 4096, MAX_AUTH_DATA = 4096, MAX_ATTESTATION = 16384, MAX_SIGNATURE = 1024, MAX_CREDENTIAL_ID = 1023, MIN_CREDENTIAL_ID = 16;
const RSA_MIN_BYTES = 256, RSA_MAX_BYTES = 512, EC_BYTES = 32;
export const ALG_ES256 = -7, ALG_RS256 = -257;
/** Labels and values of a COSE key (RFC 9053): kind, algorithm, then per kind curve, x, y or modulus and exponent. */
const COSE_KTY = 1, COSE_ALG = 3, COSE_CRV = -1, COSE_X = -2, COSE_Y = -3, COSE_N = -1, COSE_E = -2, KTY_EC = 2, KTY_RSA = 3, CRV_P256 = 1;
const RSA_MAX_EXPONENT_BYTES = 4, B64_BYTES = 3, B64_CHARS = 4;

/** A refused answer; the reason goes into the log, never to the caller. */
export class PasskeyError extends Error {}

/** Refuse. @param {string} reason @returns {never} */
function refuse(reason) { throw new PasskeyError(reason); }

/** SHA-256. @param {Buffer|string} data @returns {Buffer} */
const sha256 = (data) => crypto.createHash('sha256').update(data).digest();

/**
 * base64url text of the browser to bytes; anything else or too long is refused.
 * @param {unknown} text
 * @param {number} max most bytes
 * @returns {Buffer}
 */
export function fromB64url(text, max) {
  if (typeof text !== 'string' || !text || text.length > Math.ceil(max * B64_CHARS / B64_BYTES) || !/^[A-Za-z0-9_-]+$/.test(text)) refuse('encoding');
  return Buffer.from(/** @type {string} */ (text), 'base64url');
}

/**
 * The clientDataJSON as object (not checked yet).
 * @param {unknown} encoded base64url
 * @returns {{ raw: Buffer, data: Record<string, unknown> }}
 */
export function clientDataOf(encoded) {
  const raw = fromB64url(encoded, MAX_CLIENT_DATA);
  let data = null;
  try { data = JSON.parse(raw.toString('utf8')); } catch { refuse('client data'); }
  if (!data || typeof data !== 'object') refuse('client data');
  return { raw, data };
}

/**
 * Check type, challenge, origin and frame of the client data.
 * @param {Record<string, unknown>} data
 * @param {string} type 'webauthn.create' or 'webauthn.get'
 * @param {{ challenge: string, origin: string }} expected
 * @returns {void}
 */
function checkClientData(data, type, expected) {
  if (data.type !== type) refuse('type');
  if (data.challenge !== expected.challenge) refuse('challenge');
  if (data.origin !== expected.origin) refuse('origin');
  if (data.crossOrigin !== undefined && data.crossOrigin !== false) refuse('cross origin');
  if (data.topOrigin !== undefined) refuse('cross origin');
}

/**
 * Fixed head of the authenticator data: relying party, flags, counter.
 * @param {Buffer} authData
 * @param {string} rpId
 * @returns {{ flags: number, signCount: number }}
 */
function checkHead(authData, rpId) {
  if (authData.length < HEAD_LENGTH) refuse('authenticator data');
  if (!sameConstantTime(authData.subarray(0, RP_HASH_END), sha256(rpId))) refuse('relying party');
  const flags = authData[FLAGS_AT];
  if (!(flags & FLAG_PRESENT)) refuse('user not present');
  if (!(flags & FLAG_VERIFIED)) refuse('user not verified');
  if (flags & FLAG_BACKED_UP && !(flags & FLAG_BACKUP_ELIGIBLE)) refuse('flags');
  return { flags, signCount: authData.readUInt32BE(COUNT_AT) };
}

/** The rest behind the head (or key): nothing, or exactly one extension map when the flag says so. @param {Buffer} rest @param {number} flags */
function checkTail(rest, flags) {
  if (!(flags & FLAG_EXTENSIONS)) { if (rest.length) refuse('trailing bytes'); return; }
  const { value, length } = cborRead(rest);
  if (!(value instanceof Map) || length !== rest.length) refuse('extensions');
}

/** Coordinate or number of a key as byte string of the allowed size. @param {unknown} v @param {number} min @param {number} max @returns {string} */
function keyBytes(v, min, max) {
  if (!Buffer.isBuffer(v) || v.length < min || v.length > max) refuse('key');
  return /** @type {Buffer} */ (v).toString('base64url');
}

/**
 * COSE key to JWK: ES256 (P-256) or RS256 (2048 to 4096 bit), nothing else.
 * @param {Map<unknown, unknown>} cose
 * @returns {{ alg: number, jwk: Record<string, string> }}
 */
function jwkOfCose(cose) {
  const kty = cose.get(COSE_KTY), alg = cose.get(COSE_ALG);
  /** One coordinate of the curve point. @param {number} label @returns {string} */
  const coordinate = (label) => keyBytes(cose.get(label), EC_BYTES, EC_BYTES);
  if (kty === KTY_EC && alg === ALG_ES256 && cose.get(COSE_CRV) === CRV_P256) return { alg, jwk: { kty: 'EC', crv: 'P-256', x: coordinate(COSE_X), y: coordinate(COSE_Y) } };
  if (kty === KTY_RSA && alg === ALG_RS256) {
    return { alg, jwk: { kty: 'RSA', n: keyBytes(cose.get(COSE_N), RSA_MIN_BYTES, RSA_MAX_BYTES), e: keyBytes(cose.get(COSE_E), 1, RSA_MAX_EXPONENT_BYTES) } };
  }
  return refuse('algorithm');
}

/**
 * The new credential behind the head of the authenticator data.
 * @param {Buffer} authData
 * @param {number} flags
 * @returns {{ credentialId: Buffer, alg: number, jwk: Record<string, string> }}
 */
function credentialOf(authData, flags) {
  if (!(flags & FLAG_ATTESTED)) refuse('no credential');
  let at = HEAD_LENGTH + AAGUID_LENGTH;
  if (authData.length < at + 2) refuse('authenticator data');
  const length = authData.readUInt16BE(at);
  at += 2;
  if (length < MIN_CREDENTIAL_ID || length > MAX_CREDENTIAL_ID || authData.length <= at + length) refuse('credential id');
  const credentialId = Buffer.from(authData.subarray(at, at + length));
  const rest = authData.subarray(at + length);
  const key = cborRead(rest);
  if (!(key.value instanceof Map)) refuse('key');
  checkTail(rest.subarray(key.length), flags);
  return { credentialId, ...jwkOfCose(/** @type {Map<unknown, unknown>} */ (key.value)) };
}

/** Public key object of a stored JWK; a point that is not on the curve fails here. @param {Record<string, string>} jwk */
function publicKeyOf(jwk) {
  try { return crypto.createPublicKey({ key: jwk, format: 'jwk' }); } catch { return refuse('key'); }
}

/** Run a check; every unexpected error of the parsers is a refusal too. @template T @param {() => T} check @returns {T} */
function guarded(check) {
  try { return check(); } catch (e) { if (e instanceof PasskeyError) throw e; return refuse('unreadable'); }
}

/** The attestation object: only its authenticator data is used. @param {unknown} encoded @returns {Buffer} */
function authDataOfAttestation(encoded) {
  const raw = fromB64url(encoded, MAX_ATTESTATION);
  const { value, length } = cborRead(raw);
  if (!(value instanceof Map) || length !== raw.length) refuse('attestation');
  const authData = /** @type {Map<unknown, unknown>} */ (value).get('authData');
  if (!Buffer.isBuffer(authData) || authData.length > MAX_AUTH_DATA) refuse('attestation');
  return /** @type {Buffer} */ (authData);
}

/**
 * Check the answer of navigator.credentials.create().
 * @param {{ clientDataJSON?: unknown, attestationObject?: unknown }} response base64url fields
 * @param {{ challenge: string, origin: string, rpId: string }} expected
 * @returns {{ credentialId: string, alg: number, jwk: Record<string, string>, signCount: number }}
 * @throws {PasskeyError}
 */
export function verifyRegistration(response, expected) {
  return guarded(() => {
    checkClientData(clientDataOf(response.clientDataJSON).data, 'webauthn.create', expected);
    const authData = authDataOfAttestation(response.attestationObject);
    const { flags, signCount } = checkHead(authData, expected.rpId);
    const { credentialId, alg, jwk } = credentialOf(authData, flags);
    publicKeyOf(jwk);
    return { credentialId: credentialId.toString('base64url'), alg, jwk, signCount };
  });
}

/**
 * Check the answer of navigator.credentials.get() against the stored key.
 * A counter that does not grow (unless both are 0, as with synced passkeys) means a copied key: refused.
 * @param {{ clientDataJSON?: unknown, authenticatorData?: unknown, signature?: unknown }} response base64url fields
 * @param {{ challenge: string, origin: string, rpId: string, alg: number, jwk: Record<string, string>, signCount: number }} expected
 * @returns {{ signCount: number }}
 * @throws {PasskeyError}
 */
export function verifyAssertion(response, expected) {
  return guarded(() => {
    const client = clientDataOf(response.clientDataJSON);
    checkClientData(client.data, 'webauthn.get', expected);
    const authData = fromB64url(response.authenticatorData, MAX_AUTH_DATA);
    const { flags, signCount } = checkHead(authData, expected.rpId);
    if (flags & FLAG_ATTESTED) refuse('flags');
    checkTail(authData.subarray(HEAD_LENGTH), flags);
    const signed = Buffer.concat([authData, sha256(client.raw)]);
    const signature = fromB64url(response.signature, MAX_SIGNATURE);
    if (![ALG_ES256, ALG_RS256].includes(expected.alg)) refuse('algorithm');
    if (!crypto.verify('sha256', signed, publicKeyOf(expected.jwk), signature)) refuse('signature');
    if ((signCount || expected.signCount) && signCount <= expected.signCount) refuse('counter');
    return { signCount };
  });
}
