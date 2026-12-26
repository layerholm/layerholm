// Image dimensions (width × height) read from the header of an image file – without decoding the image. This lets text recognition reject images with huge
// dimensions before Tesseract (Leptonica) requests gigabytes of memory for them (audit run 10 pass 3, a3bd3-8).
// All numbers below are positions (byte offsets) in the file header according to the format specifications of PNG, JPEG, PNM, WebP and TIFF.

/** Text recognition does not accept more than 12 megapixels (a phone photo has 12 to 50, an A4 scan at 300 dpi a good 8) */
export const OCR_MAX_PIXEL = 12_000_000;
const PNG_ID = 0x89504e47, PNG_WIDTH = 16, PNG_HEIGHT = 20, PNG_MIN = 24;
const JPEG_START = 0xff, JPEG_IMAGE_START = 0xd8, JPEG_MIN = 10, JPEG_HEIGHT = 5, JPEG_WIDTH = 7;
const JPEG_WITHOUT_LENGTH_FROM = 0xd0, JPEG_WITHOUT_LENGTH_UNTIL = 0xd8;
const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
const PNM_HEAD_BYTES = 256;
const WEBP_HEAD = 16, WEBP_MIN = 30, WEBP_X_WIDTH = 24, WEBP_X_HEIGHT = 27, WEBP_L_BITS = 21, WEBP_L_MASK = 0x3fff, WEBP_L_OFFSET = 14;
const WEBP_LOSSY_WIDTH = 26, WEBP_LOSSY_HEIGHT = 28, WEBP_LOSSY_MASK = 0x3fff, THREE_BYTES = 3;
const TIF_MIN = 16, TIF_DIRECTORY = 4, TIF_ENTRY_BYTES = 12, TIF_VALUE = 8, TIF_TAG_WIDTH = 256, TIF_TAG_HEIGHT = 257, TIF_TYPE_SHORT = 3;

/**
 * PNG: width and height are in the first chunk (IHDR).
 * @param {Buffer} b
 * @returns {{ w: number, h: number }|null}
 */
function pngMass(b) {
  if (b.length < PNG_MIN || b.readUInt32BE(0) !== PNG_ID) return null;
  return { w: b.readUInt32BE(PNG_WIDTH), h: b.readUInt32BE(PNG_HEIGHT) };
}

/**
 * JPEG: skip blocks until a "Start of Frame" comes.
 * @param {Buffer} b
 * @returns {{ w: number, h: number }|null}
 */
function jpegMass(b) {
  if (b[0] !== JPEG_START || b[1] !== JPEG_IMAGE_START) return null;
  let i = 2;
  while (i + JPEG_MIN <= b.length && b[i] === JPEG_START) {
    const marker = b[i + 1];
    if (JPEG_SOF.has(marker)) return { h: b.readUInt16BE(i + JPEG_HEIGHT), w: b.readUInt16BE(i + JPEG_WIDTH) };
    const withoutLength = marker >= JPEG_WITHOUT_LENGTH_FROM && marker <= JPEG_WITHOUT_LENGTH_UNTIL;
    const len = withoutLength ? 0 : b.readUInt16BE(i + 2);
    if (!withoutLength && len < 2) return null; // broken block: never stay in place
    i += 2 + len;
  }
  return null;
}

/**
 * PNM (PBM, PGM, PPM as text or binary): header line "P6 <width> <height>", skip comments starting with #.
 * @param {Buffer} b
 * @returns {{ w: number, h: number }|null}
 */
function pnmMass(b) {
  const m = /^P[1-6]\s+(?:#[^\n]*\n\s*)*(\d+)\s+(?:#[^\n]*\n\s*)*(\d+)/.exec(b.subarray(0, PNM_HEAD_BYTES).toString('latin1'));
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
}

/**
 * WebP: depending on the kind (VP8X, VP8L, VP8) the dimensions are at a different place.
 * @param {Buffer} b
 * @returns {{ w: number, h: number }|null}
 */
function webpMass(b) {
  const kind = /^RIFF[\s\S]{4}WEBPVP8([ XL])/.exec(b.toString('latin1', 0, WEBP_HEAD));
  if (b.length < WEBP_MIN || !kind) return null;
  if (kind[1] === 'X') return { w: 1 + b.readUIntLE(WEBP_X_WIDTH, THREE_BYTES), h: 1 + b.readUIntLE(WEBP_X_HEIGHT, THREE_BYTES) };
  if (kind[1] === 'L') {
    const bits = b.readUInt32LE(WEBP_L_BITS);
    return { w: 1 + (bits & WEBP_L_MASK), h: 1 + ((bits >> WEBP_L_OFFSET) & WEBP_L_MASK) };
  }
  return { w: b.readUInt16LE(WEBP_LOSSY_WIDTH) & WEBP_LOSSY_MASK, h: b.readUInt16LE(WEBP_LOSSY_HEIGHT) & WEBP_LOSSY_MASK };
}

/**
 * Two- or four-byte integer from a TIFF header (depending on the byte order of the file).
 * @param {Buffer} b
 * @param {boolean} small true = least significant byte first ('II')
 * @param {number} o position
 * @param {boolean} long true = four bytes, otherwise two
 * @returns {number}
 */
function tifNumber(b, small, o, long) {
  if (long) return small ? b.readUInt32LE(o) : b.readUInt32BE(o);
  return small ? b.readUInt16LE(o) : b.readUInt16BE(o);
}

/**
 * TIFF: look for the width and height entries in the first directory.
 * @param {Buffer} b
 * @returns {{ w: number, h: number }|null}
 */
function tifMass(b) {
  const kind = b.toString('latin1', 0, 2);
  if (b.length < TIF_MIN || (kind !== 'II' && kind !== 'MM')) return null;
  const k = kind === 'II', start = tifNumber(b, k, TIF_DIRECTORY, true), mass = new Map([[TIF_TAG_WIDTH, 0], [TIF_TAG_HEIGHT, 0]]);
  for (let i = 0, o = start + 2; i < tifNumber(b, k, start, false) && o + TIF_ENTRY_BYTES <= b.length; i++, o += TIF_ENTRY_BYTES) {
    const tag = tifNumber(b, k, o, false);
    if (mass.has(tag)) mass.set(tag, tifNumber(b, k, o + TIF_VALUE, tifNumber(b, k, o + 2, false) !== TIF_TYPE_SHORT));
  }
  const w = mass.get(TIF_TAG_WIDTH) || 0, h = mass.get(TIF_TAG_HEIGHT) || 0;
  return w && h ? { w, h } : null;
}

/** @type {Record<string, (b: Buffer) => { w: number, h: number }|null>} */
const READER = { png: pngMass, jpg: jpegMass, pnm: pnmMass, webp: webpMass, tif: tifMass };

/**
 * Width and height of an image from its header.
 * @param {Buffer} image Dateiinhalt
 * @param {string} ext png | jpg | pnm | webp | tif
 * @returns {{ w: number, h: number }|null} null if the header is not readable
 */
export function imageSize(image, ext) {
  const reader = READER[ext];
  if (!reader) return null;
  try { return reader(image); } catch { return null; /* truncated header */ }
}
