// A deleted roll comes back from the trash and its compartment is taken or gone meanwhile: it comes back at the place without one, and the answer says so.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
const SPOOL = { manufacturer: 'Sunlu', material: 'PLA', weight_g: 1000, location: 'Regal' };
/** Stored roll. @param {number} id */
const stored = async (id) => (await call('GET', `spools/${id}`)).body;
/** A roll in a compartment, deleted again. @param {number} bin */
async function deleted(bin) {
  const id = (await call('POST', 'spools', { ...SPOOL, bin })).body.id;
  return { id, trash: (await call('DELETE', `spools/${id}`)).body.trash_id };
}
try {
  await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { bins: true });
  const place = (await call('POST', 'locations', { name: 'Regal', bins: 6 })).body;

  const a = await deleted(2);
  const b = (await call('POST', 'spools', { ...SPOOL, bin: 2 })).body;
  const back = await call('POST', `trash/${a.trash}/restore`, {});
  const now = await stored(a.id);
  ok(back.status === 200 && now.bin === null && now.bin_place === null && now.location === 'Regal', `taken: at the place without a compartment (${now.bin})`);
  ok((await stored(b.id)).bin === 2, 'the other roll stays');
  ok(/Fach 2 ist inzwischen belegt/.test(JSON.stringify(back.body)), `and the answer says so (${JSON.stringify(back.body)})`);

  const c = await deleted(5);
  await call('PUT', `locations/${place.id}`, { bins: 4 });
  const gone = await call('POST', `trash/${c.trash}/restore`, {});
  ok((await stored(c.id)).bin === null && /Fach 5 gibt es nicht mehr/.test(JSON.stringify(gone.body)), 'compartment gone: the same');

  const d = await deleted(3);
  const free = await call('POST', `trash/${d.trash}/restore`, {});
  ok((await stored(d.id)).bin === 3 && !/Fach/.test(JSON.stringify(free.body)), 'a free compartment comes back, no note');
} catch (e) { ok(false, e.stack); }
finally { if (process.exitCode) console.log(S.log().slice(-1500)); await S.stop(); }
