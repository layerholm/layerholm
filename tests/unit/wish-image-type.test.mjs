// Photos of guests come from outside: the app takes only JPEG, PNG and WebP, recognised by the first bytes.
// Usage: node --test tests/unit/wish-image-type.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { imageCheck } from '../../layerholm/lib/guests/wish-images.js';

const PNG = [137, 80, 78, 71, 13, 10, 26, 10];
const TAIL = Array(16).fill(0);
/** @param {...(string|number[])} parts @returns {Buffer} */
const bytes = (...parts) => Buffer.concat(parts.map((p) => Buffer.from(p)));

const GOOD = [['image/jpeg', bytes([0xff, 0xd8, 0xff, 0xe0], TAIL)], ['image/png', bytes(PNG, TAIL)], ['image/webp', bytes('RIFF', [1, 2, 3, 4], 'WEBP', TAIL)]];

const BAD = {
  empty: bytes([]), gif89: bytes('GIF89a', TAIL), gif87: bytes('GIF87a', TAIL), bmp: bytes('BM', TAIL), svg: bytes('<svg xmlns="x"/>      '),
  html: bytes('<!doctype html><p>x'), pdf: bytes('%PDF-1.7', TAIL), heic: bytes([0, 0, 0, 24], 'ftypheic', TAIL), avi: bytes('RIFF', [1, 2, 3, 4], 'AVI ', TAIL),
  webpNoRiff: bytes('XXXX', [1, 2, 3, 4], 'WEBP', TAIL), riffCut: bytes('RIFF', [1, 2, 3, 4], 'WEB'), pngCut: bytes(PNG.slice(0, 7), TAIL),
  pngWrongByte: bytes(PNG.slice(0, 7), [11], TAIL), jpegCut: bytes([0xff, 0xd8]), jpegWrongThird: bytes([0xff, 0xd8, 0x00], TAIL),
  shifted: bytes([0], [0xff, 0xd8, 0xff], TAIL),
  // a head without content: too short to be an image
  jpegHeadOnly: bytes([0xff, 0xd8, 0xff]), pngHeadOnly: bytes(PNG),
};

/**
 * Check the bytes as if the gateway had announced them correctly with this type.
 * @param {Buffer} buf
 * @param {string} type announced type
 * @returns {string|null}
 */
function check(buf, type) {
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return imageCheck(buf, { type, size: buf.length, sha256 }, sha256);
}

const ALL_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'text/html', 'toString', ''];

test('the three allowed formats pass, each only under its own type', () => {
  for (const [kind, buf] of GOOD) for (const type of ALL_TYPES) assert.equal(check(buf, type) === null, type === kind, `${kind} announced as "${type}"`);
});

test('other formats and broken files are refused, whatever type is announced', () => {
  for (const [name, buf] of Object.entries(BAD)) for (const type of ALL_TYPES) assert.notEqual(check(buf, type), null, `${name} announced as "${type}"`);
});
