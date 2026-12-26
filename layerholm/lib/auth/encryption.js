// Encryption of the backup packages (item M). Only node:crypto, no third-party code.
//
// Why not "a password for every package"? The nightly backup runs without the owner. Hence a hybrid:
//  - Switching on creates a key pair (X25519). The private part is wrapped with a key derived from the password
//    (scrypt) and AES-256-GCM. Only the public key and the wrapped private key are stored;
//    the password itself is never stored.
//  - Every package gets its own key (ECDH with the public key, HKDF). The content is split into blocks of
//    1 MiB, each block AES-256-GCM; block number and "last block" are part of the nonce, so a truncated or reordered package
//    is detected. The wrapped private key sits in the package head: file + password are enough, even on a new machine.
// File layout: magic bytes (lib/core/format-ids.js) | length of the head (4 bytes) | head (JSON) | blocks: length (4) | ciphertext | tag (16).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Transform } from 'node:stream';
import { FILE_MAGIC, KEY_AAD, BLOCK_AAD, HKDF_INFO } from '../core/format-ids.js';

/** magic bytes at the start of the file */
export const MAGIC = FILE_MAGIC;
/** plaintext per block */
const BLOCK = 1024 * 1024;
const TAG = 16, LEN = 4, HEAD_MAX = 16 * 1024;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
/** scrypt needs about 128 bytes · N · r of memory; half of maxmem is allowed, the rest stays for the surrounding work */
const SCRYPT_BLOCK_BYTES = 128, SCRYPT_STORAGE_ALLOWED = SCRYPT.maxmem / 2;
/** shortest allowed password */
export const PASSWORD_MIN = 10;
const PASSWORD_MAX = 256, KEY_BYTES = 32, COUNTER_BYTES = 8;
/** allowed limits of the scrypt values in a file head (protects against forged head data that would bring the machine down) */
const KDF_LIMIT = { nMin: 1024, nMax: 2 ** 20, rMax: 16, pMax: 4 };
/** recovery code: 26 characters from 32 symbols = 130 bits, without easily confused characters (I, O, 0, 1), in groups of four */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', CODE_CHARS = 26, CODE_GROUP = /.{1,4}/g;
const MB_BYTES = 12, SALT_BYTES = 32, KID_BYTES = 6, IV_BYTES = 12;

/** Error with code: password_needed, password_wrong, damaged, not_package */
export class EncryptionError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) { super(message); this.code = code; }
}
export const MESSAGE_PASSWORD_NEEDED = 'Dieses Paket ist verschlüsselt. Ohne das Passwort der Sicherung (oder den Wiederherstellungscode) '
  + 'lässt es sich nicht öffnen. Gib eins von beiden ein.';
export const MESSAGE_PASSWORD_WRONG = 'Das Passwort (oder der Code) passt nicht zu diesem Paket.';
export const MESSAGE_CODE_WRONG = 'Der Wiederherstellungscode passt nicht.';
export const MESSAGE_NO_CODE = 'Für diese Sicherung gibt es keinen Wiederherstellungscode.';
export const MESSAGE_DAMAGED = 'Das verschlüsselte Paket ist beschädigt oder unvollständig (Prüfsumme stimmt nicht).';

/** @typedef {{ kdf: string, N: number, r: number, p: number, salt: string, iv: string, tag: string, ct: string }} Sealed */
/** @typedef {{ kid: string, pub: string, wrapped: Sealed, wrappedCode?: Sealed }} KeyMaterial stored in the settings;
 *  wrappedCode = the same private key, wrapped with the recovery code */

/**
 * Key derived from the password.
 * @param {string} password
 * @param {Buffer} salt
 * @param {{ N: number, r: number, p: number }} p
 * @returns {Promise<Buffer>}
 */
const scryptAsync = (password, salt, p) => new Promise((resolve, reject) => {
  crypto.scrypt(password.normalize('NFKC'), salt, KEY_BYTES, { N: p.N, r: p.r, p: p.p, maxmem: SCRYPT.maxmem }, (e, k) => (e ? reject(e) : resolve(k)));
});

