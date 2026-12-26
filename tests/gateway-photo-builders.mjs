// Test photos for the guest-photo tests: a JPEG with EXIF (orientation and GPS), XMP, IPTC, ICC and comment, a WebP with EXIF/XMP/ICC chunks, a PNG with text and EXIF chunks.
// Everything is built here from bytes, nothing comes from the net. The secret strings are what the tests search for in the output.
import { chunk, jpeg, png, segment } from './gateway-images.mjs';

export const SECRET = {
  gps: 'GPS-LAT-52.5200N-LON-13.4050E', make: 'SecretCamera-X1', xmp: 'xmp-geo-lat-52.52', iptc: 'IPTC-Name-Anna', icc: 'ICC-Profil-Anna',
  comment: 'Kommentar-geheim',
};

/**
 * EXIF block (APP1) in big-endian TIFF form with the orientation, a make string and a GPS string.
 * @param {number} orientation 1 to 8
 * @returns {Buffer}
 */
export function exifBlock(orientation = 1) {
  const text = Buffer.from(`${SECRET.make}\0${SECRET.gps}\0`);
  const ifd = Buffer.alloc(2 + 12 * 2 + 4);
  ifd.writeUInt16BE(2, 0);
  ifd.writeUInt16BE(0x112, 2); ifd.writeUInt16BE(3, 4); ifd.writeUInt32BE(1, 6); ifd.writeUInt16BE(orientation, 10);
  ifd.writeUInt16BE(0x010f, 14); ifd.writeUInt16BE(2, 16); ifd.writeUInt32BE(text.length, 18); ifd.writeUInt32BE(8 + ifd.length, 22);
  const tiff = Buffer.concat([Buffer.from('MM\0*'), Buffer.from([0, 0, 0, 8]), ifd, text]);
  return segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), tiff]));
}

/**
 * JPEG as a phone makes it: JFIF, EXIF with GPS, XMP, ICC, IPTC, comment, then the picture.
 * @param {{ orientation?: number, width?: number, height?: number }} [o]
 * @returns {Buffer}
 */
export function phoneJpeg({ orientation = 1, width = 8, height = 6 } = {}) {
  const bare = jpeg({ width_px: width, height_px: height, withMetadata: false });
  const meta = [exifBlock(orientation), segment(0xe1, Buffer.from(`http://ns.adobe.com/xap/1.0/\0${SECRET.xmp}`)), segment(0xe2, Buffer.from(`ICC_PROFILE\0${SECRET.icc}`)),
    segment(0xed, Buffer.from(`Photoshop 3.0\0${SECRET.iptc}`)), segment(0xfe, Buffer.from(SECRET.comment))];
  return Buffer.concat([bare.subarray(0, 2), ...meta, bare.subarray(2)]);
}

/** RIFF container from chunks. @param {Array<[string, Buffer]>} chunks @returns {Buffer} */
function riff(chunks) {
  const parts = chunks.flatMap(([id, data]) => {
    const head = Buffer.alloc(8);
    head.write(id, 0, 'latin1');
    head.writeUInt32LE(data.length, 4);
    return [head, data, ...(data.length & 1 ? [Buffer.alloc(1)] : [])];
  });
  const size = Buffer.alloc(4);
  size.writeUInt32LE(4 + parts.reduce((n, p) => n + p.length, 0));
  return Buffer.concat([Buffer.from('RIFF'), size, Buffer.from('WEBP'), ...parts]);
}

/**
 * Lossy WebP (VP8 header only, enough for the structure check) with EXIF, XMP and ICC chunks.
 * @param {{ width?: number, height?: number, meta?: boolean, animated?: boolean }} [o]
 * @returns {Buffer}
 */
export function webp({ width = 16, height = 12, meta = true, animated = false } = {}) {
  const vp8 = Buffer.alloc(20, 5);
  vp8.set([0x9d, 0x01, 0x2a], 3);
  vp8.writeUInt16LE(width, 6);
  vp8.writeUInt16LE(height, 8);
  const flags = (meta ? 0x20 | 0x08 | 0x04 : 0) | (animated ? 0x02 : 0);
  const x = Buffer.alloc(10);
  x[0] = flags;
  x.writeUIntLE(width - 1, 4, 3);
  x.writeUIntLE(height - 1, 7, 3);
  const list = [['VP8X', x]];
  if (meta) list.push(['ICCP', Buffer.from(SECRET.icc)]);
  if (animated) list.push(['ANIM', Buffer.alloc(6)]);
  list.push(['VP8 ', vp8]);
  if (meta) list.push(['EXIF', Buffer.from(`Exif\0\0${SECRET.gps}`)], ['XMP ', Buffer.from(SECRET.xmp)]);
  return riff(list);
}

/** PNG with text, EXIF and time chunks before the data. @returns {Buffer} */
export function metaPng() {
  return png(4, 3, { extra: [chunk('tEXt', Buffer.from(`Comment\0${SECRET.comment}`)), chunk('eXIf', Buffer.from(`MM\0*${SECRET.gps}`)), chunk('tIME', Buffer.alloc(7))] });
}
