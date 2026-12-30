// Checks the signature of the small text file that goes with a release (made by "ssh-keygen -Y sign", tools/release-sign.mjs).
// Windows does not always bring ssh-keygen, so the format (PROTOCOL.sshsig of OpenSSH) is read here: only Ed25519, only our namespace.
import crypto from 'node:crypto';

export const NAMESPACE = 'layerholm-release';
const MAGIC = Buffer.from('SSHSIG');
const KEY_TYPE = 'ssh-ed25519';
const KEY_BYTES = 32;
const SIGNATURE_BYTES = 64;
const LENGTH_BYTES = 4;
const HASHES = new Set(['sha256', 'sha512']);
/** Fixed start of an Ed25519 public key in DER form, the 32 key bytes follow */
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

/** Reads the length-prefixed fields of an SSH structure one after the other. */
class Fields {
  /** @param {Buffer} data */
  constructor(data) { this.data = data; this.at = 0; }

  /** The next bytes. @param {number} length @returns {Buffer} */
  take(length) {
    if (this.at + length > this.data.length) throw new Error('Structure too short');
    this.at += length;
    return this.data.subarray(this.at - length, this.at);
  }

  /** The next field with its length in front. @returns {Buffer} */
  field() { return this.take(this.take(LENGTH_BYTES).readUInt32BE(0)); }

  /** Nothing may follow. @returns {void} */
  end() { if (this.at !== this.data.length) throw new Error('Structure too long'); }
}

/** A field with its length in front. @param {Buffer|string} value @returns {Buffer} */
function packed(value) {
  const data = Buffer.from(value);
  const length = Buffer.alloc(LENGTH_BYTES);
  length.writeUInt32BE(data.length);
  return Buffer.concat([length, data]);
}

/** Two fields: type and content; the type must be Ed25519. @param {Buffer} blob @param {number} bytes @returns {Buffer} the content */
function ed25519Part(blob, bytes) {
  const fields = new Fields(blob);
  if (fields.field().toString('latin1') !== KEY_TYPE) throw new Error('Not Ed25519');
  const content = fields.field();
  fields.end();
  if (content.length !== bytes) throw new Error('Wrong length');
  return content;
}

/**
 * Public keys that may sign releases, from the signers file (format "allowed signers"). Lines that look different do not count.
 * @param {string} text
 * @returns {Buffer[]} 32 bytes each
 */
export function trustedKeys(text) {
  const line = new RegExp(`^${NAMESPACE} namespaces="${NAMESPACE}" ${KEY_TYPE} ([A-Za-z0-9+/=]+)(?:\\s.*)?$`);
  return text.split(/\r?\n/).flatMap((l) => {
    const found = line.exec(l);
    if (!found) return [];
    try { return [ed25519Part(Buffer.from(found[1], 'base64'), KEY_BYTES)]; } catch { return []; /* a damaged line trusts nobody */ }
  });
}

/** The fields of a signature file. @param {string} armored content of the .sig file */
function signatureRead(armored) {
  const found = /^-----BEGIN SSH SIGNATURE-----\r?\n([A-Za-z0-9+/=\r\n]+)-----END SSH SIGNATURE-----\s*$/.exec(armored);
  if (!found) throw new Error('No SSH signature');
  const fields = new Fields(Buffer.from(found[1].replace(/\s/g, ''), 'base64'));
  if (!fields.take(MAGIC.length).equals(MAGIC) || fields.take(LENGTH_BYTES).readUInt32BE(0) !== 1) throw new Error('Unknown version');
  const [key, namespace, reserved, hash, signature] = [fields.field(), fields.field(), fields.field(), fields.field(), fields.field()];
  fields.end();
  return { key: ed25519Part(key, KEY_BYTES), namespace: namespace.toString('latin1'), reserved, hash: hash.toString('latin1'),
    signature: ed25519Part(signature, SIGNATURE_BYTES) };
}

/**
 * Did one of the trusted keys sign exactly these bytes?
 * @param {Buffer} data the signed file
 * @param {string} armored content of the .sig file
 * @param {Buffer[]} keys from trustedKeys
 * @returns {boolean} false for everything that is damaged, foreign or signed for another purpose
 */
export function signatureFits(data, armored, keys) {
  try {
    const s = signatureRead(armored);
    if (s.namespace !== NAMESPACE || !HASHES.has(s.hash) || !keys.some((k) => k.equals(s.key))) return false;
    const digest = crypto.createHash(s.hash).update(data).digest();
    const signed = Buffer.concat([MAGIC, packed(s.namespace), packed(s.reserved), packed(s.hash), packed(digest)]);
    const key = crypto.createPublicKey({ key: Buffer.concat([SPKI_PREFIX, s.key]), format: 'der', type: 'spki' });
    return crypto.verify(null, signed, key, s.signature);
  } catch { return false; /* damaged signature */ }
}