/**
 * Wrap the private key with the password.
 * @param {Buffer} privateKeyBytes PKCS8
 * @param {string} password
 * @returns {Promise<Sealed>}
 */
async function pack(privateKeyBytes, password) {
  const salt = crypto.randomBytes(SALT_BYTES), iv = crypto.randomBytes(IV_BYTES);
  const key = await scryptAsync(password, salt, SCRYPT);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(KEY_AAD);
  const ct = Buffer.concat([c.update(privateKeyBytes), c.final()]);
/** Base64-Text. @param {Buffer} x @returns {string} */
  const b64 = (/** @type {Buffer} */ x) => x.toString('base64');
  return { kdf: 'scrypt', N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, salt: b64(salt), iv: b64(iv), tag: b64(c.getAuthTag()), ct: b64(ct) };
}

/**
 * Unwrap the private key.
 * @param {Sealed} w
 * @param {string} password
 * @returns {Promise<Buffer>} PKCS8
 * @throws {EncryptionError} password_wrong
 */
async function unpack(w, password) {
  const limitsOk = w && w.N >= KDF_LIMIT.nMin && w.N <= KDF_LIMIT.nMax && w.r >= 1 && w.r <= KDF_LIMIT.rMax && w.p >= 1 && w.p <= KDF_LIMIT.pMax
    // the memory (128·N·r) must fit within the scrypt limit, otherwise Node throws a raw RangeError instead of "damaged" (f2d2-6)
    && SCRYPT_BLOCK_BYTES * w.N * w.r <= SCRYPT_STORAGE_ALLOWED;
  if (!w || w.kdf !== 'scrypt' || !limitsOk) throw new EncryptionError('damaged', MESSAGE_DAMAGED);
  /** @type {Buffer} */ let key;
  try { key = await scryptAsync(password, Buffer.from(w.salt, 'base64'), w); } catch { throw new EncryptionError('damaged', MESSAGE_DAMAGED); }
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(w.iv, 'base64')); d.setAAD(KEY_AAD); d.setAuthTag(Buffer.from(w.tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(w.ct, 'base64')), d.final()]);
  } catch { throw new EncryptionError('password_wrong', MESSAGE_PASSWORD_WRONG); }
}

/**
 * Check the password length.
 * @param {unknown} password
 * @returns {string|null} error text or null
 */
export function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN) return `Das Passwort braucht mindestens ${PASSWORD_MIN} Zeichen.`;
  if (password.length > PASSWORD_MAX) return `Das Passwort ist zu lang (höchstens ${PASSWORD_MAX} Zeichen).`;
  return null;
}

/**
 * New recovery code (to print out): 130 random bits in groups of four, never stored.
 * @returns {string} for example ABCD-EFGH-…
 */
export function codeCreate() {
  let text = '';
  for (let i = 0; i < CODE_CHARS; i++) text += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return /** @type {RegExpMatchArray} */ (text.match(CODE_GROUP)).join('-');
}
/**
 * Normalize a code input (upper case, without dashes and spaces).
 * @param {unknown} text
 * @returns {string}
 */
export const codeNormalize = (text) => String(text ?? '').toUpperCase().replace(/[\s-]/g, '');
/**
 * Does the input look like a recovery code (length and characters)?
 * @param {unknown} text
 * @returns {boolean}
 */
export function isCode(text) {
  const n = codeNormalize(text);
  return n.length === CODE_CHARS && [...n].every((c) => CODE_ALPHABET.includes(c));
}

/**
 * New key pair, private part wrapped with the password (and, if given, with the code).
 * @param {string} password
 * @param {string} [code] recovery code from codeCreate()
 * @returns {Promise<KeyMaterial>}
 */
