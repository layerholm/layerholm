// Do certificate and key of the own HTTPS fit together? One source for the app (settings page) and the Windows setup: the setup unpacks this file
// alone and runs it with its own node.exe (tools/windows/https.iss), so it imports nothing but Node. Run like that, the answer is only the exit
// code: nothing about the files is printed, so that the key never reaches a log.
// Run: node tls-check.mjs --check <certificate.pem> <key.pem>
import crypto from 'node:crypto';
import fs from 'node:fs';
import tls from 'node:tls';

/** Exit codes; https.iss and lib/http/https-choice.js have a message for every one. */
export const CODES = { ok: 0, certUnreadable: 2, keyUnreadable: 3, noCert: 4, noKey: 5, keyEncrypted: 6, mismatch: 7, expired: 8, early: 9, refused: 10 };

/** @param {string} file @returns {string|null} content, null = not readable */
function read(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

/** @param {string} pem @returns {crypto.X509Certificate|null} the first certificate of the file (the server one) */
function certificate(pem) {
  if (!pem.includes('-----BEGIN CERTIFICATE-----')) return null;
  try { return new crypto.X509Certificate(pem); } catch { return null; }
}

/** @param {string} pem @returns {crypto.KeyObject|number} the private key, otherwise the exit code */
function privateKey(pem) {
  try { return crypto.createPrivateKey(pem); } catch (e) {
    const code = /** @type {{ code?: string }} */ (e).code;
    return code === 'ERR_MISSING_PASSPHRASE' || pem.includes('ENCRYPTED') ? CODES.keyEncrypted : CODES.noKey;
  }
}

/**
 * @param {string} cert content of the certificate file
 * @param {string} key content of the key file
 * @param {number} [now]
 * @returns {number} one of CODES
 */
export function checkPair(cert, key, now = Date.now()) {
  const first = certificate(cert), secret = privateKey(key);
  if (!first) return CODES.noCert;
  if (typeof secret === 'number') return secret;
  if (!first.checkPrivateKey(secret)) return CODES.mismatch;
  if (Date.parse(first.validTo) < now) return CODES.expired;
  if (Date.parse(first.validFrom) > now) return CODES.early;
  try { tls.createSecureContext({ cert, key }); } catch { return CODES.refused; }
  return CODES.ok;
}

/** @param {string} certFile @param {string} keyFile @returns {number} exit code */
function run(certFile, keyFile) {
  const cert = read(certFile), key = read(keyFile);
  if (cert === null) return CODES.certUnreadable;
  return key === null ? CODES.keyUnreadable : checkPair(cert, key);
}

if (process.argv[2] === '--check') process.exitCode = run(process.argv[3] ?? '', process.argv[4] ?? '');
