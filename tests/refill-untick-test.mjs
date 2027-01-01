// The refill tick is taken away later: the reusable spool is free again with its weight gone, and the log does not call it a sample.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client, APP } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
const REFILL = { manufacturer: 'Bambu Lab', material: 'PLA', weight_g: 1000, refill: true, status: 'opened' };
/** Stored roll. @param {number} id */
const stored = async (id) => (await call('GET', `spools/${id}`)).body;
/** The empty spool page as the app reads it. */
const empties = async () => (await call('GET', 'emptyspools')).body;
try {
  await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomBytes(9).toString('hex') });
  const reel = (await call('POST', 'emptyspools', { manufacturer: 'Bambu Lab', name: 'Printed', size_g: 1000, count: 3, tare_g: 180 })).body;
  /** Free reusable spools. */
  const free = async () => (await empties()).items.find((e) => e.id === reel.id).count;

  const a = (await call('POST', 'spools', { ...REFILL, color: 'Red' })).body;
  ok(a.on_reel === 1 && await free() === 2, 'the refill sits on a spool');
  await call('PUT', `spools/${a.id}`, { ...a, refill: false }); // the edit window sends every field back
  let now = await stored(a.id);
  ok(await free() === 3 && !now.on_reel && now.reel_id === null && now.tare_g === null, `tick gone: spool back, weight gone (${now.reel_id}, ${now.tare_g})`);
  const reason = (await empties()).log[0].reason;
  const words = fs.readFileSync(path.join(APP, 'public', 'empty-spools.js'), 'utf8').match(new RegExp(`${reason}: '([^']+)'`))?.[1];
  // source guard: the server stores only the reason; its German words exist nowhere but in this table of the page
  ok(reason === 'refill_removed' && words && !/Probe/.test(words), `the log names it, not as a sample (${reason}: ${words})`);
  await call('PUT', `spools/${a.id}`, { status: 'empty' });
  ok(await free() === 4, 'used up later: like any roll, its own spool comes into stock');

  const b = (await call('POST', 'spools', { ...REFILL, color: 'Blue' })).body;
  await call('PUT', `spools/${b.id}`, { refill: false, tare_g: 200 });
  now = await stored(b.id);
  ok(now.tare_g === 200 && now.reel_id === null, `a weight typed along stays (${now.tare_g})`);

  const c = (await call('POST', 'spools', { ...REFILL, color: 'Green' })).body, held = await free();
  await call('PUT', `spools/${c.id}`, { notes: 'x', refill: true });
  ok((await stored(c.id)).reel_id === reel.id && (await stored(c.id)).tare_g === 180, 'tick kept: nothing changes');
  await call('PUT', `spools/${c.id}`, { refill: false });
  await call('PUT', `spools/${c.id}`, { refill: true });
  now = await stored(c.id);
  ok(now.reel_id === reel.id && now.tare_g === 180 && await free() === held, `ticked again: back on a spool (${now.reel_id}, ${await free()})`);
} catch (e) { ok(false, e.stack); }
finally { if (process.exitCode) console.log(S.log().slice(-1500)); await S.stop(); }
