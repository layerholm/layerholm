// Strict reader for the small CBOR subset WebAuthn uses (RFC 8949): integers, byte and text strings, arrays, maps, false/true/null.
// Refused: indefinite lengths, tags, floats, 64-bit numbers, non-shortest lengths, duplicate map keys, deep nesting, large collections.
// The input comes from a browser and is not trusted. Entry point: cborRead.

const MAX_DEPTH = 4;
/** Head byte: the upper three bits are the major type, the lower five the argument (RFC 8949, 3). */
const INFO_BITS = 5, INFO_MASK = 31;
/** Arguments below this stand in the head byte; up to INFO_LAST they give the size of the number that follows (1, 2 or 4 bytes). */
const INFO_DIRECT = 24, INFO_LAST = 26;
const HALF_BITS = 4, MAJOR_TEXT = 3, MAJOR_ARRAY = 4, MAJOR_MAP = 5, MAJOR_SIMPLE = 7;
const SIMPLE_FALSE = 20, SIMPLE_TRUE = 21, SIMPLE_NULL = 22;
const MAX_ITEMS = 32;
const utf8 = new TextDecoder('utf-8', { fatal: true });

/** Error of the reader. @returns {never} */
function bad() { throw new Error('CBOR'); }

/** Cursor over a buffer. @typedef {{ buf: Buffer, at: number }} Cursor */

/** Next n bytes. @param {Cursor} c @param {number} n @returns {Buffer} */
function take(c, n) {
  if (n > c.buf.length - c.at) bad();
  c.at += n;
  return c.buf.subarray(c.at - n, c.at);
}

/** Argument of a head byte (length or number), shortest form only, at most 32 bit. @param {Cursor} c @param {number} info @returns {number} */
function argument(c, info) {
  if (info < INFO_DIRECT) return info;
  if (info > INFO_LAST) return bad();
  const size = 2 ** (info - INFO_DIRECT);
  const n = take(c, size).readUIntBE(0, size);
  if (n < (info === INFO_DIRECT ? INFO_DIRECT : 2 ** (size * HALF_BITS))) bad();
  return n;
}

/** Array of n items. @param {Cursor} c @param {number} n @param {number} depth @returns {unknown[]} */
function array(c, n, depth) {
  if (n > MAX_ITEMS) bad();
  return Array.from({ length: n }, () => item(c, depth + 1));
}

/** Map of n pairs with integer or text keys, none twice. @param {Cursor} c @param {number} n @param {number} depth @returns {Map<unknown, unknown>} */
function map(c, n, depth) {
  if (n > MAX_ITEMS) bad();
  const out = new Map();
  for (let i = 0; i < n; i++) {
    const key = item(c, depth + 1);
    if ((typeof key !== 'number' && typeof key !== 'string') || out.has(key)) bad();
    out.set(key, item(c, depth + 1));
  }
  return out;
}

/** Reader per major type (6 = tag stays missing: refused). @type {Record<number, (c: Cursor, n: number, depth: number) => unknown>} */
const MAJOR = {
  /** unsigned integer */
  0: (_c, n) => n,
  /** negative integer */
  1: (_c, n) => -1 - n,
  /** byte string */
  2: (c, n) => take(c, n),
  /** text string */
  [MAJOR_TEXT]: (c, n) => utf8.decode(take(c, n)),
  [MAJOR_ARRAY]: array,
  [MAJOR_MAP]: map,
};
const SIMPLE = new Map([[SIMPLE_FALSE, false], [SIMPLE_TRUE, true], [SIMPLE_NULL, null]]);

/** One data item. @param {Cursor} c @param {number} depth @returns {unknown} */
function item(c, depth) {
  if (depth > MAX_DEPTH) bad();
  const head = take(c, 1)[0], major = head >> INFO_BITS, info = head & INFO_MASK;
  if (major === MAJOR_SIMPLE) return SIMPLE.has(info) ? SIMPLE.get(info) : bad();
  return Object.hasOwn(MAJOR, major) ? MAJOR[major](c, argument(c, info), depth) : bad();
}

/**
 * Read one data item at the start of a buffer.
 * @param {Buffer} buf
 * @returns {{ value: unknown, length: number }} length = bytes used
 * @throws {Error} for anything outside the subset
 */
export function cborRead(buf) {
  const c = { buf, at: 0 };
  const value = item(c, 1);
  return { value, length: c.at };
}
