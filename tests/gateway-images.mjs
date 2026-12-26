// Small test images for the gateway tests (PNG and JPEG, also with metadata and errors); shared by unit and process tests.
import zlib from 'node:zlib';

/** Chunk of a PNG with length and checksum. */
export function chunk(type, data) {
  const t = Buffer.from(type, 'latin1');
  const l = Buffer.alloc(4);
  l.writeUInt32BE(data.length);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(zlib.crc32(Buffer.concat([t, data])));
  return Buffer.concat([l, t, data, c]);
}
/** PNG (RGB, 8 bit) with desired dimensions; extra are chunks before IDAT, raw rows can be replaced. */
export function png(width = 4, height = 3, { extra = [], roh: raw = null, afterIend: toIend = Buffer.alloc(0) } = {}) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const lines = raw ?? Buffer.alloc(height * (1 + width * 3), 7);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const imageData = chunk('IDAT', zlib.deflateSync(lines));
  return Buffer.concat([signature, chunk('IHDR', head), ...extra, imageData, chunk('IEND', Buffer.alloc(0)), toIend]);
}
/** Segment of a JPEG with marker byte and data. */
export function segment(marker, data) {
  const l = Buffer.alloc(2);
  l.writeUInt16BE(data.length + 2);
  return Buffer.concat([Buffer.from([0xff, marker]), l, data]);
}
/** JPEG with metadata and a second image at the end; 'breite' and 'hoehe' are in the SOF0. */
export function jpeg({ width_px: width = 8, height_px: height = 6, withMetadata: metadata = true, marker = null } = {}) {
  const sof = Buffer.alloc(15);
  sof[0] = 8;
  sof.writeUInt16BE(height, 1);
  sof.writeUInt16BE(width, 3);
  sof[5] = 3;
  const parts = [Buffer.from([0xff, 0xd8])];
  if (metadata) {
    parts.push(segment(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')), segment(0xe1, Buffer.from('Exif\0\0GPS-Standort-geheim')));
    parts.push(segment(0xfe, Buffer.from('Kommentar geheim')), segment(0xed, Buffer.from('Photoshop 3.0 IPTC')));
  }
  parts.push(segment(0xdb, Buffer.alloc(65, 3)), segment(0xc0, sof), segment(0xc4, Buffer.alloc(20, 1)));
  if (marker) parts.push(segment(marker, Buffer.alloc(4, 9)));
  parts.push(segment(0xda, Buffer.from([3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0])), Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78]), Buffer.from([0xff, 0xd9]));
  if (metadata) parts.push(Buffer.from([0xff, 0xd8]), segment(0xe1, Buffer.from('Exif\0\0zweites Bild')), Buffer.from([0xff, 0xd9]));
  return Buffer.concat(parts);
}
