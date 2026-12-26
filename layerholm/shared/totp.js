// Shared source for app and gateway (concept 4.1): gateway/lib/totp.js is an identical copy (check: node layerholm/shared/sync-check.mjs).
// Two-factor (TOTP per RFC 6238) and backup codes; same behavior as lib/auth/auth.js of the app (test 'pforte-konten').
// Entry points: newSecret, checkTotp, newBackupCodes, backupCodeRedeem. Secrets never appear in logs.
import crypto from 'node:crypto';

/** Form of a TOTP secret (Base32, 16 to 64 characters); the app checks the same rule at its capsule (layerholm/lib/gateway/gateway-link.js). */
export const SECRET_FORM = /^[A-Z2-7]{16,64}$/;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_MS = 30000;
const MODULO = 1000000;
const PLACES = 6;
const SECRET_BYTES = 20;
const REPLACEMENT_COUNT = 8;
const REPLACEMENT_BYTES = 5;
const BITS_PER_BYTE = 8;
const BITS_PER_CHAR = 5;
const BYTE_MASK = 255;
const CHARS_MASK = 31;
const POSITIVE_MASK = 0x7fffffff;
const NIBBLE_MASK = 15;
const DEVIATIONS = [0, -1, 1];
const SIX_DIGITS = /^\d{6}$/;

/**
 * Bytes as Base32 (no padding), as authenticator apps expect it.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
function base32Encode(bytes) {
  let bits = 0;
  let buffer = 0;
  let out = '';
  for (const b of bytes) {
    buffer = (buffer << BITS_PER_BYTE) | b;
    bits += BITS_PER_BYTE;
    while (bits >= BITS_PER_CHAR) {
      out += BASE32[(buffer >>> (bits - BITS_PER_CHAR)) & CHARS_MASK];
      bits -= BITS_PER_CHAR;
    }
  }
  return bits > 0 ? out + BASE32[(buffer << (BITS_PER_CHAR - bits)) & CHARS_MASK] : out;
}

/**
 * Base32 back to bytes; foreign characters are skipped.
 * @param {string} text
 * @returns {Buffer}
 */
function base32Read(text) {
  let bits = 0;
  let buffer = 0;
  const out = [];
  for (const z of String(text).toUpperCase().replace(/[^A-Z2-7]/g, '')) {
    buffer = (buffer << BITS_PER_CHAR) | BASE32.indexOf(z);
    bits += BITS_PER_CHAR;
    if (bits >= BITS_PER_BYTE) {
      out.push((buffer >>> (bits - BITS_PER_BYTE)) & BYTE_MASK);
      bits -= BITS_PER_BYTE;
    }
  }
  return Buffer.from(out);
}

/**
 * Code for one time step.
 * @param {string} secret Base32
 * @param {number} counter Unix time divided by 30 s
 * @returns {string}
 */
function codeFor(secret, counter) {
  const message = Buffer.alloc(BITS_PER_BYTE);
  message.writeBigUInt64BE(BigInt(counter));
  const mac = crypto.createHmac('sha1', base32Read(secret)).update(message).digest();
  const start = mac[mac.length - 1] & NIBBLE_MASK;
  return String((mac.readUInt32BE(start) & POSITIVE_MASK) % MODULO).padStart(PLACES, '0');
}

/**
 * Compare equal texts in constant time.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function same(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * New secret (160 bits) as Base32.
 * @returns {string}
 */
export function newSecret() {
  return base32Encode(crypto.randomBytes(SECRET_BYTES));
}

/**
 * Check a code (±1 time step); a time step counts only once.
 * @param {string|null} secret
 * @param {string} code
 * @param {number} last last used time step
 * @param {number} [nowMs]
 * @returns {number|null} used time step or null
 */
export function checkTotp(secret, code, last, nowMs = Date.now()) {
  const digits = String(code || '').replace(/\s/g, '');
  if (!secret || !SIX_DIGITS.test(digits)) return null;
  const now = Math.floor(nowMs / STEP_MS);
  for (const d of DEVIATIONS) {
    if (now + d > (last || 0) && same(codeFor(secret, now + d), digits)) return now + d;
  }
  return null;
}

/**
 * Code for "now" (needed only for tests and the invitation check).
 * @param {string} secret
 * @param {number} [nowMs]
 * @returns {string}
 */
export function codeNow(secret, nowMs = Date.now()) {
  return codeFor(secret, Math.floor(nowMs / STEP_MS));
}

/**
 * SHA-256 of a backup code (only hashes are stored).
 * @param {string} code
 * @returns {string}
 */
function hashReplacement(code) {
  return crypto.createHash('sha256').update(code.replace(/[^0-9a-f]/gi, '').toLowerCase()).digest('hex');
}

/**
 * New backup codes: plain text for display, hashes for storing.
 * @returns {{ plaintext: string[], hashes: string[] }}
 */
export function newBackupCodes() {
  const plaintext = Array.from({ length: REPLACEMENT_COUNT }, () => crypto.randomBytes(REPLACEMENT_BYTES).toString('hex').replace(/^(.{5})(.{5})$/, '$1-$2'));
  return { plaintext, hashes: plaintext.map(hashReplacement) };
}

/**
 * Redeem a backup code: on a match its hash is removed from the list.
 * @param {string[]} hashes stored hashes
 * @param {string} code
 * @returns {string[]|null} list without the code, or null
 */
export function backupCodeRedeem(hashes, code) {
  const h = hashReplacement(String(code || ''));
  return hashes.some((x) => same(x, h)) ? hashes.filter((x) => x !== h) : null;
}

/**
 * otpauth address for authenticator apps.
 * @param {string} secret
 * @param {string} name
 * @returns {string}
 */
export function otpAddress(secret, name) {
  return `otpauth://totp/Layerholm:${encodeURIComponent(name || 'Gast')}?secret=${secret}&issuer=Layerholm`;
}
