// The own stock export read in again: compartment and refill come along, rolls from a slot come without a storage place, a taken or
// too high compartment is left out and said in the preview, older files still work.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { slotLabel } from '../layerholm/lib/db/slot-place.js';

const S = await startServer();
const call = client(S.H);
const SPOOL = { manufacturer: 'Sunlu', material: 'PLA', weight_g: 1000, location: 'Regal' };
/** Preview of a CSV text. @param {string|Buffer} text */
const preview = async (text) => (await call('POST', 'import/file?name=a.csv&kind=spools', Buffer.from(text), 'a', 'application/octet-stream')).body;
/** Preview and import: the notes and the answer. @param {string|Buffer} text */
async function read(text) {
  const p = await preview(text);
  const dry = (await call('POST', 'import/run', { token: p.token, mapping: p.mapping, dry: true, skip_duplicates: false })).body;
  return { p, dry, run: await call('POST', 'import/run', { token: p.token, mapping: p.mapping, skip_duplicates: false }) };
}
/** Rolls of a color, in file order. @param {string} color */
const spoolsOfColor = async (color) => (await call('GET', 'spools')).body.filter((s) => s.color === color).sort((a, b) => a.id - b.id);
try {
  await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { bins: true, empty_spools: true });
  const place = (await call('POST', 'locations', { name: 'Regal', bins: 6 })).body;
  const reel = (await call('POST', 'emptyspools', { manufacturer: 'Sunlu', name: 'Printed', size_g: 1000, count: 5, tare_g: 180 })).body;
  /** Free reusable spools. */
  const free = async () => (await call('GET', 'emptyspools')).body.items.find((e) => e.id === reel.id).count;
  await call('POST', 'spools', { ...SPOOL, color: 'Red', bin: 2 });
  await call('POST', 'spools', { ...SPOOL, color: 'Blue', bin: 5, refill: true, status: 'opened' });
  const unit = (await call('POST', 'ams_units', { name: 'AMS 1', type: 'AMS 2 Pro', slots: 4 })).body;
  const green = (await call('POST', 'spools', { ...SPOOL, color: 'Green' })).body;
  const d = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  d.prepare("UPDATE spools SET ams_unit_id = ?, ams_slot = 4, location = ? WHERE id = ?").run(unit.id, slotLabel(unit.name, 4, 4), green.id);
  d.close();

  const file = (await call('GET', 'export/stock.csv')).buf;
  const head = file.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/)[0].split(';');
  ok(head.includes('Fach') && head.includes('Refill'), `the export carries compartment and refill (${head.join(' ')})`);

  // into the same stock: compartments taken
  const taken = await read(file);
  ok(taken.p.mapping.bin !== undefined && taken.p.mapping.location !== taken.p.mapping.bin && taken.run.status === 200, 'own file: columns found, read in');
  ok(taken.dry.notes.some((n) => /2 Rollen kommen ohne Fach/.test(n)), `the preview says it (${taken.dry.notes})`);
  ok((await spoolsOfColor('Red'))[1].bin === null && (await spoolsOfColor('Red'))[1].location === 'Regal', 'taken compartment: at the place without one');
  const slot = (await spoolsOfColor('Green'))[1];
  ok(slot.location === null && !(await call('GET', 'locations')).body.some((l) => /Fach/.test(l.name)), `from the slot: no storage place (${slot.location})`);
  const blue = (await spoolsOfColor('Blue'))[1];
  ok(blue.refill === 1 && blue.on_reel === 1 && blue.reel_id === reel.id && await free() === 3, `refill comes along and takes a spool (${blue.refill}, ${await free()})`);
  const undone = await call('POST', 'import/undo', {});
  ok(undone.body.removed === 3 && await free() === 4, `undo removes all three and frees the spool (${JSON.stringify(undone.body)}, ${await free()})`);

  // into an empty shelf: compartments come back
  for (const s of (await call('GET', 'spools')).body) await call('DELETE', `spools/${s.id}`);
  const fresh = await read(file);
  ok(!fresh.dry.notes.some((n) => /ohne Fach/.test(n)), 'free compartments: no note');
  ok((await spoolsOfColor('Red'))[0].bin === 2 && (await spoolsOfColor('Red'))[0].bin_place === place.id && (await spoolsOfColor('Blue'))[0].bin === 5, 'compartments are back');

  await call('PUT', `locations/${place.id}`, { bins: 6 });
  const high = await read('Hersteller;Material;Farbe;Lagerort;Fach;Rollengewicht g\nSunlu;PETG;High;Regal;9;1000\nSunlu;PETG;Twice;Regal;3;1000\nSunlu;PETG;Twice;Regal;3;1000\n');
  ok(high.dry.notes.some((n) => /2 Rollen kommen ohne Fach/.test(n)) && (await spoolsOfColor('High'))[0].bin === null, 'too high: left out and said');
  ok((await spoolsOfColor('Twice')).map((s) => s.bin).join() === '3,', 'the same compartment twice in a file: the first one keeps it');

  // a file without the new columns, and a column "Fach" as the only place
  const old = await read('Hersteller;Material;Farbe;Lagerort\nSunlu;ABS;Old;Regal\n');
  ok(old.run.status === 200 && (await spoolsOfColor('Old'))[0].location === 'Regal' && (await spoolsOfColor('Old'))[0].refill === 0, 'older file works');
  const only = await read('Hersteller;Material;Farbe;Fach\nSunlu;ASA;Only;Kiste\n');
  ok(only.run.status === 200 && (await spoolsOfColor('Only'))[0].location === 'Kiste', 'only "Fach": still the storage place');
} catch (e) { ok(false, e.stack); }
finally { if (process.exitCode) console.log(S.log().slice(-1500)); await S.stop(); }
