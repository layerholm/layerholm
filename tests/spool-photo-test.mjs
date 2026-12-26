// Photo per spool (feature spool_photo): only JPEG, metadata stripped on the server, size limits, rights per role, goes away with the spool,
// travels with a backup, feature off, old database without the table. Without a real decoder: the server only parses the JPEG structure.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { jpeg, dataUrl as url, JPEG_SECRETS, JPEG_SCAN_DATA } from './jpeg-fixture.mjs';

const S = await startServer({ keepData: true });
const call = client(S.H);
let spoolId;
/** Raw bytes of a GET answer. @param {string} p @param {string} [who] @returns {Promise<{ status: number, buf: Buffer }>} */
async function image(p, who) {
  const r = await call.plain('GET', p, undefined, who);
  return { status: r.status, buf: r.buf };
}
/** Save a photo. @param {string} data @param {string} [who] @returns {Promise<any>} */
function save(data, who) {
  return call('PUT', `spoolphoto/save?id=${spoolId}`, { image: data }, who);
}
try {
  /** Random password. @returns {string} */
  function pw() {
    return crypto.randomBytes(9).toString('hex');
  }
  const adminPw = pw();
  await call('POST', 'auth/setup', { name: 'chef', password: adminPw });
  const [viewPw, workPw] = [pw(), pw()];
  await call('POST', 'users', { name: 'viewer', password: viewPw, role: 'view' });
  await call('POST', 'users', { name: 'worker', password: workPw, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'viewer', password: viewPw }, 'v');
  await call('POST', 'auth/login', { name: 'worker', password: workPw }, 'w');
  spoolId = (await call('POST', 'spools', { manufacturer: 'Prusa', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20 })).body.id;
  ok((await call('GET', 'spoolphoto/ids')).body.ids.length === 0, 'no photo yet');
  ok((await image(`spoolphoto/image?id=${spoolId}`)).status === 404, 'no photo: 404');

  // --- save, metadata stripped ---
  const source = jpeg();
  ok((await save(url(source))).status === 200, 'JPEG saved');
  const got = (await image(`spoolphoto/image?id=${spoolId}`)).buf;
  const text = got.toString('latin1');
  ok(got[0] === 0xff && got[1] === 0xd8 && got[got.length - 2] === 0xff && got[got.length - 1] === 0xd9, 'stored picture is a JPEG from start to end marker');
  ok(JPEG_SECRETS.every((x) => !text.includes(x)),
    'EXIF, place, device, comment, profile and trailing bytes are gone');
  ok(got.length < source.length && text.includes('\u0012') && got.includes(JPEG_SCAN_DATA), 'the picture data stays unchanged');
  ok((await call('GET', 'spoolphoto/ids')).body.ids.includes(spoolId), 'ids lists the spool');
  ok((await save(url(jpeg({ w: 120 })))).status === 200 && (await call('GET', 'spoolphoto/ids')).body.ids.length === 1, 'a new photo replaces the old one');

  // --- refused ---
  ok((await save(url(source, 'image/png'))).status === 400, 'PNG data URL refused');
  ok((await save(url(Buffer.from('this is not a jpeg at all')))).status === 400, 'text with a JPEG header name refused');
  ok((await save(url(source.subarray(0, 60)))).status === 400, 'cut-off JPEG refused');
  ok((await save('data:image/jpeg;base64,@@@')).status === 400, 'broken base64 refused');
  ok((await save(url(jpeg({ w: 1700 })))).status === 413, 'longest side over 1600 points refused');
  ok((await save(url(jpeg({ pad: 450_000 })))).status === 413, 'over 400 KB refused');
  ok((await save(url(jpeg({ pad: 1_600_000 })))).status === 413, 'over the upload limit refused');
  ok((await call('PUT', 'spoolphoto/save?id=99999', { image: url(source) })).status === 404, 'unknown spool: 404');

  // --- roles ---
  ok((await save(url(source), 'v')).status === 403, 'view-only role cannot save');
  ok((await call('DELETE', `spoolphoto/remove?id=${spoolId}`, undefined, 'v')).status === 403, 'view-only role cannot delete');
  ok((await image(`spoolphoto/image?id=${spoolId}`, 'v')).status === 200, 'view-only role can look at the photo');
  ok((await save(url(source), 'w')).status === 200, 'workshop role can save');

  // --- feature off ---
  await setFeatures(call, { spool_photo: false });
  ok((await save(url(source))).status === 403, 'feature off: saving refused');
  ok((await call('GET', 'spoolphoto/ids')).body.ids.length === 0, 'feature off: no ids');
  await setFeatures(call, { spool_photo: true });

  // --- backup carries the photo, delete with the spool ---
  const bk = await call('POST', 'backups', {});
  const name = bk.body[0].name;
  await call('DELETE', `spoolphoto/remove?id=${spoolId}`);
  ok((await call('GET', 'spoolphoto/ids')).body.ids.length === 0, 'photo deleted');
  const back = await call('POST', `backups/${encodeURIComponent(name)}/restore`, {});
  await call('POST', 'auth/login', { name: 'chef', password: adminPw }); // restoring signs everybody out
  ok(back.status === 200 && (await call('GET', 'spoolphoto/ids')).body.ids.includes(spoolId), 'restoring a backup brings the photo back');
  const sourceBytes = (await image(`spoolphoto/image?id=${spoolId}`)).buf;
  const deleted = await call('DELETE', `spools/${spoolId}`);
  ok(deleted.status === 200 && (await call('GET', 'spoolphoto/ids')).body.ids.length === 0, 'deleting the spool takes its photo out of use');
  // trash: the spool comes back with its photo (the database alone would cascade it away)
  ok((await call('POST', `trash/${deleted.body.trash_id}/restore`)).status === 200, 'spool restored from the trash');
  const restored = await image(`spoolphoto/image?id=${spoolId}`);
  ok(restored.status === 200 && restored.buf.equals(sourceBytes), 'restored spool has its photo with the same bytes');
  const deletedAgain = await call('DELETE', `spools/${spoolId}`);
  ok((await call('DELETE', `trash/${deletedAgain.body.trash_id}`)).status === 200, 'spool removed from the trash for good');
  const gone = new DatabaseSync(path.join(S.data, 'layerholm.db'), { readOnly: true });
  /** Number a count query returns. @param {string} sql @returns {number} */
  function count(sql) { return /** @type {any} */ (gone.prepare(sql).get()).n; }
  const photosLeft = count('SELECT COUNT(*) AS n FROM spool_photos'), trashLeft = count('SELECT COUNT(*) AS n FROM trash WHERE restored_at IS NULL');
  ok(photosLeft === 0 && trashLeft === 0, 'no photo is left behind in the trash or the table');
  gone.close();
  ok((await image(`spoolphoto/image?id=${spoolId}`)).status === 404, 'photo of a deleted spool: 404');
  // a booked purchase that is deleted takes its spools into the trash: the photo has to come back with them
  const blue = { kind: 'spool', manufacturer: 'M', material: 'PLA', color: 'Blau', weight_g: 1000, price: '20', qty: 1 };
  const booked = await call('POST', 'receipt', { date: '2026-12-01', shop: 'S', items: [blue] });
  const bookedSpool = (await call('GET', 'spools')).body.find((x) => x.color === 'Blau' && x.purchase_id);
  spoolId = bookedSpool.id;
  ok(booked.status === 201 && (await save(url(source))).status === 200, 'spool from a booked purchase has a photo');
  const purchaseDeleted = await call('DELETE', `purchases/${bookedSpool.purchase_id}`);
  ok(purchaseDeleted.status === 200 && (await call('POST', `trash/${purchaseDeleted.body.trash_id}/restore`)).status === 200, 'purchase deleted and restored from the trash');
  ok((await call('GET', 'spoolphoto/ids')).body.ids.includes(spoolId), 'restored purchase brings the spool photo back');
  ok(!/TypeError|ReferenceError|SyntaxError/.test(S.log()), 'no programming errors in the log');
  await S.stop();

  // --- old database without the table ---
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  db.exec('DROP TABLE spool_photos'); db.close();
  const S2 = await startServer({ data: S.data, keepData: false });
  const call2 = client(S2.H);
  try {
    ok((await call2('GET', 'spoolphoto/ids')).status !== 500, 'old database: the table is created again at start');
  } finally { await S2.stop(); }
} catch (e) { ok(false, e.stack); await S.stop(); }
fs.rmSync(S.data, { recursive: true, force: true });
