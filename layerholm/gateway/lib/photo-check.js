// Photo of the finished print (M8): the gateway rewrites every image instead of taking it over. Of a JPEG only tables, image header and image data remain
// (SOI, DQT, SOF0–2, DHT, DRI, SOS with scan, EOI), of a PNG only IHDR, PLTE, tRNS, IDAT, IEND plus gAMA and sRGB. Everything else (EXIF, GPS, thumbnails,
// comments, texts, ICC profiles, appended second images) is dropped; unknown markers, wrong checksums, wrong sizes and too large images are rejected by the gateway.
// A PNG is additionally checked for its length after unpacking (limited, no decompression bomb). No image is decoded.
// Entry point: cleanPhoto(bytes) → { type, bytes, width, height, sha256 }. Throws PhotoError with a sentence for the app's log.
import crypto from 'node:crypto';
import zlib from 'node:zlib';

/** The largest file the app may send (the app limits to 1.5 MB). */
export const PHOTO_MAX_BYTES = 1572864;
/** Edge length and area in pixels, above that the gateway rejects (protection against huge images in the guest's browser). */
const EDGE_MAX = 6000;
const SURFACE_MAX = 24000000;
/** The most bytes a PNG may have unpacked (the service has 256 MB of memory; unpacked and copied it is held twice). */
const UNPACKED_MAX = 64 * 1024 * 1024;
/** Smallest length of a SOF segment (length field, precision, height, width) and smallest PNG file (signature and IHDR block). */
const SOF_MIN_LENGTH = 7;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'gAMA', 'sRGB']);
const PNG_CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const PNG_DEPTHS = [1, 2, 4, 8, 16];
const PNG_HEAD_LENGTH = 13;
const BITS_PER_BYTE = 8;
const JPEG_KEEP = new Set([0xc0, 0xc1, 0xc2, 0xc4, 0xdb, 0xdd]);
const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2]);
const SOS = 0xda;
const EOI = 0xd9;
const SOI = 0xd8;
const RST_FROM = 0xd0;
const RST_UNTIL = 0xd7;
const FILL = 0xff;
/** Position in the JPEG segment (after FF and marker: length; in SOF height and width) and smallest segment size */
const SEG_HEAD = 4, SOF_HEIGHT = 5, SOF_WIDTH = 7;
/** Position in the PNG block (length, kind, data, checksum) and in the IHDR header (height, depth, color type, compression, filter, interlace) */
const PNG_KIND = 4, PNG_DATA = 8, PNG_RAND = 12, IHDR_HEIGHT = 4, IHDR_DEPTH = 8, IHDR_COLOR = 9, IHDR_REST = 10, MIN_BYTES = 12;
const HEX = 16;
const COM = 0xfe, APP_FROM = 0xe0, APP_UNTIL = 0xef;
/** Comment or application data (APP0 to APP15: JFIF, EXIF, XMP, ICC …) @param {number} m @returns {boolean} */
const jpegMetadata = (m) => m === COM || (m >= APP_FROM && m <= APP_UNTIL);

/** The image is unusable or too large; the sentence goes into the app's log, not to the guest. */
export class PhotoError extends Error {}

/**
 * Check the size.
 * @param {number} width
 * @param {number} height
 * @returns {void}
 * @throws {PhotoError}
 */
export function checkMass(width, height) {
  if (!width || !height || width > EDGE_MAX || height > EDGE_MAX || width * height > SURFACE_MAX) throw new PhotoError('Bildmaße ungültig oder zu groß');
}

/**
 * End of the image data of a scan: the next marker that is neither 0xFF00 nor a restart marker.
 * @param {Buffer} b
 * @param {number} from
 * @returns {number} Position of the next marker
 * @throws {PhotoError} if the file ends before
 */
function scanEnd(b, from) {
  for (let i = from; i + 1 < b.length; i++) {
    const m = b[i + 1];
    if (b[i] === FILL && m !== 0 && m !== FILL && !(m >= RST_FROM && m <= RST_UNTIL)) return i;
  }
  throw new PhotoError('JPEG ohne Ende');
}

/**
 * Read a segment from "i": marker, end and (for SOF) the dimensions.
 * @param {Buffer} b
 * @param {number} i
 * @returns {{ marker: number, end: number }}
 * @throws {PhotoError}
 */
function jpegSegment(b, i) {
  if (b[i] !== FILL || i + SEG_HEAD > b.length) throw new PhotoError('JPEG beschädigt');
  const marker = b[i + 1];
  const len = b.readUInt16BE(i + 2);
  const end = i + 2 + len;
  if (len < 2 || end > b.length || (JPEG_SOF.has(marker) && len < SOF_MIN_LENGTH)) throw new PhotoError('JPEG beschädigt');
  return { marker, end };
}

/**
 * Rewrite the JPEG (see the head of the file).
 * @param {Buffer} b
 * @returns {{ bytes: Buffer, width: number, height: number }}
 * @throws {PhotoError}
 */
export function rewriteJpeg(b) {
  /** @type {Buffer[]} */
  const parts = [Buffer.from([FILL, SOI])];
  let i = 2;
  let mass = null;
  while (i + 2 <= b.length) {
    if (b[i + 1] === EOI && b[i] === FILL) break;
    const { marker, end } = jpegSegment(b, i);
    const on = marker === SOS ? scanEnd(b, end) : end;
    if (JPEG_SOF.has(marker)) mass = { width: b.readUInt16BE(i + SOF_WIDTH), height: b.readUInt16BE(i + SOF_HEIGHT) };
    if (JPEG_KEEP.has(marker) || marker === SOS) parts.push(b.subarray(i, on));
    else if (!jpegMetadata(marker)) throw new PhotoError(`JPEG: Marker ${marker.toString(HEX)} nicht erlaubt`);
    if (marker === SOS && !mass) throw new PhotoError('JPEG ohne Kopf');
    i = on;
  }
  if (!mass || i + 2 > b.length) throw new PhotoError('JPEG ohne Bilddaten');
  checkMass(mass.width, mass.height);
  parts.push(Buffer.from([FILL, EOI]));
  return { bytes: Buffer.concat(parts), ...mass };
}