export async function keyCreate(password, code) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  const priv = privateKey.export({ type: 'pkcs8', format: 'der' });
  return {
    kid: crypto.randomBytes(KID_BYTES).toString('hex'),
    pub: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    wrapped: await pack(priv, password),
    ...(code ? { wrappedCode: await pack(priv, codeNormalize(code)) } : {}),
  };
}
/** Only "wrong password" yields null (then the password method applies), every other error is rethrown. @param {unknown} e @returns {null} */
function onlyWrong(e) {
  if (e instanceof EncryptionError && e.code === 'password_wrong') return null;
  throw e;
}
/**
 * Open the private key with the password or the recovery code. Anything that looks like a code is checked only against the code wrapping,
 * everything else against the password wrapping (no second scrypt run for every wrong password).
 * @param {{ wrapped: Sealed, wrappedCode?: Sealed }} v key from the settings or the head of a package
 * @param {string} secret password or code
 * @returns {Promise<Buffer>} PKCS8
 * @throws {EncryptionError} password_wrong
 */
async function unlockKey(v, secret) {
  if (v.wrappedCode && isCode(secret)) {
    const priv = await unpack(v.wrappedCode, codeNormalize(secret)).catch(onlyWrong);
    if (priv) return priv;
  }
  return unpack(v.wrapped, secret);
}

/**
 * Does the password (or the recovery code) fit this key? (throws password_wrong)
 * @param {KeyMaterial} s
 * @param {string} password
 * @returns {Promise<void>}
 */
export async function passwordCheck(s, password) { await unlockKey(s, password); }

/**
 * New password for the same key. Packages already written carry the old head - they need the old password.
 * @param {KeyMaterial} s
 * @param {string} old
 * @param {string} fresh
 * @returns {Promise<KeyMaterial>}
 */
export async function passwordChange(s, old, fresh) {
  return { ...s, wrapped: await pack(await unlockKey(s, old), fresh) };
}
/**
 * Set a new password with the recovery code (password forgotten). A new code applies afterwards, the old one is invalid for new packages;
 * packages already written carry the old head and still open with the old password or the old code.
 * @param {KeyMaterial} s
 * @param {string} code previous code
 * @param {string} newPassword
 * @returns {Promise<{ keyRecord: KeyMaterial, code: string }>} new key state and new code (show once)
 * @throws {EncryptionError} password_wrong (code does not match), no_code
 */
export async function passwordWithCodeSet(s, code, newPassword) {
  if (!s.wrappedCode) throw new EncryptionError('no_code', MESSAGE_NO_CODE);
  if (!isCode(code)) throw new EncryptionError('password_wrong', MESSAGE_CODE_WRONG);
  let priv;
  try { priv = await unpack(s.wrappedCode, codeNormalize(code)); } catch { throw new EncryptionError('password_wrong', MESSAGE_CODE_WRONG); }
  const fresh = codeCreate();
  return { keyRecord: { ...s, wrapped: await pack(priv, newPassword), wrappedCode: await pack(priv, codeNormalize(fresh)) }, code: fresh };
}
/**
 * Create a new recovery code (the old one is invalid for new packages). Needs the password.
 * @param {KeyMaterial} s
 * @param {string} password
 * @returns {Promise<{ keyRecord: KeyMaterial, code: string }>}
 */
export async function codeRenew(s, password) {
  const priv = await unlockKey(s, password), fresh = codeCreate();
  return { keyRecord: { ...s, wrappedCode: await pack(priv, codeNormalize(fresh)) }, code: fresh };
}

/** Does the public key have the form of an X25519 key (SPKI, 44 bytes)? @param {unknown} pub Base64 text @returns {boolean} */
function publicKeyUsable(pub) {
  if (typeof pub !== 'string') return false;
  try {
    return crypto.createPublicKey({ key: Buffer.from(pub, 'base64'), type: 'spki', format: 'der' }).asymmetricKeyType === 'x25519';
  } catch { return false; /* not a key */ }
}
/** Does a wrapped key have all fields as text? @param {any} w @returns {boolean} */
const wrappedUsable = (w) => !!w && typeof w === 'object' && ['kdf', 'salt', 'iv', 'tag', 'ct'].every((name) => typeof w[name] === 'string' && w[name] !== '');

/**
 * Check the setting for usability: id, public key (X25519, full length) and wrapped key must be present and readable.
 * A key that fails here is useless for encryption (the backup then aborts, see KeyUnusableError).
 * @param {any} v
 * @returns {KeyMaterial|null}
 */
