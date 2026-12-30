// Order of the storage locations: by name until someone sorts by hand (POST locations/order), also for new, imported and restored places
// and for data of an older version. Rights like editing a location, places deleted or created meanwhile, sorting does not count as a change
// for „undo import“. Plus the status rules as they are stored.
import './offline.mjs';
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

let S = await startServer({ keepData: true });
const call = client(S.H), data = S.data;
const PW = crypto.randomBytes(9).toString('hex');
/** Names in the order the server lists them. @returns {Promise<string>} */
const order = async () => (await call('GET', 'locations')).body.map((l) => l.name).join();
/** Create a location. @param {Record<string, any>} body @returns {Promise<any>} */
const make = async (body) => (await call('POST', 'locations', body)).body;
/** Save an own order. @param {number[]} ids @param {string} [who] @returns {Promise<any>} */
const arrange = (ids, who) => call('POST', 'locations/order', { ids }, who);
/** Back to the order by name. @returns {Promise<any>} */
const byName = () => call('POST', 'locations/order', { by_name: true });

/** Owner, a viewer (v) and a workshop account (w). */
async function accounts() {
  await call('POST', 'auth/setup', { name: 'inhaber', password: PW });
  for (const [role, who] of [['view', 'v'], ['workshop', 'w']]) {
    await call('POST', 'users', { name: `${role}-user`, password: PW, role });
    await call('POST', 'auth/login', { name: `${role}-user`, password: PW }, who);
  }
  await setFeatures(call, { humidity: true });
}

/** Every reader of the list. @param {string} expected names joined @param {string} label */
async function everyReader(expected, label) {
  const table = await order();
  const suggest = (await call('GET', 'suggest')).body.location.join();
  const humidity = (await call('GET', 'humidity')).body.locations.map((l) => l.name).join();
  ok(table === expected && suggest === expected && humidity === expected, `${label}: Liste ${table} · Vorschläge ${suggest} · Luftfeuchte ${humidity}`);
}

/** Nobody has sorted: by name, whatever order the places were created in, also in data of an older version. @returns {Promise<any[]>} */
async function alphabetical() {
  const made = [await make({ name: 'Fach 10' }), await make({ name: 'Fach 2' }), await make({ name: 'Box' })];
  await everyReader('Box,Fach 2,Fach 10', 'Ohne eigene Reihenfolge nach Name');
  await S.stop();
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  if (db.prepare("SELECT 1 FROM pragma_table_info('locations') WHERE name = 'position'").get()) db.exec('ALTER TABLE locations DROP COLUMN position');
  db.close();
  S = await S.restartServer();
  await everyReader('Box,Fach 2,Fach 10', 'Datenbestand vom alten Stand (Anlege-Werte in sort)');
  return made;
}

/** The own order and who may set it. @param {any[]} places a, b, c as created */
async function ownOrder([a, b, c]) {
  const saved = await arrange([c.id, a.id, b.id], 'w');
  ok(saved.status === 200, `Werkstatt sortiert wie beim Bearbeiten: ${saved.status}`);
  await everyReader('Box,Fach 10,Fach 2', 'Eigene Reihenfolge');
  ok((await arrange([a.id], 'v')).status === 403, '„Nur ansehen“ sortiert nicht');
  ok((await arrange([a.id], 'x')).status === 401, 'Ohne Anmeldung 401');
  for (const body of [{}, { ids: 'alle' }, { ids: [a.id, 'x'] }, { ids: [1.5] }, { by_name: 'yes' }]) {
    ok((await call('POST', 'locations/order', body)).status === 400, `Unlesbare Liste abgelehnt: ${JSON.stringify(body)}`);
  }
  ok(await order() === 'Box,Fach 10,Fach 2', 'Abgelehnte Aufrufe ändern nichts');
}

/** Meanwhile one place was deleted and one created: the list of the other device names the deleted one and not the new one. @param {any[]} places */
async function meanwhile([a, b, c]) {
  await call('DELETE', `locations/${a.id}`);
  await make({ name: 'Neu' });
  const late = await arrange([b.id, a.id, c.id, b.id]);
  ok(late.status === 200 && await order() === 'Fach 2,Box,Neu', `Gelöschtes übergangen, Neues ans Ende: ${await order()}`);
  await make({ name: 'Alt' });
  ok(await order() === 'Fach 2,Box,Neu,Alt', `Danach Angelegtes steht hinten: ${await order()}`);
}

/** „Nach Name sortieren“ ends the own order: new places find their spot again, and a place from the bin brings no old position. */
async function backToNames() {
  const kept = (await call('GET', 'locations')).body.find((l) => l.name === 'Box');
  await call('DELETE', `locations/${kept.id}`);
  ok((await byName()).status === 200, 'Zurück zur Reihenfolge nach Name');
  await make({ name: 'Ablage' });
  ok(await order() === 'Ablage,Alt,Fach 2,Neu', `Neues ordnet sich wieder ein: ${await order()}`);
  const bin = (await call('GET', 'trash')).body.find((t) => /Box/.test(JSON.stringify(t)));
  await call('POST', `trash/${bin.id}/restore`);
  ok(await order() === 'Ablage,Alt,Box,Fach 2,Neu', `Aus dem Papierkorb an seinem Platz nach Name: ${await order()}`);
}

/** Status rules: comma list, fixed order, unknown values dropped, old single values untouched. */
async function statusRules() {
  const rule = await make({ name: 'Regal neu', only_status: 'refill_new,quatsch, new' });
  ok(rule.only_status === 'new,refill_new', `Neu angelegt: ${rule.only_status}`);
  const changed = (await call('PUT', `locations/${rule.id}`, { only_status: 'sample' })).body;
  ok(changed.only_status === 'sample', `Einzelwert bleibt: ${changed.only_status}`);
  const cleared = (await call('PUT', `locations/${rule.id}`, { only_status: 'nix' })).body;
  ok(!cleared.only_status, `Nur Unbekanntes = keine Regel: ${JSON.stringify(cleared.only_status)}`);
  const untouched = (await call('PUT', `locations/${rule.id}`, { capacity: 3 })).body;
  ok(untouched.capacity === 3, 'Ändern ohne das Feld geht weiter');
}

/** Imported places are listed by name, and putting the list in another order is no change to them: „undo import“ removes them. */
async function importUndo() {
  const csv = Buffer.from('Hersteller;Material;Farbe;Lagerort\nMarke;PLA;Rot;Aus Import\n');
  const file = (await call('POST', 'import/file?name=a.csv&kind=spools', csv, 'a', 'application/octet-stream')).body;
  await call('POST', 'import/run', { token: file.token, mapping: file.mapping });
  ok((await order()).startsWith('Ablage,Alt,Aus Import,Box'), `Importiertes steht nach Name: ${await order()}`);
  await arrange((await call('GET', 'locations')).body.map((l) => l.id).reverse());
  await call('POST', 'import/undo');
  ok(!(await order()).includes('Aus Import'), `Rückgängig nimmt ihn auch nach dem Sortieren mit: ${await order()}`);
}

try {
  await accounts();
  const places = await alphabetical();
  await ownOrder(places);
  await meanwhile(places);
  await backToNames();
  await statusRules();
  await importUndo();
} finally {
  await S.stop();
}
