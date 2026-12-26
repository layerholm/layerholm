// Shared source for app and gateway (concept 4.1): gateway/lib/password-hash.js is an identical copy (check: node layerholm/shared/sync-check.mjs).
// Password hash in the app's format: "scrypt$salt$hash" (salt 16 bytes as hex, scrypt key 32 bytes as hex), compared in constant time.
// Entry points: hashPassword, passwordMatches (sync); hashPasswordAsync, passwordMatchesAsync (a11a-1: scrypt in the thread pool, does not block the process).
// The gateway hands its hashes to the app in the account capsule; both must be able to read them.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const SALT_BYTES = 16;
const SCRYPT_BYTES = 32;
const scryptAsync = promisify(crypto.scrypt);

/**
 * Hash a password with a salt via scrypt (same format as the app: scrypt$salt$hash).
 * @param {string} password
 * @returns {string}
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  return `scrypt$${salt}$${crypto.scryptSync(password, salt, SCRYPT_BYTES).toString('hex')}`;
}

/**
 * Check a password against the stored hash (constant time).
 * @param {string} password
 * @param {string} stored
 * @returns {boolean}
 */
export function passwordMatches(password, stored) {
  const [, salt, hash] = String(stored).split('$');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(password, salt, SCRYPT_BYTES);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/**
 * Like hashPassword, but async: scrypt runs in the thread pool and does not stop the process (a11a-1).
 * @param {string} password
 * @returns {Promise<string>}
 */
export async function hashPasswordAsync(password) {
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  return `scrypt$${salt}$${/** @type {Buffer} */ (await scryptAsync(password, salt, SCRYPT_BYTES)).toString('hex')}`;
}

/**
 * Like passwordMatches, but async (a11a-1).
 * @param {string} password
 * @param {string} stored
 * @returns {Promise<boolean>}
 */
export async function passwordMatchesAsync(password, stored) {
  const [, salt, hash] = String(stored).split('$');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = /** @type {Buffer} */ (await scryptAsync(password, salt, SCRYPT_BYTES));
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
