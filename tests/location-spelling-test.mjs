// A storage location written in another spelling ("SOLO" for „Solo“) is that place: writing takes over its name, older spellings are
// shown and counted under it, and deleting moves them. Rows from earlier stay as stored.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
/** The database of the test server. */
const file = () => new DatabaseSync(path.join(S.data, 'layerholm.db'));
/** One stored value, past the app. @param {string} sql */
const raw = (sql) => { const d = file(); const row = d.prepare(sql).get(); d.close(); return row && Object.values(row)[0]; };
/** Write past the app, like an older version did. @param {string} sql */
const past = (sql) => { const d = file(); d.exec(sql); d.close(); };
const SPOOL = { manufacturer: 'Sunlu', material: 'PLA', weight_g: 1000 };
try {
  await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { small_parts: true, accessories: true, empty_spools: true, hotends: true });
  const solo = (await call('POST', 'locations', { name: 'Solo' })).body;

  // every way of writing takes over the name of the list
  const api = (await call('POST', 'spools', { ...SPOOL, location: 'SOLO' })).body;
  ok(api.location === 'Solo' && raw(`SELECT location FROM spools WHERE id = ${api.id}`) === 'Solo', `API, new roll (${api.location})`);
  await call('PUT', `spools/${api.id}`, { location: 'solo' });
  ok(raw(`SELECT location FROM spools WHERE id = ${api.id}`) === 'Solo', 'API, change');
  const csv = 'Hersteller;Material;Lagerort\nSunlu;PETG;sOLo\n';
  const p = (await call('POST', 'import/file?name=a.csv&kind=spools', Buffer.from(csv), 'a', 'application/octet-stream')).body;
  const run = await call('POST', 'import/run', { token: p.token, mapping: p.mapping });
  ok(run.status === 200 && raw("SELECT location FROM spools WHERE material = 'PETG'") === 'Solo', `CSV import (${run.status})`);
  ok(raw('SELECT COUNT(*) FROM locations') === 1, 'no second place');
  const hot = (await call('POST', 'hotends', { name: 'Düse', location: 'SOLO' })).body;
  ok(raw(`SELECT location FROM hotends WHERE id = ${hot.id}`) === 'Solo', 'nozzle');
  const part = await call('POST', 'parts', { name: 'Magnet', location: 'SOLO' });
  ok(part.status < 300 && raw('SELECT location FROM parts') === 'Solo', `small part (${part.status})`);
  const empty = await call('POST', 'emptyspools', { manufacturer: 'Sunlu', name: 'Karton', location: 'SOLO' });
  ok(empty.status === 201 && raw('SELECT location FROM empty_spools') === 'Solo', 'empty spool');
  const acc = await call('POST', 'accessories', { description: 'Kleber', category: 'Zubehör', date: '2026-01-05', price: 3, qty: 1, location: 'SOLO' });
  ok(acc.status === 201 && raw('SELECT location FROM accessory_stock') === 'Solo', `accessory (${acc.status} ${JSON.stringify(acc.body).slice(0, 120)})`);

  // stored from earlier: shown and suggested under the name, the file stays as it is
  past(`UPDATE spools SET location = 'SOLO'; UPDATE hotends SET location = 'solo'; UPDATE parts SET location = 'SOLO';
    UPDATE empty_spools SET location = 'SOLO'; UPDATE accessory_stock SET location = 'SOLO'`);
  const spools = (await call('GET', 'spools')).body;
  ok(spools.every((s) => s.location === 'Solo') && (await call('GET', `spools/${api.id}`)).body.location === 'Solo', 'rolls show the name of the place');
  ok((await call('GET', 'hotends')).body[0].location === 'Solo', 'nozzle too');
  ok((await call('GET', 'parts')).body.items[0].location === 'Solo', 'small part too');
  ok((await call('GET', 'emptyspools')).body.items[0].location === 'Solo', 'empty spool too');
  const items = (await call('GET', 'accessories')).body;
  ok(JSON.stringify(items).includes('"Solo"') && !JSON.stringify(items).includes('"SOLO"'), 'accessory too');
  const places = (await call('GET', 'suggest')).body.location;
  ok(places.filter((n) => n.toLowerCase() === 'solo').join() === 'Solo', `one place to choose (${places})`);
  ok(raw(`SELECT location FROM spools WHERE id = ${api.id}`) === 'SOLO', 'reading changes nothing');

  // a new spelling of the place itself reaches everything
  await call('PUT', `locations/${solo.id}`, { name: 'SoLo' });
  ok(raw('SELECT name FROM locations') === 'SoLo' && raw(`SELECT location FROM spools WHERE id = ${api.id}`) === 'SoLo' && raw('SELECT location FROM parts') === 'SoLo',
    'renaming in upper and lower case only');

  past("UPDATE spools SET location = 'SOLO'");
  const other = (await call('POST', 'locations', { name: 'Regal' })).body;
  await call('DELETE', `locations/${solo.id}?to=${other.id}`);
  ok(raw("SELECT COUNT(*) FROM spools WHERE location = 'Regal'") === 2, 'deleting moves the rolls stored in another spelling');
} catch (e) { ok(false, e.stack); }
finally { if (process.exitCode) console.log(S.log().slice(-1500)); await S.stop(); }
