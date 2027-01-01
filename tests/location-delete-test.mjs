// Deleting a storage location: the rolls there stay in the app, without a place or at the one chosen, and restoring the place brings
// everything back to it (compartment, the place a roll in the AMS came from, nozzles and small parts too).
// Run: node tests/location-delete-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
const PLACE = 'P3C, AMS 3P: 1';
/** Create a record, a refusal stops the test. */
async function make(route, body) {
  const r = await call('POST', route, body);
  if (r.status >= 400) throw new Error(`${route}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
/** The spool as the app answers it. */
const spool = async (id) => (await call('GET', `spools/${id}`)).body;
/** A spool in a place. */
const newSpool = (color, location) => make('spools', { manufacturer: 'M', material: 'PLA', color, weight_g: 1000, status: 'opened', remaining_g: 500, location });

/** Without a target: everything stands without a place, and comes back with it. */
async function withoutTarget() {
  const place = await make('locations', { name: PLACE, bins: 4 });
  const [lying, loaded, used] = [await newSpool('Rot', PLACE), await newSpool('Blau', PLACE), await newSpool('Grün', PLACE)];
  await call('PUT', `spools/${lying.id}`, { bin: 2 });
  ok((await spool(lying.id)).bin === 2, 'the roll lies in compartment 2');
  const unit = await make('ams_units', { name: 'AMS 1', type: 'AMS 2 Pro', slots: 4 });
  await make('ams/load', { unit_id: unit.id, slot: 1, spool_id: loaded.id });
  await call('PUT', `spools/${used.id}`, { status: 'empty' });
  const hot = await make('hotends', { name: 'Düse', location: PLACE });
  const gone = (await call('DELETE', `locations/${place.id}`)).body;
  const now = await spool(lying.id);
  ok(now.location === null && now.bin === null && now.status === 'opened' && now.remaining_g === 500, `the roll stays, without a place: ${now.location}`);
  ok((await spool(used.id)).location === null, 'the used-up roll names no place that is gone');
  const inUnit = await spool(loaded.id);
  ok(inUnit.ams_unit_id === unit.id && inUnit.prev_location === null, 'the roll in the AMS stays there and does not go back to the deleted place');
  ok((await call('GET', 'hotends')).body.find((h) => h.id === hot.id).location === null, 'the nozzle stands without a place');
  await make(`trash/${gone.trash_id}/restore`, {});
  const back = await spool(lying.id);
  ok(back.location === PLACE && back.bin === 2, `restored: back in its place and compartment (${back.location}, ${back.bin})`);
  ok((await spool(loaded.id)).prev_location === PLACE && (await spool(used.id)).location === PLACE, 'the other two know the place again');
  return { place, lying };
}

/** With a target: the roll moves there; undone, only what still lies there goes back. @param {{ place: any, lying: any }} before */
async function withTarget({ place, lying }) {
  const shelf = await make('locations', { name: 'Regal' }), box = await make('locations', { name: 'Box' });
  const second = await newSpool('Gelb', PLACE);
  const gone = (await call('DELETE', `locations/${place.id}?to=${shelf.id}`)).body;
  ok((await spool(lying.id)).location === 'Regal' && (await spool(second.id)).location === 'Regal', 'both rolls lie at the chosen place');
  await call('PUT', `spools/${second.id}`, { location: box.name });
  await make(`trash/${gone.trash_id}/restore`, {});
  ok((await spool(lying.id)).location === PLACE, 'undone: the roll is back');
  ok((await spool(second.id)).location === 'Box', 'a roll moved on since then stays where it is');
}

/** Targets that cannot take a roll are refused, and nothing changes. @param {{ place: any, lying: any }} before */
async function refused({ place, lying }) {
  const drawer = await make('locations', { name: 'Schublade', only_accessories: true });
  const answers = [await call('DELETE', `locations/${place.id}?to=${place.id}`), await call('DELETE', `locations/${place.id}?to=${drawer.id}`),
    await call('DELETE', `locations/${place.id}?to=9999`)].map((r) => r.status);
  ok(answers.join() === '400,400,404', `refused targets: ${answers}`);
  ok((await call('GET', 'locations')).body.some((l) => l.id === place.id) && (await spool(lying.id)).location === PLACE, 'place and roll are untouched');
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { ams: true, bins: true });
  const before = await withoutTarget();
  await withTarget(before);
  await refused(before);
} catch (e) { ok(false, e.stack); }
await S.stop();
