// Fixed compartments of a storage place and the way of a roll: taken compartments ask, a swap and its undo, the number goes with the
// place (move, rename, used up), the way notes hand, scan and AMS and keeps a limited number per roll.
import './offline.mjs';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import crypto from 'node:crypto';

const S = await startServer(), call = client(S.H, { strictMode: true });
/** A roll as the server has it now. @param {number} id */
const spoolNow = async (id) => (await call('GET', 'spools')).find((s) => s.id === id);
/** The way of a roll, newest first. @param {number} id */
const way = async (id) => (await call('GET', `spoolusage/${id}`)).moves;
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const shelf = await call('POST', 'locations', { name: 'Regal', bins: 4, bin_columns: 2 });
  await call('POST', 'locations', { name: 'Kiste' });
  ok(shelf.bins === 4 && shelf.bin_columns === 2, 'a place keeps its compartments');
  /** A new roll on the shelf. @param {string} color @param {object} [extra] */
  const make = async (color, extra) => (await call('POST', 'spools', { manufacturer: 'Demo', material: 'PLA', color, location: 'Regal', ...extra })).id;
  const red = await make('Rot', { bin: 1 }), blue = await make('Blau', { bin: 2 }), green = await make('Grün');
  ok((await spoolNow(red)).bin === 1 && (await spoolNow(red)).bin_place === shelf.id, 'a new roll lies in its compartment');
  const yellow = { manufacturer: 'Demo', material: 'PLA', color: 'Gelb', location: 'Regal', bin: 1 };
  await refused('POST', 'spools', yellow, /In Fach 1 liegt schon/, 'a new roll into a taken compartment');
  await refused('PUT', `spools/${green}`, { bin: 1 }, /In Fach 1 liegt schon/, 'a taken compartment asks');
  await refused('PUT', `spools/${green}`, { bin: 9 }, /gibt es dort nicht/, 'a number beyond the place');
  await refused('PUT', `locations/${shelf.id}`, { bins: 1 }, /Fach 2 ist noch belegt/, 'fewer compartments than occupied');
  await call('PUT', `spools/${green}`, { bin: 1, bin_ok: true });
  ok((await spoolNow(green)).bin === 1 && !(await spoolNow(red)).bin && (await spoolNow(red)).location === 'Regal', 'with the yes the other roll lies at the place without one');
  await call('PUT', `spools/${red}`, { bin: 3 });

  // swap and back again
  const swapped = await call('POST', 'spools/bulk', { items: [{ id: red, body: { location: 'Regal', bin: 2, swap_with: blue, bin_ok: true, _undo: true } }] });
  ok((await spoolNow(red)).bin === 2 && (await spoolNow(blue)).bin === 3, 'a swap changes both');
  await call('POST', 'spools/undo', { items: swapped.flatMap((r) => r.undo) });
  ok((await spoolNow(red)).bin === 3 && (await spoolNow(blue)).bin === 2, `the step back puts both back (${(await spoolNow(red)).bin}, ${(await spoolNow(blue)).bin})`);

  // the number belongs to the place
  await call('PUT', `locations/${shelf.id}`, { name: 'Regal A' });
  ok((await spoolNow(red)).bin === 3 && (await spoolNow(red)).location === 'Regal A', 'a new name keeps the compartment');
  await call('PUT', `spools/${red}`, { location: 'Kiste' });
  ok((await spoolNow(red)).bin === null, 'another place drops the compartment');
  await call('PUT', `spools/${blue}`, { status: 'empty' });
  ok((await spoolNow(blue)).bin === null, 'a used-up roll frees its compartment');

  // the way of the roll
  const first = await way(red);
  ok(first[0].location === 'Kiste' && first[0].way === 'hand' && !first[0].bin, `the newest step comes first (${JSON.stringify(first[0])})`);
  ok(!first.some((m) => m.location === 'Regal' && m.way !== 'hand'), 'renaming the place is no step');
  await call('PUT', `spools/${green}`, { location: 'Kiste', _way: 'scan' });
  ok((await way(green))[0].way === 'scan', 'a scanned move says so');
  const unit = await call('POST', 'ams_units', { name: 'AMS 1', slots: 4 });
  await call('POST', 'ams/load', { unit_id: unit.id, slot: 2, spool_id: green });
  ok((await way(green))[0].in_unit === 1 && /Fach 2/.test((await way(green))[0].location), 'loading by hand is a step into the slot');

  // only so many entries per roll
  for (let i = 0; i < 60; i++) {
    await call('PUT', `spools/${red}`, { location: i % 2 ? 'Kiste' : 'Regal A' });
    const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
    db.exec(`UPDATE spool_moves SET at = datetime(at, '-1 hour') WHERE spool_id = ${red} AND at > datetime('now', '-5 seconds')`); // each its own step
    db.close();
  }
  const many = await way(red);
  ok(many.length === 50 && many.at(-1).older >= 10, `50 entries are kept, the older ones counted (${many.length}, ${many.at(-1).older})`);

  // codes of compartments
  const code = await call('GET', `labels/map?code=B${shelf.id}-3`);
  ok(code.location === 'Regal A' && code.bin === 3, 'the label of a compartment leads to place and number');
  ok((await call('GET', `labels/map?code=B${shelf.id}-9`)).location === null, 'a number beyond the place leads nowhere');

  await call('DELETE', `spools/${red}`);
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  ok(!db.prepare('SELECT COUNT(*) AS n FROM spool_moves WHERE spool_id = ?').get(red).n, 'the way goes with the roll');
  db.close();

  await setFeatures(call, { spool_moves: false });
  const before = (await way(green)).length;
  await call('POST', 'ams/unload', { unit_id: unit.id, slot: 2, action: 'stock' });
  ok(before === 0 && (await way(green)).length === 0, 'switched off nothing is shown');
  await setFeatures(call, { spool_moves: true });
  ok(!(await way(green)).some((m) => m.in_unit === 0 && m.location === null), 'and nothing was written meanwhile');
} finally { await S.stop(); }

/** A request that must be refused with these words. @param {string} method @param {string} url @param {object} body @param {RegExp} words @param {string} what */
async function refused(method, url, body, words, what) {
  try { await call(method, url, body); ok(false, `${what} was accepted`); } catch (e) { ok(words.test(e.message), `${what}: refused (${e.message})`); }
}
