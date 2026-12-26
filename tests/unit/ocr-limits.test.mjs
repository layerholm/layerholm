// Text recognition (a3bd3-8): read image dimensions from the header and reject images over 12 megapixels before Tesseract gets them;
// queue at most 5 jobs (running one included). Tesseract is a stub from a Node file.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { imageSize, OCR_MAX_PIXEL } from '../../layerholm/lib/billing/receipt-reader/image-size.js';
import { recognize, ocrStatus } from '../../layerholm/lib/billing/receipt-reader/ocr.js';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * PNG header with wanted dimensions (enough for measuring; the rest is filler).
 * @param {number} w
 * @param {number} h
 * @returns {Buffer}
 */
function png(w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const len = Buffer.alloc(4);
  len.writeUInt32BE(13);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), len, Buffer.from('IHDR'), ihdr, Buffer.alloc(4), zlib.deflateSync(Buffer.alloc(8))]);
}

test('Bildmaße: PNG, JPEG, PNM, WebP und TIFF', () => {
  assert.deepEqual(imageSize(png(3000, 4000), 'png'), { w: 3000, h: 4000 });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x0f, 0xa0, 0x0b, 0xb8, 3, 1, 0x22, 0]);
  assert.deepEqual(imageSize(jpg, 'jpg'), { w: 3000, h: 4000 });
  assert.deepEqual(imageSize(Buffer.from('P6\n# Kommentar\n640 480\n255\n'), 'pnm'), { w: 640, h: 480 });
  const tenThousand = Buffer.from([0x0f, 0x27, 0]); // 9999 + 1
  const vp8x = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8X'), Buffer.alloc(4), Buffer.alloc(4), tenThousand, tenThousand]);
  assert.deepEqual(imageSize(vp8x, 'webp'), { w: 10000, h: 10000 });
  const tif = Buffer.alloc(40);
  tif.write('II');
  tif.writeUInt16LE(42, 2);
  tif.writeUInt32LE(8, 4);
  tif.writeUInt16LE(2, 8);
  tif.writeUInt16LE(256, 10); tif.writeUInt16LE(3, 12); tif.writeUInt32LE(1, 14); tif.writeUInt16LE(5000, 18);
  tif.writeUInt16LE(257, 22); tif.writeUInt16LE(4, 24); tif.writeUInt32LE(1, 26); tif.writeUInt32LE(7000, 30);
  assert.deepEqual(imageSize(tif, 'tif'), { w: 5000, h: 7000 });
});

test('JPEG mit Blöcken ohne Länge oder kaputter Länge hält nicht an (kein Endlosschleifen)', () => {
  const withoutLength = Buffer.from([0xff, 0xd8, 0xff, 0xd0, 0xff, 0xd1, 0xff, 0xd2, 0xff, 0xd3, 0xff, 0xd4, 0xff, 0xd9, 0, 0, 0, 0]);
  assert.equal(imageSize(withoutLength, 'jpg'), null);
  const broken = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(imageSize(broken, 'jpg'), null);
  assert.equal(imageSize(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 0, 0, 0, 0, 0, 0]), 'jpg'), null);
});

test('Gegenprobe: Unlesbares gibt null, kein Absturz', () => {
  for (const ext of ['png', 'jpg', 'pnm', 'webp', 'tif']) {
    assert.equal(imageSize(Buffer.from('kaputt'), ext), null, ext);
    assert.equal(imageSize(Buffer.alloc(0), ext), null, `${ext} leer`);
  }
});

const folder = tempDir('lh-ocr-test-');
const FAKE = path.join(folder, 'fake-tesseract.mjs');
fs.writeFileSync(FAKE, `const a = process.argv.slice(2);
if (a[0] === '--version') { console.log('tesseract 5.3.0'); process.exit(0); }
if (a[0] === '--list-langs') { console.log('List of available languages (2):'); console.log('deu'); console.log('eng'); process.exit(0); }
setTimeout(() => { process.stdout.write('Text'); }, 300); // a reader that takes its time, as the test needs it
`);
process.env.LAYERHOLM_TESSERACT = FAKE;

test('Bild über 12 Megapixel wird abgelehnt, genau 12 Megapixel geht', async () => {
  assert.ok((await ocrStatus(true)).available, 'Attrappe gefunden');
  assert.equal(OCR_MAX_PIXEL, 12_000_000);
  await assert.rejects(recognize(png(4000, 3001), 'png'), /Megapixel/);
  await assert.rejects(recognize(png(60000, 60000), 'png'), /Megapixel/);
  assert.equal(await recognize(png(4000, 3000), 'png'), 'Text');
});

test('Warteschlange: höchstens 5 Aufträge, die übrigen werden abgewiesen; danach geht es wieder', async () => {
  const run = await Promise.allSettled(Array.from({ length: 8 }, () => recognize(png(10, 10), 'png')));
  assert.equal(run.filter((r) => r.status === 'fulfilled').length, 5);
  const rejected = run.filter((r) => r.status === 'rejected');
  assert.equal(rejected.length, 3);
  assert.match(String(/** @type {PromiseRejectedResult} */ (rejected[0]).reason.message), /ausgelastet/);
  assert.equal(await recognize(png(10, 10), 'png'), 'Text', 'Gegenprobe: nach dem Abarbeiten wieder frei');
});

// a hook, not a test: a test would remove the fake program for every test that runs after it
test.after(() => {
  fs.rmSync(folder, { recursive: true, force: true });
});
