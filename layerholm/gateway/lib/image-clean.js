// Guest images (photos on a wish or a message): the gateway rewrites every image instead of passing it on.
// It builds on photo-check.js and adds WebP, the type check by content and the size limit.
// What stays: JPEG tables, frame header, scan data; PNG header, palette, transparency, data, gamma, sRGB; WebP header, alpha, bitstream.
// Unknown markers and chunks reject the image. What goes: EXIF, GPS, XMP, IPTC, ICC profiles, comments, texts, thumbnails, second images and everything after the end of the image.
// Orientation: a phone JPEG is upright only by the EXIF tag; it is read first and written back as a tiny EXIF block with nothing else. PNG and WebP orientation tags are dropped.
// No decoder: the gateway checks structure, pixel sizes and (PNG) the length after unpacking, it does not decode the picture.
// Entry: cleanImage(bytes, { maxBytes }) → { type, bytes, width, height, sha256 }. Throws ImageError with a sentence for the guest and a short code.
import crypto from 'node:crypto';
import { PhotoError, checkMass, rewriteJpeg, parse, rewritePng } from './photo-check.js';

/** Types the gateway accepts (nothing else: no SVG, GIF, HEIC). */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MB = 1048576;
const MIN_BYTES = 12;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const EXIF_HEAD = Buffer.from('Exif\0\0', 'latin1');
const HEIF_BRAND = /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1|avif|avis)$/;
const ORIENTATION_TAG = 0x112;
const TIFF_TYPE_SHORT = 3;
const ORIENTATION_MAX = 8;
const IFD_ENTRIES_MAX = 64;
const IFD_ENTRY_BYTES = 12;
const TIFF_MAGIC = 42;
const TIFF_BYTES = 26;
const WEBP_DROP_FLAGS = 0x20 | 0x08 | 0x04 | 0x02;
const WEBP_ANIMATION_FLAG = 0x02;
const VP8_START_CODE = [0x9d, 0x01, 0x2a];
const VP8L_SIGNATURE = 0x2f;
const WEBP_EDGE_MASK = 0x3fff;
const WEBP_EDGE_SHIFT = 14;
const RIFF_HEAD = 12;
const CHUNK_HEAD = 8;
const SEGMENT_LENGTH_AT = 2;
const SEGMENT_HEAD = 4;
const SOI_BYTES = 2;
const SOS = 0xda;
const EOI = 0xd9;
const APP1 = 0xe1;
const RIFF_MIN_BYTES = 20;
const MARKER = 0xff;
const SOI_CODE = 0xd8;
const FOURCC = 4;
const FORMAT_AT = 8;
const TIFF_IFD_POINTER_AT = 4;
const ENTRY_VALUE_AT = 8;
const ORIENTATION_VALUE_AT = 18;
const ORIENTATION_TIFF = '4d4d002a00000008' + '0001' + '0112' + '0003' + '00000001' + '00000000' + '00000000';
const VP8_HEAD_BYTES = 10;
const VP8_CODE_AT = 3;
const VP8_WIDTH_AT = 6;
const VP8_HEIGHT_AT = 8;
const VP8L_HEAD_BYTES = 5;
const VP8X_BYTES = 10;
const VP8X_WIDTH_AT = 4;
const VP8X_HEIGHT_AT = 7;
const VP8X_EDGE_BYTES = 3;

