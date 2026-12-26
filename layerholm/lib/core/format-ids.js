// Fixed identifiers with which existing data is encrypted or from which identifiers were derived.
// Format identifier, never change, or existing data becomes unreadable: encrypted backups, move packages, the copy of the
// Home Assistant backup, the key in the settings and the HueForge identifiers of the filaments all depend on these bytes.
// They are stored as hex bytes, not as plain text (the name they once came from should appear nowhere in the source).
// tests/unit/format-ids.test.mjs pins the bytes and restores packages created with the earlier version.

/** Hex string to bytes. @param {string} hex @returns {Buffer} */
const outHex = (hex) => Buffer.from(hex, 'hex');

/** Magic bytes at the start of an encrypted backup file. Format identifier, never change, or existing data becomes unreadable */
export const FILE_MAGIC = outHex('4453545542452d454e43310a');
/** additional authenticated data (AAD) of the wrapped key. Format identifier, never change, or existing data becomes unreadable */
export const KEY_AAD = outHex('647275636b73747562652d7363686c75657373656c2d7631');
/** additional authenticated data (AAD) of every data block. Format identifier, never change, or existing data becomes unreadable */
export const BLOCK_AAD = outHex('647275636b73747562652d626c6f636b2d7631');
/** Context of the key derivation (HKDF info) for the file key. Format identifier, never change, or existing data becomes unreadable */
export const HKDF_INFO = outHex('647275636b73747562652d70616b65742d7631');
/** Prefix of the HueForge identifiers (SHA-1). Never change, or the same filaments get a new identifier */
export const HUEFORGE_PREFIX = outHex('647275636b73747562653a');
