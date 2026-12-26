// A spool photo survives the way back to incoming: goods receipt -> "back to incoming" -> book again, also via the trash and in parts.
import { ok, startServer, client } from './helpers.mjs';
import { unzipped } from './unzip.mjs';
import { jpeg, dataUrl } from './jpeg-fixture.mjs';

const S = await startServer({ keepData: true });
const call = client(S.H);

/** Image bytes of a spool's photo, '' when it has none. @param {number} id @returns {Promise<string>} */
async function photoOf(id) {
  const answer = await call.plain('GET', `spoolphoto/image?id=${id}`);
  return answer.status === 200 ? answer.buf.toString('base64') : '';
}
/** Spools of a goods receipt. @param {number} purchase @returns {Promise<any[]>} */
const spoolsOf = async (purchase) => (await call('GET', 'spools')).body.filter((s) => s.purchase_id === purchase);
/** Book the draft of an incoming entry and remove it, like the app does. @param {any} entry @returns {Promise<any[]>} booked spools */
async function book(entry) {
  const receipt = (await call('POST', 'receipt', entry.draft)).body;
  await call('DELETE', `incoming/${entry.id}?booked=1`);
  return spoolsOf(receipt.purchase_id);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'chef-photo-1234' });
  const line = { kind: 'spool', manufacturer: 'Prusa', material: 'PLA', color: 'Rot', weight_g: 1000, price: '20', qty: 3 };
  const receipt = (await call('POST', 'receipt', { shop: 'Shop', order_no: 'A1', items: [line] })).body;
  const [first, second] = await spoolsOf(receipt.purchase_id);
  await call('PUT', `spoolphoto/save?id=${first.id}`, { image: dataUrl(jpeg()) });
  await call('PUT', `spoolphoto/save?id=${second.id}`, { image: dataUrl(jpeg({ w: 20, h: 30 })) });
  const wanted = [await photoOf(first.id), await photoOf(second.id)].sort();
  ok(wanted[0] && wanted[1] && wanted[0] !== wanted[1], 'two spools with different photos, one without');

  await call('POST', `purchases/${receipt.purchase_id}/inflow`, {});
  let [entry] = (await call('GET', 'incoming')).body;
  ok(entry.draft.items.length === 3 && !entry.draft.photos, 'one line per photo, the images stay on the server');
  const exported = unzipped((await call.plain('GET', 'comfort/all.zip')).buf);
  ok(exported.includes('photo_ref') && !exported.includes(wanted[0].slice(0, 60)), 'export has the incoming entry, but no image');

  // the app saves the draft it got back (without images), then the entry goes to the trash and returns
  await call('PUT', `incoming/${entry.id}`, { draft: entry.draft });
  const removed = (await call('DELETE', `incoming/${entry.id}`)).body;
  await call('POST', `trash/${removed.trash_id}/restore`, {});
  [entry] = (await call('GET', 'incoming')).body;

  const booked = await book(entry);
  const got = (await Promise.all(booked.map((s) => photoOf(s.id)))).filter(Boolean).sort();
  ok(booked.length === 3 && got.join() === wanted.join(), `both photos are back on the new spools (${got.length} of 2)`);
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
} finally {
  await S.stop();
}
