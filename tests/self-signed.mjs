// A self-signed test certificate made in memory with Node only (no openssl, nothing goes into a certificate store).
// makePair(folder, name, { fromDays, toDays, host }) writes <name>.pem and <name>-key.pem and returns both paths.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DAY_MS = 86400000;
/** DER tags */
const SEQUENCE = 0x30, SET = 0x31, INTEGER = 0x02, BIT_STRING = 0x03, OCTETS = 0x04, OID = 0x06, UTF8 = 0x0c, UTC_TIME = 0x17;
/** Context tags: version [0], extensions [3], a host name [2] among the alternative names */
const VERSION_TAG = 0xa0, EXTENSIONS_TAG = 0xa3, DNS_NAME = 0x82;
/** OID bytes: SHA-256 with RSA, the common name, the alternative name of a certificate */
const SHA256_RSA = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b], COMMON_NAME = [0x55, 0x04, 0x03], ALT_NAME = [0x55, 0x1d, 0x11];

/** One DER element. @param {number} tag @param {...(Buffer|number[])} parts @returns {Buffer} */
function tlv(tag, ...parts) {
  const body = Buffer.concat(parts.map((p) => Buffer.from(p)));
  const size = body.length < 128 ? [body.length] : [0x82, body.length >> 8, body.length & 255];
  return Buffer.concat([Buffer.from([tag, ...size]), body]);
}

/** A time as YYMMDDHHMMSSZ. @param {number} ms */
const time = (ms) => tlv(UTC_TIME, Buffer.from(`${new Date(ms).toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`));

/** The signed part of the certificate. @param {crypto.KeyObject} publicKey @param {{ fromDays: number, toDays: number, host: string }} o */
function body(publicKey, { fromDays, toDays, host }) {
  const algorithm = tlv(SEQUENCE, tlv(OID, SHA256_RSA), [0x05, 0x00]);
  const name = tlv(SEQUENCE, tlv(SET, tlv(SEQUENCE, tlv(OID, COMMON_NAME), tlv(UTF8, Buffer.from(host)))));
  const extensions = tlv(EXTENSIONS_TAG, tlv(SEQUENCE, tlv(SEQUENCE, tlv(OID, ALT_NAME), tlv(OCTETS, tlv(SEQUENCE, tlv(DNS_NAME, Buffer.from(host)))))));
  const validity = tlv(SEQUENCE, time(Date.now() + fromDays * DAY_MS), time(Date.now() + toDays * DAY_MS));
  return tlv(SEQUENCE, tlv(VERSION_TAG, tlv(INTEGER, [2])), tlv(INTEGER, [1, ...crypto.randomBytes(8)]), algorithm, name, validity, name,
    publicKey.export({ type: 'spki', format: 'der' }), extensions);
}

/**
 * A fresh pair of certificate and key as files.
 * @param {string} folder
 * @param {string} name file name without extension
 * @param {{ fromDays?: number, toDays?: number, host?: string }} [options]
 * @returns {{ cert: string, key: string }} paths
 */
export function makePair(folder, name, { fromDays = -1, toDays = 30, host = 'localhost' } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const signed = body(publicKey, { fromDays, toDays, host });
  const signature = crypto.sign('sha256', signed, privateKey);
  const cert = tlv(SEQUENCE, signed, tlv(SEQUENCE, tlv(OID, SHA256_RSA), [0x05, 0x00]), tlv(BIT_STRING, [0], signature));
  fs.mkdirSync(folder, { recursive: true });
  const files = { cert: path.join(folder, `${name}.pem`), key: path.join(folder, `${name}-key.pem`) };
  fs.writeFileSync(files.cert, new crypto.X509Certificate(cert).toString());
  fs.writeFileSync(files.key, privateKey.export({ type: 'pkcs8', format: 'pem' }));
  return files;
}
