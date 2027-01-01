// A refill that was just opened or is still new weighs with the reusable spool it goes on (180 g), not with the maker's original (250 g).
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
const REFILL = { manufacturer: 'Bambu Lab', material: 'PLA', weight_g: 1000, refill: true };
/** Stored roll. @param {number} id */
const stored = async (id) => (await call('GET', `spools/${id}`)).body;
try {
  await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { scale: true });
  await call('PUT', 'scale/config', { level2: true });
  /** The scale reads 680 g for a chosen roll. @param {number} id */
  const weigh = async (id) => (await call('POST', 'scale', { grams: 680, spool_id: id })).body;
  await call('PUT', 'spool_tare', { items: [{ manufacturer: 'Bambu Lab', weight_g: 1000, grams: 250 }] });
  const reel = (await call('POST', 'emptyspools', { manufacturer: 'Bambu Lab', name: 'Printed', size_g: 1000, count: 3, tare_g: 180 })).body;

  // opened and weighed at once: nothing else has matched the stock in between
  const a = (await call('POST', 'spools', { ...REFILL, color: 'Red' })).body.id;
  await call('PUT', `spools/${a}`, { status: 'opened' });
  let now = await stored(a);
  ok(now.reel_id === reel.id && now.tare_g === 180, `opening assigns the reusable spool at once (${now.reel_id}, ${now.tare_g} g)`);
  const b = (await call('POST', 'spools', { ...REFILL, color: 'Blue', status: 'opened' })).body.id;
  now = await stored(b);
  ok(now.reel_id === reel.id && now.tare_g === 180, `created as opened: assigned too (${now.reel_id}, ${now.tare_g} g)`);

  // still new, on the scale
  /** A new roll, then on the scale. @param {object} fields */
  const fresh = async (fields) => weigh((await call('POST', 'spools', { ...REFILL, ...fields })).body.id);
  const m = await fresh({ color: 'Green' });
  ok(m.tare === 180 && m.net === 500, `the scale subtracts the reusable spool (tare ${m.tare}, net ${m.net})`);
  const booked = await call('POST', `scale/${m.id}/book`, {});
  ok(booked.status === 200 && booked.body.net === 500, `booking it too (${booked.status}, ${booked.body.net})`);

  // no reusable spool left: still the best guess
  await call('PUT', `emptyspools/${reel.id}`, { count: 0 });
  const n = await fresh({ color: 'Black', status: 'opened' });
  ok(n.tare === 180, `without a free spool the variety still gives the weight (${n.tare})`);

  const o = await fresh({ manufacturer: 'BambuLab', color: 'White' });
  ok(o.tare === 180, `"BambuLab" finds the reusable spool of "Bambu Lab" (${o.tare})`);

  // a normal roll keeps the maker's weight, a weight of its own wins
  ok((await fresh({ refill: false, color: 'Grey' })).tare === 250, 'no refill: the value of the maker');
  ok((await fresh({ color: 'Pink', tare_g: 300 })).tare === 300, 'a weight at the roll wins');
} catch (e) { ok(false, e.stack); }
finally { if (process.exitCode) console.log(S.log().slice(-1500)); await S.stop(); }