/**
 * Checksum of a PNG block (kind and data).
 * @param {Buffer} b
 * @param {number} i Start of the block (length field)
 * @param {number} end End of the block including the checksum
 * @returns {boolean}
 */
function pngChecksumMatches(b, i, end) {
  return zlib.crc32(b.subarray(i + PNG_KIND, end - PNG_KIND)) === b.readUInt32BE(end - PNG_KIND);
}

/**
 * Check the header block of a PNG.
 * @param {Buffer} b
 * @param {number} i Start of the first block
 * @returns {{ width: number, height: number, rowBytes: number }} rowBytes: bytes per image row (without filter byte)
 * @throws {PhotoError}
 */
function pngHead(b, i) {
  const head = i + PNG_DATA;
  if (b.readUInt32BE(i) !== PNG_HEAD_LENGTH || b.toString('latin1', i + PNG_KIND, i + PNG_DATA) !== 'IHDR') throw new PhotoError('PNG ohne Kopf');
  const width = b.readUInt32BE(head);
  const height = b.readUInt32BE(head + IHDR_HEIGHT);
  const depth = b[head + IHDR_DEPTH];
  const channels = /** @type {Record<number, number>} */ (PNG_CHANNELS)[b[head + IHDR_COLOR]];
  const rest = b.subarray(head + IHDR_REST, head + PNG_HEAD_LENGTH);
  if (!channels || !PNG_DEPTHS.includes(depth) || rest.some((v) => v !== 0)) throw new PhotoError('PNG-Art nicht erlaubt');
  checkMass(width, height);
  return { width, height, rowBytes: Math.ceil((width * channels * depth) / BITS_PER_BYTE) };
}

/**
 * Unpack the image data of the PNG and check the length (at most the expected length, no bomb).
 * @param {Buffer[]} idat
 * @param {number} expected
 * @returns {void}
 * @throws {PhotoError}
 */
function pngDataCheck(idat, expected) {
  let raw;
  try { raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: expected + 1 }); } catch { throw new PhotoError('PNG-Bilddaten ungültig'); }
  if (raw.length !== expected) throw new PhotoError('PNG-Bilddaten haben die falsche Länge');
}

/**
 * Rewrite the PNG (see the head of the file).
 * @param {Buffer} b
 * @returns {{ bytes: Buffer, width: number, height: number }}
 * @throws {PhotoError}
 */
export function rewritePng(b) {
  if (b.length < PNG_SIGNATURE.length + PNG_RAND + PNG_HEAD_LENGTH) throw new PhotoError('PNG ohne Kopf');
  const m = pngHead(b, PNG_SIGNATURE.length);
  if (m.height * (m.rowBytes + 1) > UNPACKED_MAX) throw new PhotoError('PNG entpackt zu groß');
  /** @type {Buffer[]} */
  const parts = [PNG_SIGNATURE];
  const idat = [];
  let i = PNG_SIGNATURE.length;
  let done = false;
  while (!done && i + PNG_RAND <= b.length) {
    const kind = b.toString('latin1', i + PNG_KIND, i + PNG_DATA);
    const end = i + PNG_RAND + b.readUInt32BE(i);
    if (end > b.length || !pngChecksumMatches(b, i, end)) throw new PhotoError('PNG beschädigt');
    if (PNG_KEEP.has(kind)) parts.push(b.subarray(i, end));
    if (kind === 'IDAT') idat.push(b.subarray(i + PNG_DATA, end - PNG_KIND));
    done = kind === 'IEND';
    i = end;
  }
  if (!done || !idat.length) throw new PhotoError('PNG unvollständig');
  pngDataCheck(idat, m.height * (m.rowBytes + 1));
  return { bytes: Buffer.concat(parts), width: m.width, height: m.height };
}

/**
 * Run the parser; every error while reading (also an access outside the file) is a PhotoError.
 * @param {(b: Buffer) => { bytes: Buffer, width: number, height: number }} f
 * @param {Buffer} b
 * @returns {{ bytes: Buffer, width: number, height: number }}
 * @throws {PhotoError}
 */
export function parse(f, b) {
  try { return f(b); } catch (e) {
    if (e instanceof PhotoError) throw e;
    throw new PhotoError('Bild beschädigt');
  }
}

/**
 * Check and rewrite the photo.
 * @param {Buffer} bytes Raw data (JPEG or PNG, type by the first bytes)
 * @returns {{ mime_type: 'image/jpeg'|'image/png', bytes: Buffer, width: number, height: number, sha256: string }}
 * @throws {PhotoError}
 */
export function cleanPhoto(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < MIN_BYTES || bytes.length > PHOTO_MAX_BYTES) throw new PhotoError('Foto leer oder zu groß');
  const jpeg = bytes[0] === FILL && bytes[1] === SOI && bytes[2] === FILL;
  if (!jpeg && !bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) throw new PhotoError('Foto nur als JPEG oder PNG');
  const fresh = parse(jpeg ? rewriteJpeg : rewritePng, bytes);
  return { mime_type: jpeg ? 'image/jpeg' : 'image/png', ...fresh, sha256: crypto.createHash('sha256').update(fresh.bytes).digest('hex') };
}
