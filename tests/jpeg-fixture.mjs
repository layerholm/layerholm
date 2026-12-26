// Structurally valid JPEG files for the photo tests (spool photo, product photos in the quote). The server only parses the structure,
// so no real picture data is needed. The file carries secrets in EXIF, comment, profile segment and after the end marker.

/** Big-endian 16-bit number. @param {number} n @returns {Buffer} */
function u16(n) {
  return Buffer.from([n >> 8, n & 0xff]);
}

/** One JPEG segment. @param {number} marker @param {Buffer|string} body @returns {Buffer} */
function seg(marker, body) {
  const b = Buffer.from(body);
  return Buffer.concat([Buffer.from([0xff, marker]), u16(b.length + 2), b]);
}

/** Secrets that must not survive the cleaning. */
export const JPEG_SECRETS = ['Exif', 'GPS', 'Canon', 'comment-secret', 'ICC_PROFILE', 'TRAILING-SECRET'];
/** Picture bytes of the fixture (with a stuffed 0xFF00 and a restart marker): they must stay unchanged. */
export const JPEG_SCAN_DATA = Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]);

/**
 * A structurally valid JPEG with secrets in EXIF, comment, profile segment and trailing bytes.
 * @param {{ w?: number, h?: number, pad?: number }} [o] size and extra picture bytes
 * @returns {Buffer}
 */
export function jpeg({ w = 100, h = 80, pad = 0 } = {}) {
  const sof = seg(0xc0, Buffer.concat([Buffer.from([8]), u16(h), u16(w), Buffer.from([1, 1, 0x11, 0])]));
  const scan = Buffer.concat([seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), JPEG_SCAN_DATA, Buffer.alloc(pad, 0x11)]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, 'JFIF\0\x01\x01'), seg(0xe1, 'Exif\0\0GPS 52.5200N 13.4050E Canon EOS'), seg(0xe2, 'ICC_PROFILE'),
    seg(0xfe, 'comment-secret'), seg(0xdb, Buffer.alloc(65, 3)), sof, seg(0xc4, Buffer.alloc(20, 1)), scan, Buffer.from([0xff, 0xd9]), Buffer.from('TRAILING-SECRET')]);
}

/**
 * Data URL as the browser sends it.
 * @param {Buffer} data
 * @param {string} [type] media type
 * @returns {string}
 */
export function dataUrl(data, type = 'image/jpeg') {
  return `data:${type};base64,${data.toString('base64')}`;
}