/** An image the gateway does not take; the message is for the guest, the code for the tests and the log. */
export class ImageError extends Error {
  /**
   * Error with a sentence for the guest and a short code.
   * @param {string} message sentence for the guest
   * @param {string} code short code: empty, too_big, type, heif, broken, dimensions, animated
   */
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/**
 * Type of an image by its first bytes (never by the name or the type the browser claims).
 * @param {Buffer} b
 * @returns {'image/jpeg'|'image/png'|'image/webp'|null}
 */
export function detectType(b) {
  if (b[0] === MARKER && b[1] === SOI_CODE && b[2] === MARKER) return 'image/jpeg';
  if (b.length >= PNG_SIGNATURE.length && b.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return 'image/png';
  if (b.length >= RIFF_HEAD && b.toString('latin1', 0, FOURCC) === 'RIFF' && b.toString('latin1', FORMAT_AT, RIFF_HEAD) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * Error for a file that is none of the three types: HEIC and AVIF get their own sentence (phones save them by default).
 * @param {Buffer} b
 * @returns {ImageError}
 */
function unsupported(b) {
  const heif = b.length >= RIFF_HEAD && b.toString('latin1', FOURCC, FORMAT_AT) === 'ftyp' && HEIF_BRAND.test(b.toString('latin1', FORMAT_AT, RIFF_HEAD));
  if (heif) {
    return new ImageError('HEIC-Fotos nimmt die Pforte nicht an. Speichere das Foto als JPEG (iPhone: Einstellungen, Kamera, Formate, „Maximale Kompatibilität“) '
      + 'oder wähle ein anderes.', 'heif');
  }
  return new ImageError('Erlaubt sind nur Fotos als JPEG, PNG oder WebP.', 'type');
}

/**
 * Orientation (1 to 8) from the TIFF part of an EXIF block; 1 (upright) when it is missing or the block does not parse.
 * @param {Buffer} t TIFF header and directories
 * @returns {number}
 */
function tiffOrientation(t) {
  const order = t.toString('latin1', 0, 2);
  if ((order !== 'II' && order !== 'MM') || t.length < SEGMENT_HEAD * 2) return 1;
  const little = order === 'II';
  /** 16-bit number at position o. @param {number} o @returns {number} */
  const u16 = (o) => (little ? t.readUInt16LE(o) : t.readUInt16BE(o));
  /** 32-bit number at position o. @param {number} o @returns {number} */
  const u32 = (o) => (little ? t.readUInt32LE(o) : t.readUInt32BE(o));
  if (u16(2) !== TIFF_MAGIC) return 1;
  const ifd = u32(TIFF_IFD_POINTER_AT);
  const count = Math.min(u16(ifd), IFD_ENTRIES_MAX);
  for (let k = 0; k < count; k++) {
    const o = ifd + 2 + IFD_ENTRY_BYTES * k;
    if (u16(o) !== ORIENTATION_TAG || u16(o + 2) !== TIFF_TYPE_SHORT) continue;
    const v = u16(o + ENTRY_VALUE_AT);
    return v >= 1 && v <= ORIENTATION_MAX ? v : 1;
  }
  return 1;
}

/**
 * Orientation of a JPEG from its first EXIF block; 1 when there is none or anything is odd (a broken block never rejects the image, only the tag is lost).
 * @param {Buffer} b
 * @returns {number}
 */
export function jpegOrientation(b) {
  try {
    const seg = firstExif(b);
    return seg ? tiffOrientation(seg) : 1;
  } catch { return 1; } // a broken EXIF block: upright
}

/**
 * TIFF part of the first EXIF block (APP1) of a JPEG, before the picture data starts.
 * @param {Buffer} b
 * @returns {Buffer|null}
 */
function firstExif(b) {
  let i = SOI_BYTES;
  while (i + SEGMENT_HEAD <= b.length && b[i] === MARKER && b[i + 1] !== SOS && b[i + 1] !== EOI) {
    const end = i + SEGMENT_LENGTH_AT + b.readUInt16BE(i + SEGMENT_LENGTH_AT);
    if (b[i + 1] === APP1 && b.subarray(i + SEGMENT_HEAD, i + SEGMENT_HEAD + EXIF_HEAD.length).equals(EXIF_HEAD)) return b.subarray(i + SEGMENT_HEAD + EXIF_HEAD.length, end);
    i = end;
  }
  return null;
}

/**
 * EXIF block that holds only the orientation (marker, length, "Exif", one directory entry).
 * @param {number} value 2 to 8
 * @returns {Buffer}
 */
function orientationSegment(value) {
  const tiff = Buffer.from(ORIENTATION_TIFF, 'hex');
  tiff.writeUInt16BE(value, ORIENTATION_VALUE_AT);
  const body = Buffer.concat([EXIF_HEAD, tiff]);
  const head = Buffer.from([MARKER, APP1, 0, 0]);
  head.writeUInt16BE(body.length + SEGMENT_LENGTH_AT, SEGMENT_LENGTH_AT);
  return Buffer.concat([head, body]);
}

/**
 * Rewrite a JPEG and, when the camera turned the picture by a tag, keep that tag as the only metadata.
 * @param {Buffer} b
 * @returns {{ bytes: Buffer, width: number, height: number }}
 */
function jpegImage(b) {
  const fresh = parse(rewriteJpeg, b);
  const turn = jpegOrientation(b);
  const bytes = turn > 1 ? Buffer.concat([fresh.bytes.subarray(0, SOI_BYTES), orientationSegment(turn), fresh.bytes.subarray(SOI_BYTES)]) : fresh.bytes;
  return { bytes, width: fresh.width, height: fresh.height };
}

/**
 * Chunks of a WebP file (RIFF container). A size that leaves the file is an error; bytes after the RIFF end are ignored (and dropped by the rewrite).
 * @param {Buffer} b
 * @returns {Array<{ id: string, data: Buffer }>}
 * @throws {PhotoError}
 */
function riffChunks(b) {
  const end = b.readUInt32LE(FOURCC) + CHUNK_HEAD;
  if (end > b.length || end < RIFF_MIN_BYTES) throw new PhotoError('WebP beschädigt');
  /** @type {Array<{ id: string, data: Buffer }>} */
  const list = [];
  let i = RIFF_HEAD;
  while (i + CHUNK_HEAD <= end) {
    const size = b.readUInt32LE(i + FOURCC);
    const dataEnd = i + CHUNK_HEAD + size;
    if (dataEnd > end) throw new PhotoError('WebP beschädigt');
    list.push({ id: b.toString('latin1', i, i + FOURCC), data: b.subarray(i + CHUNK_HEAD, dataEnd) });
    i = dataEnd + (size & 1);
  }
  return list;
}

/**
 * Size in pixels from the bitstream chunk (lossy VP8 or lossless VP8L).
 * @param {{ id: string, data: Buffer }} c
 * @returns {{ width: number, height: number }}
 * @throws {PhotoError}
 */
function webpBitstreamSize(c) {
  const d = c.data;
  if (c.id === 'VP8 ' && d.length >= VP8_HEAD_BYTES && VP8_START_CODE.every((v, k) => d[VP8_CODE_AT + k] === v)) {
    return { width: d.readUInt16LE(VP8_WIDTH_AT) & WEBP_EDGE_MASK, height: d.readUInt16LE(VP8_HEIGHT_AT) & WEBP_EDGE_MASK };
  }
  if (c.id === 'VP8L' && d.length >= VP8L_HEAD_BYTES && d[0] === VP8L_SIGNATURE) {
    const bits = d.readUInt32LE(1);
    return { width: (bits & WEBP_EDGE_MASK) + 1, height: ((bits >>> WEBP_EDGE_SHIFT) & WEBP_EDGE_MASK) + 1 };
  }
  throw new PhotoError('WebP beschädigt');
}

/**
 * Chunks written as a RIFF file (sizes recomputed, odd chunks padded).
 * @param {Array<{ id: string, data: Buffer }>} chunks
 * @returns {Buffer}
 */
function riffWrite(chunks) {
  const parts = chunks.flatMap((c) => {
    const head = Buffer.alloc(CHUNK_HEAD);
    head.write(c.id, 0, 'latin1');
    head.writeUInt32LE(c.data.length, FOURCC);
    return [head, c.data, ...(c.data.length & 1 ? [Buffer.alloc(1)] : [])];
  });
  const size = Buffer.alloc(FOURCC);
  size.writeUInt32LE(FOURCC + parts.reduce((n, p) => n + p.length, 0));
  return Buffer.concat([Buffer.from('RIFF', 'latin1'), size, Buffer.from('WEBP', 'latin1'), ...parts]);
}

/**
 * Rewrite a WebP: header (without the flags for profile, EXIF, XMP and animation), alpha and the bitstream stay, everything else goes.
 * @param {Buffer} b
 * @returns {{ bytes: Buffer, width: number, height: number }}
 * @throws {PhotoError}
 */
function webpNew(b) {
  const list = riffChunks(b);
  if (list.some((c) => c.id === 'ANIM' || c.id === 'ANMF')) throw new PhotoError('Animiert');
  const images = list.filter((c) => c.id === 'VP8 ' || c.id === 'VP8L');
  if (images.length !== 1) throw new PhotoError('WebP beschädigt');
  const size = webpBitstreamSize(images[0]);
  const x = list.find((c) => c.id === 'VP8X');
  if (x && (x.data.length !== VP8X_BYTES || (x.data[0] & WEBP_ANIMATION_FLAG)
    || 1 + x.data.readUIntLE(VP8X_WIDTH_AT, VP8X_EDGE_BYTES) !== size.width
    || 1 + x.data.readUIntLE(VP8X_HEIGHT_AT, VP8X_EDGE_BYTES) !== size.height)) throw new PhotoError('WebP beschädigt');
  checkMass(size.width, size.height);
  const alpha = x ? list.filter((c) => c.id === 'ALPH').slice(0, 1) : [];
  const head = x ? [{ id: 'VP8X', data: Buffer.concat([Buffer.from([x.data[0] & ~WEBP_DROP_FLAGS]), x.data.subarray(1)]) }] : [];
  return { bytes: riffWrite([...head, ...alpha, images[0]]), width: size.width, height: size.height };
}

/**
 * Parser error as an error for the guest.
 * @param {PhotoError} e
 * @returns {ImageError}
 */
function guestError(e) {
  if (/Bildmaße/.test(e.message)) {
    return Object.assign(new ImageError('Das Foto hat zu viele Pixel (höchstens 6000 Pixel Kantenlänge und 24 Megapixel). Verkleinere es oder wähle eine kleinere Auflösung.',
      'dimensions'), { detail: e.message });
  }
  if (/Animiert/.test(e.message)) return new ImageError('Animierte Bilder nimmt die Pforte nicht an.', 'animated');
  return Object.assign(new ImageError('Das Foto ist beschädigt oder keine gültige Bilddatei.', 'broken'), { detail: e.message });
}

/**
 * Check an image and rewrite it without metadata.
 * @param {Buffer} bytes raw upload
 * @param {{ maxBytes: number }} limits
 * @returns {{ type: 'image/jpeg'|'image/png'|'image/webp', bytes: Buffer, width: number, height: number, sha256: string }}
 * @throws {ImageError}
 */
export function cleanImage(bytes, { maxBytes }) {
  if (!Buffer.isBuffer(bytes) || bytes.length < MIN_BYTES) throw new ImageError('Das Foto ist leer.', 'empty');
  if (bytes.length > maxBytes) throw new ImageError(`Das Foto ist zu groß (höchstens ${Math.max(1, Math.floor(maxBytes / MB))} MB).`, 'too_big');
  const type = detectType(bytes);
  if (!type) throw unsupported(bytes);
  try {
    const f = type === 'image/jpeg' ? jpegImage(bytes) : type === 'image/png' ? pngImage(bytes) : webpImage(bytes);
    return { type, ...f, sha256: crypto.createHash('sha256').update(f.bytes).digest('hex') };
  } catch (e) {
    throw e instanceof PhotoError ? guestError(e) : e;
  }
}

/**
 * Rewrite a WebP.
 * @param {Buffer} b
 * @returns {{ bytes: Buffer, width: number, height: number }}
 */
function webpImage(b) {
  const f = parse(webpNew, b);
  return { bytes: f.bytes, width: f.width, height: f.height };
}

/**
 * Rewrite a PNG.
 * @param {Buffer} b
 * @returns {{ bytes: Buffer, width: number, height: number }}
 */
function pngImage(b) {
  const f = parse(rewritePng, b);
  return { bytes: f.bytes, width: f.width, height: f.height };
}