export function keyOut(v) {
  if (!v || typeof v !== 'object' || typeof v.kid !== 'string' || !v.kid || !publicKeyUsable(v.pub) || !wrappedUsable(v.wrapped)) return null;
  return v.wrappedCode === undefined || wrappedUsable(v.wrappedCode) ? v : null;
}
/**
 * The full text about the unusable key. It appears in one place only, in the package-encryption section of the backup page
 * (K1c, owner 16.12.). All other places (message of the write paths, the status page, warning list) use MESSAGE_KEY_UNUSABLE_SHORT.
 */
export const MESSAGE_KEY_UNUSABLE = 'Die Verschlüsselung der Sicherungen ist eingeschaltet, aber der Schlüssel dafür fehlt oder ist beschädigt. '
  + 'Deshalb schreibt Layerholm keine Sicherung, damit nie eine unverschlüsselte entsteht. Du hast zwei Wege: Richte die Verschlüsselung mit einem '
  + 'neuen Passwort neu ein, oder schalte sie bewusst aus (neue Sicherungen liegen dann im Klartext). Ältere verschlüsselte Sicherungen öffnest du '
  + 'weiter mit ihrem Passwort.';
/** Short version for messages, status and toast: names both ways out and the place, but not the explanation. */
export const MESSAGE_KEY_UNUSABLE_SHORT = 'Es wurde nichts gesichert: Der Schlüssel der eingeschalteten Verschlüsselung ist unbrauchbar. '
  + 'Richte ihn neu ein oder schalte die Verschlüsselung bewusst aus (Einstellungen › Datensicherung & Export).';
/** Encryption is on but the key is unusable: every write path aborts instead of writing plaintext. */
export class KeyUnusableError extends EncryptionError {
  /** Error with the fixed text for the owner. */
  constructor() { super('key_unusable', MESSAGE_KEY_UNUSABLE_SHORT); }
}

/** @param {number} counter @param {boolean} last @returns {Buffer} */
function nonce(counter, last) {
  const n = Buffer.alloc(MB_BYTES);
  n.writeBigUInt64BE(BigInt(counter), 0); n[COUNTER_BYTES] = last ? 1 : 0;
  return n;
}
/** @param {Buffer} shared @param {Buffer} salt @returns {Buffer} */
const fileKeyOut = (shared, salt) => Buffer.from(crypto.hkdfSync('sha256', shared, salt, HKDF_INFO, KEY_BYTES));

/**
 * File head for a new package: key of this file (from a fresh exchange key) and the first bytes of the file.
 * @param {KeyMaterial} s key from the settings
 * @returns {{ key: Buffer, preamble: Buffer }}
 */
function fileHead(s) {
  const eph = crypto.generateKeyPairSync('x25519');
  const shared = crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: crypto.createPublicKey({ key: Buffer.from(s.pub, 'base64'), type: 'spki', format: 'der' }) });
  const salt = crypto.randomBytes(SALT_BYTES), key = fileKeyOut(shared, salt);
  const head = Buffer.from(JSON.stringify({ v: 1, kid: s.kid, epk: eph.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    salt: salt.toString('base64'), block: BLOCK, wrapped: s.wrapped, ...(s.wrappedCode ? { wrappedCode: s.wrappedCode } : {}) }));
  const len = Buffer.alloc(LEN); len.writeUInt32BE(head.length);
  return { key, preamble: Buffer.concat([MAGIC, len, head]) };
}
/**
 * Encrypt one block: length, ciphertext, check value.
 * @param {Buffer} key key of the file
 * @param {number} counter number of the block
 * @param {Buffer} clear plaintext of the block
 * @param {boolean} last is the last block (protects against truncated files)
 * @returns {Buffer}
 */
