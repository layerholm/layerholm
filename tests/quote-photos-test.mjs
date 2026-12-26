// Product photos in the quote (feature quote_photos): metadata stripped, limits, rights, the quote lists the photos (print data and PDF),
// feature off, deleted with the project, travels with a backup, old database without the table.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { jpeg, dataUrl as url, JPEG_SECRETS } from './jpeg-fixture.mjs';
import { setupQuoteProject } from './quote-fixture.mjs';

const S = await startServer({ keepData: true });
const call = client(S.H);
/** Random password. @returns {string} */
function pw() {
  return crypto.randomBytes(9).toString('hex');
}
/** Number of JPEG images in a quote PDF. @param {number} pid @returns {Promise<number>} */
async function pdfImages(pid) {
  const r = await call.plain('POST', `invoices/quote/${pid}?pdf=1`, {}, undefined);
  if (r.status !== 200) throw new Error(`Angebot als PDF: ${r.status} ${r.text}`);
  return (r.buf.toString('latin1').match(/\/DCTDecode/g) || []).length;
}
try {
  const adminPw = pw(), viewPw = pw();
  await call('POST', 'auth/setup', { name: 'chef', password: adminPw });
  const pid = await setupQuoteProject(call);
  await call('POST', 'users', { name: 'viewer', password: viewPw, role: 'view' });
  await call('POST', 'auth/login', { name: 'viewer', password: viewPw }, 'v');

  ok((await pdfImages(pid)) === 0, 'without photos the quote PDF has no picture');
  const made = await call('POST', `quotephoto/save?project=${pid}`, { image: url(jpeg()), caption: 'Halter in Rot' });
  ok(made.status === 201 && made.body.id > 0, 'photo added');
  const photoId = made.body.id;
  const stored = (await call.plain('GET', `quotephoto/image?id=${photoId}`, undefined, undefined)).buf.toString('latin1');
  ok(JPEG_SECRETS.every((x) => !stored.includes(x)), 'EXIF, place, device, comment and trailing bytes are gone');
  const list = (await call('GET', `quotephoto/list?project=${pid}`)).body;
  ok(list.photos.length === 1 && list.photos[0].caption === 'Halter in Rot' && list.max === 6, 'list shows the photo and the limit');
  const offer = (await call('POST', `invoices/quote/${pid}`, {})).body;
  ok(offer.photos && offer.photos.length === 1 && offer.photos[0].caption === 'Halter in Rot' && offer.photos[0].image.startsWith('data:image/jpeg;base64,'),
    'the quote data carries the photo with its caption');
  ok(offer.lines.length === 1 && offer.total === 119, 'positions and total stay as they were');
  ok((await pdfImages(pid)) === 1, 'the quote PDF contains the picture');
  ok((await call('PUT', `quotephoto/update?id=${photoId}`, { caption: 'Halter in Blau' })).status === 200
    && (await call('GET', `quotephoto/list?project=${pid}`)).body.photos[0].caption === 'Halter in Blau', 'caption changed');

  // --- refused ---
  /** Add a photo to the project. @param {string} image data URL @param {string} [caption] @returns {Promise<any>} */
  function add(image, caption = '') {
    return call('POST', `quotephoto/save?project=${pid}`, { image, caption });
  }
  ok((await add(url(jpeg(), 'image/png'))).status === 400, 'PNG refused');
  ok((await add(url(jpeg({ w: 1700 })))).status === 413, 'longest side over 1600 points refused');
  ok((await add(url(jpeg({ pad: 450_000 })))).status === 413, 'over 400 KB refused');
  ok((await add(url(jpeg()), 'x'.repeat(121))).status === 400, 'caption over 120 characters refused');
  for (let i = 0; i < 5; i++) await add(url(jpeg()));
  ok((await add(url(jpeg()))).status === 409, 'the seventh photo is refused');
  ok((await call('POST', 'quotephoto/save?project=99999', { image: url(jpeg()) })).status === 404, 'unknown project: 404');

  // --- roles ---
  ok((await call('POST', `quotephoto/save?project=${pid}`, { image: url(jpeg()) }, 'v')).status === 403, 'view-only role cannot add');
  ok((await call('DELETE', `quotephoto/remove?id=${photoId}`, undefined, 'v')).status === 403, 'view-only role cannot delete');

  // --- feature off ---
  await setFeatures(call, { quote_photos: false });
  ok((await add(url(jpeg()))).status === 403, 'feature off: adding refused');
  ok((await call('POST', `invoices/quote/${pid}`, {})).body.photos.length === 0 && (await pdfImages(pid)) === 0, 'feature off: the quote has no photos');
  await setFeatures(call, { quote_photos: true });

  // --- backup, delete, project deleted ---
  const name = (await call('POST', 'backups', {})).body[0].name;
  await call('DELETE', `quotephoto/remove?id=${photoId}`);
  ok((await call('GET', `quotephoto/list?project=${pid}`)).body.photos.length === 5, 'photo deleted');
  await call('POST', `backups/${encodeURIComponent(name)}/restore`, {});
  await call('POST', 'auth/login', { name: 'chef', password: adminPw });
  ok((await call('GET', `quotephoto/list?project=${pid}`)).body.photos.length === 6, 'restoring a backup brings the photo back');
  const beforeList = (await call('GET', `quotephoto/list?project=${pid}`)).body.photos;
  const beforeBytes = (await call.plain('GET', `quotephoto/image?id=${beforeList[0].id}`)).buf;
  const deleted = await call('DELETE', `projects/${pid}`);
  ok(deleted.status === 200, 'project deleted');
  // trash: the project comes back with all its photos (the database alone would cascade them away)
  ok((await call('POST', `trash/${deleted.body.trash_id}/restore`)).status === 200, 'project restored from the trash');
  const afterList = (await call('GET', `quotephoto/list?project=${pid}`)).body.photos;
  const afterBytes = (await call.plain('GET', `quotephoto/image?id=${beforeList[0].id}`)).buf;
  ok(afterList.length === 6 && afterList.every((p, i) => p.id === beforeList[i].id && p.caption === beforeList[i].caption), 'restored project has its 6 photos with captions');
  ok(afterBytes.equals(beforeBytes), 'restored photo has the same bytes');
  const deletedAgain = await call('DELETE', `projects/${pid}`);
  ok((await call('DELETE', `trash/${deletedAgain.body.trash_id}`)).status === 200, 'project removed from the trash for good');
  ok(!/TypeError|ReferenceError|SyntaxError/.test(S.log()), 'no programming errors in the log');
  await S.stop();
  const db = new DatabaseSync(`${S.data}/layerholm.db`);
  ok(db.prepare('SELECT COUNT(*) AS n FROM quote_photos').get().n === 0, 'photos of the deleted project are gone from the database');
  db.exec('DROP TABLE quote_photos'); db.close();
  const S2 = await startServer({ data: S.data, keepData: false });
  try { ok((await client(S2.H)('GET', 'quotephoto/list?project=1')).status !== 500, 'old database: the table is created again at start'); } finally { await S2.stop(); }
} catch (e) { ok(false, e.stack); await S.stop(); }
fs.rmSync(S.data, { recursive: true, force: true });
