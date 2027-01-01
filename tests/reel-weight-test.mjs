// Empty spools with a weight of their own (report 5 of a tester: printed spools weigh differently from the originals). A refill takes over the
// weight of the spool it is put on, another spool can be chosen, and the same spool comes back when the refill is used up or deleted.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
const REFILL = { manufacturer: 'Bambu Lab', material: 'PLA', weight_g: 1000, refill: true };
/** Stored roll. @param {number} id */
const stored = async (id) => (await call('GET', `spools/${id}`)).body;
/** Spools of a variety in stock. @param {number} id */
const count = async (id) => (await call('GET', 'emptyspools')).body.items.find((e) => e.id === id).count;
/** A new variety. @param {string} name @param {number} number @param {unknown} tare */
const variety = async (name, number, tare) => (await call('POST', 'emptyspools', { manufacturer: 'Bambu Lab', name, size_g: 1000, count: number, tare_g: tare })).body;
/** A refill put into use. @param {string} color */
async function opened(color) {
  const { id } = (await call('POST', 'spools', { ...REFILL, color })).body;
  await call('PUT', `spools/${id}`, { status: 'opened' });
  await call('GET', 'emptyspools'); // matches the stock
  return id;
}

try {
  await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomBytes(9).toString('hex') });
  const original = await variety('Original', 5, 250), printed = await variety('Printed', 2, '182');
  ok(original.tare_g === 250 && printed.tare_g === 182, `weights are stored (${original.tare_g}, ${printed.tare_g})`);
  ok((await call('POST', 'emptyspools', { manufacturer: 'X', name: 'Y', tare_g: 'heavy' })).status === 400, 'an unreadable weight is refused');

  const id = await opened('Red');
  let now = await stored(id);
  ok(now.reel_id === original.id && now.tare_g === 250, `the refill takes over spool and weight (${now.reel_id}, ${now.tare_g} g)`);
  await call('PUT', `spools/${id}`, { reel_id: printed.id, tare_g: 182 });
  now = await stored(id);
  ok(now.tare_g === 182 && await count(original.id) === 5 && await count(printed.id) === 1, 'another spool chosen: the first one is back, the other one gone');
  await call('PUT', `emptyspools/${printed.id}`, { tare_g: 190 });
  ok((await stored(id)).tare_g === 190, 'a corrected weight counts for the refill on it');
  await call('PUT', `emptyspools/${printed.id}`, { count: 1 });
  ok((await call('GET', 'emptyspools')).body.items.find((e) => e.id === printed.id).tare_g === 190, 'a change without the weight keeps it');
  await call('PUT', `spools/${id}`, { status: 'empty' });
  ok(await count(printed.id) === 2 && await count(original.id) === 5, 'used up: exactly this spool comes back');

  const own = (await call('POST', 'spools', { ...REFILL, color: 'Own', tare_g: 300 })).body.id;
  await call('PUT', `spools/${own}`, { status: 'opened' });
  await call('GET', 'emptyspools');
  ok((await stored(own)).tare_g === 300, 'a weight entered at the roll stays');
  await call('PUT', `emptyspools/${original.id}`, { tare_g: 260 });
  ok((await stored(own)).tare_g === 300, 'also when the weight of the variety changes');
  await call('DELETE', `spools/${own}`);
  ok(await count(original.id) === 5, 'deleted: the spool is free again');

  // a refill loaded before the app stored the spool
  const old = await opened('Old'), db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  db.prepare('UPDATE spools SET reel_id = NULL, tare_g = NULL WHERE id = ?').run(old);
  db.close();
  await call('PUT', `spools/${old}`, { reel_id: printed.id, tare_g: 190 });
  ok(await count(original.id) === 5 && await count(printed.id) === 1, 'older refill: the spool taken at that time is given back');
} catch (e) { ok(false, e.stack); }
finally { if (process.exitCode) console.log(S.log().slice(-1500)); await S.stop(); }