function blockEncrypt(key, counter, clear, last) {
  const c = crypto.createCipheriv('aes-256-gcm', key, nonce(counter, last)); c.setAAD(BLOCK_AAD);
  const ct = Buffer.concat([c.update(clear), c.final()]), l = Buffer.alloc(LEN); l.writeUInt32BE(ct.length);
  return Buffer.concat([l, ct, c.getAuthTag()]);
}
/**
 * Stream that encrypts (plaintext in, finished file out).
 * @param {KeyMaterial} s key from the settings
 * @returns {Transform & { fileKey: Buffer, headLength: number }}
 */
export function encryptPower(s) {
  const { key, preamble } = fileHead(s);
  let rest = /** @type {Buffer} */ (Buffer.alloc(0)), counter = 0;
  /** @param {Buffer} clear @param {boolean} last @returns {Buffer} */
  const block = (clear, last) => blockEncrypt(key, counter++, clear, last);
  let first = true;
  const power = /** @type {Transform & { fileKey: Buffer, headLength: number }} */ (new Transform({
    /** Encrypt block by block. @param {Buffer} chunk @param {string} _enc @param {(e?: Error) => void} done @returns {void} */
    transform(chunk, _enc, done) {
      try {
        if (first) { this.push(preamble); first = false; }
        rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
        // more than one block available → emit the first block; at least a remainder stays for the last block
        while (rest.length > BLOCK) { this.push(block(rest.subarray(0, BLOCK), false)); rest = rest.subarray(BLOCK); }
        done();
      } catch (e) { done(/** @type {Error} */ (e)); }
    },
    /** Write the last block. @param {(e?: Error) => void} done @returns {void} */
    flush(done) {
      try { if (first) this.push(preamble); this.push(block(rest, true)); done(); } catch (e) { done(/** @type {Error} */ (e)); }
    },
  }));
  power.fileKey = key; power.headLength = preamble.length;
  return power;
}

/**
 * Does the file start with the marker of an encrypted package?
 * @param {string} file
 * @returns {boolean}
 */
export function isEncrypted(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(MAGIC.length);
    return fs.readSync(fd, b, 0, b.length, 0) === b.length && b.equals(MAGIC);
  } catch { return false; /* not readable = not an encrypted package */ } finally { if (fd !== undefined) fs.closeSync(fd); }
}

/**
 * Read the head of an encrypted package.
 * @param {fs.promises.FileHandle} fh
 * @returns {Promise<{ head: any, start: number }>}
 */
async function headRead(fh) {
  const b = Buffer.alloc(MAGIC.length + LEN);
  const { bytesRead } = await fh.read(b, 0, b.length, 0);
  if (bytesRead < b.length || !b.subarray(0, MAGIC.length).equals(MAGIC)) throw new EncryptionError('not_package', 'Kein verschlüsseltes Paket');
  const n = b.readUInt32BE(MAGIC.length);
  if (!n || n > HEAD_MAX) throw new EncryptionError('damaged', MESSAGE_DAMAGED);
  const k = Buffer.alloc(n);
  if ((await fh.read(k, 0, n, b.length)).bytesRead < n) throw new EncryptionError('damaged', MESSAGE_DAMAGED);
  try { return { head: JSON.parse(k.toString('utf8')), start: b.length + n }; } catch { throw new EncryptionError('damaged', MESSAGE_DAMAGED); }
}

/**
 * Verify and decrypt all blocks.
 * @param {fs.promises.FileHandle} fh
 * @param {number} start first block
 * @param {Buffer} key key of this file
 * @param {fs.promises.FileHandle|null} target plaintext goes here (null = verify only)
 * @returns {Promise<number>} bytes of plaintext
 */
