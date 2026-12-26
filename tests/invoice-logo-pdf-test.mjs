// Invoice PDF with a logo: PNGs of every supported colour type go in through the settings, the picture in the downloaded PDF has exactly
// their pixels and, where there is transparency, their mask. Pixel values are chosen and filtered by hand.
import zlib from 'node:zlib';
import { startServer, client, ok, invoiceSetup, fontsMissing, pdfBody } from './helpers.mjs';
import { predict } from './unit/png-predict.mjs';
import { openPdf, getObject, streamData } from '../layerholm/lib/billing/receipt-reader/pdf-file.js';

/** PNG chunk; the reader of the app does not check the CRC. @param {string} type @param {Buffer} data @returns {Buffer} */
function chunk(type, data) {
  const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'latin1');
  return Buffer.concat([head, data, Buffer.alloc(4)]);
}
/** PNG of 3 x 5 pixels, one row per filter type (none, left, up, average, Paeth). @param {number} ctype @param {number} channels @param {Buffer} px */
function png(ctype, channels, px, extra = []) {
  const w = 3, h = 5;
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = ctype;
  const file = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), ...extra, chunk('IDAT', zlib.deflateSync(predict(px, w * channels, channels))),
    chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${file.toString('base64')}`;
}
/** n bytes with jumps up and down, so that every filter has work. @param {number} n @returns {Buffer} */
const bytes = (n) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 97 + (i % 4) * 53 + 11) % 256));

/** The pictures of a PDF: { data, mask }. @param {Buffer} file */
function pictures(file) {
  const doc = openPdf(file), found = [], masks = new Set();
  for (const num of doc.index.keys()) {
    const obj = getObject(doc, num), dict = obj?.value;
    if (!(dict instanceof Map) || dict.get('Subtype') !== '/Image') continue;
    const ref = dict.get('SMask');
    if (ref) masks.add(ref.num);
    found.push({ num, w: dict.get('Width'), h: dict.get('Height'), data: streamData(doc, obj).data, mask: ref ? streamData(doc, getObject(doc, ref.num)).data : null });
  }
  return found.filter((p) => !masks.has(p.num));
}

const s = await startServer();
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'invoice-logo-password' });
  await invoiceSetup(async (m, p, b) => (await call(m, p, b)).body);
  const customer = (await call('POST', 'customers', { name: 'Kunde', street: 'Weg 2', zip: '54321', city: 'Ort' })).body;
  /** Invoice PDF made with this logo. @param {string} logo @returns {Promise<Buffer|null>} */
  const invoicePdf = async (logo) => {
    const saved = await call('PUT', 'settings', { biz_logo: logo });
    if (saved.status !== 200) throw new Error(`logo refused: ${saved.text}`);
    const p = (await call('POST', 'projects', { name: 'Haken' })).body;
    await call('PUT', `projects/${p.id}`, { name: 'Haken', customer_id: customer.id, price_agreed: 10 });
    const inv = (await call('POST', `invoices/project/${p.id}`, {})).body;
    const got = await call('GET', `invoices/${inv.id}/pdf`);
    pdfBody(got);
    return got.buf;
  };
  if (!(await fontsMissing('invoice PDF with logo'))) {
    const grey = bytes(15), rgb = bytes(45), greyA = bytes(30), rgba = bytes(60), palette = bytes(9);
    const index = Buffer.from([0, 1, 2, 2, 1, 0, 1, 1, 2, 0, 2, 1, 2, 0, 0]);
    /** Every second byte or every fourth. @type {(px: Buffer, ch: number) => Buffer[]} */
    const split = (px, ch) => [Buffer.from([...px].filter((_, i) => i % ch !== ch - 1)), Buffer.from([...px].filter((_, i) => i % ch === ch - 1))];
    const keyed = Buffer.from(Array.from({ length: 15 }, (_, i) => (grey[i] === grey[4] ? 0 : 255)));
    const cases = [
      ['grey', png(0, 1, grey), grey, null],
      ['grey with one transparent value', png(0, 1, grey, [chunk('tRNS', Buffer.from([0, grey[4]]))]), grey, keyed],
      ['colour', png(2, 3, rgb), rgb, null],
      ['grey with alpha', png(4, 2, greyA), ...split(greyA, 2)],
      ['colour with alpha', png(6, 4, rgba), ...split(rgba, 4)],
      ['palette with transparency', png(3, 1, index, [chunk('PLTE', palette), chunk('tRNS', Buffer.from([0, 128]))]),
        Buffer.concat([...index].map((k) => palette.subarray(k * 3, k * 3 + 3))), Buffer.from([...index].map((k) => [0, 128, 255][k]))],
    ];
    for (const [name, logo, data, mask] of cases) {
      const file = await invoicePdf(logo);
      const [pic, ...more] = pictures(file);
      ok(pic && !more.length && pic.w === 3 && pic.h === 5 && pic.data.equals(data) && (mask ? pic.mask?.equals(mask) : pic.mask === null),
        `${name}: the picture in the PDF has the pixels of the logo${mask ? ' and the mask' : ''}`);
    }
    // JPEG is taken over byte for byte: start, one other segment, frame header 8 bit, 5 high, 3 wide, one component
    const jpeg = Buffer.from('ffd8ffe000044a46ffc0000b080005000301011100ffd9000000000000', 'hex');
    const [taken] = pictures(await invoicePdf(`data:image/jpeg;base64,${jpeg.toString('base64')}`));
    ok(taken && taken.w === 3 && taken.h === 5 && taken.data.equals(jpeg), 'JPEG: size read from the frame header, bytes unchanged');
    const broken = png(2, 3, rgb).replace(/.{40}$/, '');
    const file = await invoicePdf(broken);
    ok(file && file.toString('latin1', 0, 5) === '%PDF-' && !pictures(file).length, 'a damaged logo: the invoice is made without a picture');
  }
} finally {
  await s.stop();
}
