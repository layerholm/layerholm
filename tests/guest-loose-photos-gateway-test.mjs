// Gateway as a real process: photos a guest uploaded and never sent. The guest page lists them (GET /api/images), so the guest can always remove them; the
// cap of the guest stays; photos of the workshop are neither listed nor counted there and have their own cap; the disclosure says of them that they belong to nothing yet.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { ok, tempDir } from './helpers.mjs';
import { run, sendCommand, start, sync, guestPort, accountPerCommand } from './gateway-helpers.mjs';
import { png } from './gateway-images.mjs';

const data = tempDir('lh-guest-loose-');
run(data, {}, '--create-key');
const KEY = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
const s = await start(data, { GATEWAY_IMAGE_SCAN: '0' }); // no virus scanner runs here
const guest = guestPort(s.G);
let counter = 0;
/** Signed command of the app. @param {string} kind @param {Record<string, unknown>} fields */
const command = async (kind, fields) => ok((await sendCommand(s.I, KEY, ++counter, kind, fields)).status === 200, `command ${kind}`);

try {
  await command('offer_set', { materials: ['PLA'], colors: [] });
  await command('features_set', { pickup: false, catalog: false, wishes: true, multicolor: false, guest_images: true });
  ok((await sync(s.I, KEY)).status === 200, 'the app has been seen');
  const anna = await accountPerCommand(guest, command, `Anna${crypto.randomBytes(2).toString('hex')}`, 7);
  const bert = await accountPerCommand(guest, command, 'Bert', 8);
  /** Upload one photo as this guest. @param {string} cookie */
  const upload = async (cookie) => fetch(`${s.G}/api/images`, { method: 'POST', body: png(),
    headers: { cookie, 'Content-Type': 'application/octet-stream', 'X-Guest-Dialect': 'en2' } });
  /** The photos the gateway lists for this guest. @param {string} cookie */
  const list = async (cookie) => guest('GET', '/api/images', undefined, cookie);

  for (let i = 0; i < 6; i++) ok((await upload(anna)).status === 200, `photo ${i + 1}`);
  ok((await upload(anna)).status === 409, 'the cap of six photos that wait stays');
  const mine = await list(anna);
  ok(mine.status === 200 && mine.data.images?.length === 6 && mine.data.images.every((b) => /^[0-9a-f]{16}$/.test(b.id) && b.size > 0), `the guest sees all six (${mine.status})`);
  ok((await list(bert)).data.images?.length === 0, 'another guest sees none of them');
  ok((await list('')).status === 401, 'without sign-in no list');

  // the workshop can still send its own photos for this guest
  const sent = await sync(s.I, KEY, '/sync/wish-image?ext_id=7', { httpMethod: 'PUT', payload: png() });
  ok(sent.status === 200, `the workshop's photo is not stopped by what the guest has waiting (${sent.status} ${sent.text.slice(0, 120)})`);
  const after = (await list(anna)).data.images;
  ok(after.length === 6 && !after.some((b) => b.id === JSON.parse(sent.text).image.id), `the workshop's photo is not listed to the guest (${after.length})`);
  /** One photo of the workshop for Bert. */
  const forBert = () => sync(s.I, KEY, '/sync/wish-image?ext_id=8', { httpMethod: 'PUT', payload: png() });
  for (let i = 0; i < 12; i++) ok((await forBert()).status === 200, `workshop photo ${i + 1}`);
  ok((await forBert()).status === 409, 'the workshop has its own cap, twice the guest\'s');
  ok((await list(bert)).data.images.length === 0, 'none of them is listed to Bert');
  for (let i = 0; i < 6; i++) ok((await upload(bert)).status === 200, `Bert's own photo ${i + 1} beside the workshop's`);
  ok((await upload(bert)).status === 409, 'Bert\'s own cap stays six');

  const info = (await guest('GET', '/api/auth/data-access', undefined, anna)).data;
  const text = JSON.stringify(info);
  const loose = text.slice(text.indexOf('"loose_photos"'), text.indexOf(']', text.indexOf('"loose_photos"')));
  ok(loose.includes('width_px') && !loose.includes('"on"') && !loose.includes('Gehört zu'), `photos that wait belong to nothing in the disclosure (${loose.slice(0, 160)})`);

  const first = (await list(anna)).data.images[0].id;
  ok((await guest('DELETE', `/api/images/${first}`, undefined, anna)).status === 200, 'the guest removes one');
  ok((await list(anna)).data.images.every((b) => b.id !== first), 'it is gone at once');
} finally {
  await s.stop();
}