async function blocksRead(fh, start, key, target) {
  const size = (await fh.stat()).size;
  let pos = start, counter = 0, total = 0;
  if (pos >= size) throw new EncryptionError('damaged', MESSAGE_DAMAGED);
  while (pos < size) {
    const l = Buffer.alloc(LEN);
    if ((await fh.read(l, 0, LEN, pos)).bytesRead < LEN) throw new EncryptionError('damaged', MESSAGE_DAMAGED);
    const n = l.readUInt32BE(0), end = pos + LEN + n + TAG;
    if (n > BLOCK || end > size) throw new EncryptionError('damaged', MESSAGE_DAMAGED);
    const ct = Buffer.alloc(n + TAG);
    if ((await fh.read(ct, 0, ct.length, pos + LEN)).bytesRead < ct.length) throw new EncryptionError('damaged', MESSAGE_DAMAGED);
    let clear;
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, nonce(counter++, end === size)); d.setAAD(BLOCK_AAD); d.setAuthTag(ct.subarray(n));
      clear = Buffer.concat([d.update(ct.subarray(0, n)), d.final()]);
    } catch { throw new EncryptionError('damaged', MESSAGE_DAMAGED); }
    if (target && clear.length) await target.write(clear, 0, clear.length);
    total += clear.length; pos = end;
  }
  return total;
}

/**
 * Decrypt an encrypted file.
 * @param {string} source
 * @param {string} targetFile plaintext (deleted on errors)
 * @param {string|undefined|null} password
 * @returns {Promise<void>}
 * @throws {EncryptionError} password_needed, password_wrong, damaged
 */
export async function decrypt(source, targetFile, password) {
  if (!password) throw new EncryptionError('password_needed', MESSAGE_PASSWORD_NEEDED);
  const fh = await fs.promises.open(source, 'r');
  let target = null;
  try {
    const { head, start } = await headRead(fh);
    const priv = crypto.createPrivateKey({ key: await unlockKey(head, password), type: 'pkcs8', format: 'der' });
    const shared = crypto.diffieHellman({ privateKey: priv, publicKey: crypto.createPublicKey({ key: Buffer.from(String(head.epk), 'base64'), type: 'spki', format: 'der' }) });
    const key = fileKeyOut(shared, Buffer.from(String(head.salt), 'base64'));
    target = await fs.promises.open(targetFile, 'w');
    await blocksRead(fh, start, key, target);
  } catch (e) {
    if (target) {
      await target.close().catch(() => {}); // clean-up after the actual error: that one counts, not the close
      target = null; fs.rmSync(targetFile, { force: true });
    }
    throw e instanceof EncryptionError ? e : new EncryptionError('damaged', MESSAGE_DAMAGED);
  } finally { await fh.close(); if (target) await target.close(); }
}

/**
 * Checks whether the file is complete and unchanged - without a password, using the key the writer still has
 * (right after writing).
 * @param {string} file
 * @param {Buffer} key key of this file (encryptPower().fileKey)
 * @param {number} start length of the preamble (encryptPower().headLength)
 * @returns {Promise<number>} bytes of plaintext
 */
export async function checkWithKey(file, key, start) {
  const fh = await fs.promises.open(file, 'r');
  try { return await blocksRead(fh, start, key, null); } finally { await fh.close(); }
}

const CUT_OFF = 'Paket ist abgeschnitten (unvollständig)';
/**
 * Check block lengths against the file size.
 * @param {import('node:fs').promises.FileHandle} fh
 * @param {number} start start of the blocks
 * @param {number} size file size
 * @returns {Promise<string>} problem; empty = structure fine
 */
async function layoutProblem(fh, start, size) {
  let pos = start;
  if (pos >= size) return CUT_OFF;
  while (pos < size) {
    const l = Buffer.alloc(LEN);
    if ((await fh.read(l, 0, LEN, pos)).bytesRead < LEN) return CUT_OFF;
    const n = l.readUInt32BE(0);
    if (n > BLOCK) return MESSAGE_DAMAGED;
    pos += LEN + n + TAG;
  }
  return pos === size ? '' : CUT_OFF;
}
/**
 * Check the structure only (without a password): head readable, block lengths match the file size exactly. The checksums cannot be verified without a password.
 * @param {string} file
 * @returns {Promise<{ ok: boolean, problem?: string }>}
 */
export async function layoutCheck(file) {
  const fh = await fs.promises.open(file, 'r');
  try {
    const { start } = await headRead(fh);
    const problem = await layoutProblem(fh, start, (await fh.stat()).size);
    return problem ? { ok: false, problem } : { ok: true };
  } catch (e) { return { ok: false, problem: /** @type {Error} */ (e).message }; } finally { await fh.close(); }
}
