// Renaming a storage location takes every copy of its name along: rolls (also the place they came from), history, drafts, the recycle
// bin and the states an "undo" holds. The last check searches every column of the database, so a new copy of the name cannot slip through.
// Run: node tests/location-rename-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
const OLD = 'Box Alt', NEW = 'Box Neu';
let db;
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { undo: true, empty_spools: true, ams: true, humidity: true });
  db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  /** Create a record, a refusal stops the test. */
  const make = async (p, b) => { const r = await call('POST', p, b); if (r.status >= 400) throw new Error(`${p}: ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
  /** The spool as the app answers it. */
  const spool = async (id) => (await call('GET', `spools/${id}`)).body;
  const box = await make('locations', { name: OLD });
  await make('locations', { name: 'Regal' });
  /** A spool in the place. */
  const newSpool = (color) => make('spools', { manufacturer: 'M', material: 'PLA', color, weight_g: 1000, status: 'opened', remaining_g: 500, location: OLD });
  const inAms = await newSpool('Rot'), trashed = await newSpool('Blau'), moved = await newSpool('Grün');
  const unit = await make('ams_units', { name: 'AMS 1', type: 'AMS 2 Pro', slots: 4 });
  await make('ams/load', { unit_id: unit.id, slot: 1, spool_id: inAms.id });
  const hot = await make('hotends', { name: 'Düse', location: OLD });
  const part = await make('parts', { name: 'Magnet', stock: 3, location: OLD });
  await make('emptyspools', { manufacturer: 'M', name: 'Spule', size_g: 1000, count: 2, location: OLD });
  const accessory = await make('accessories', { description: 'Schraube', category: 'Zubehör', price: 2, date: '2026-12-01', location: OLD });
  await call('PUT', 'labels/map', { code: '1-01', location: OLD });
  await make('stocktaking', { location: OLD, expected: 1, found: 1, missing: 0, extra: 0 });
  db.prepare("INSERT INTO loc_sensors (location, entity, max_rh) VALUES (?, 'sensor.x', 50)").run(OLD);
  db.prepare("INSERT INTO loc_sensors (location, entity, max_rh) VALUES (?, 'sensor.old', 50)").run(NEW); // left over from an earlier place
  db.prepare("INSERT INTO humidity_log (location, ts, rh) VALUES (?, '2026-12-01T10:00:00Z', 40)").run(OLD);
  await make('incoming', { draft: { shop: 'S', items: [{ kind: 'spool', location: OLD, qty: 1 }, { kind: 'expense', location: '', stock: [{ qty: 1, location: OLD }] }] } });
  const gone = (await call('DELETE', `spools/${trashed.id}`)).body;
  // two undo tickets taken before the rename
  const ticket = (await call('PUT', `spools/${moved.id}`, { location: 'Regal', _undo: true })).body.undo;
  await make('hotends', { name: 'Neue Düse', location: 'Regal' });
  await call('PUT', `hotends/${hot.id}`, { status: 'installed', tool_slot: 0 });
  const swapped = (await call('POST', `hotends/${hot.id}/swap`, { old_to: 'stock', old_location: OLD })).body;
  await call('POST', `hotends/${hot.id}/swap-undo`, { token: swapped.token });
  const second = (await call('POST', `hotends/${hot.id}/swap`, { old_to: 'stock', old_location: OLD })).body;

  ok((await call('PUT', `locations/${box.id}`, { name: NEW })).status === 200, 'renamed');

  const left = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().flatMap(({ name }) => db.prepare(`SELECT * FROM "${name}"`).all()
    .filter((row) => Object.values(row).some((v) => typeof v === 'string' && v.includes(OLD)))
    .map(() => name)).filter((t) => !['app_log', 'usage_log', 'job_events', 'notify_queue'].includes(t));
  ok(left.length === 0, `keine Tabelle nennt mehr den alten Namen (${[...new Set(left)].join(', ')})`);
  ok(db.prepare("SELECT entity FROM loc_sensors WHERE location = ?").get(NEW).entity === 'sensor.x', 'der Sensor geht mit, der übrig gebliebene weicht');
  ok((await call('GET', 'stocktaking')).body.some((r) => r.location === NEW), 'Inventurhistorie: zuletzt geprüft bleibt');
  ok((await call('GET', `parts`)).body.items.find((p) => p.id === part.id).location === NEW && accessory.id > 0, 'Kleinteil mitgezogen');

  await make('ams/unload', { unit_id: unit.id, slot: 1, action: 'stock' });
  ok((await spool(inAms.id)).location === NEW, 'aus dem AMS genommen: die Rolle liegt in „Box Neu“');
  await make(`trash/${gone.trash_id}/restore`, {});
  ok((await spool(trashed.id)).location === NEW, 'aus dem Papierkorb geholt: liegt in „Box Neu“');
  const back = await make('spools/undo', { items: ticket });
  ok(back.restored === 1 && (await spool(moved.id)).location === NEW, `Rückgängig nach dem Umbenennen bringt die Rolle nach „Box Neu“ (${JSON.stringify(back)})`);
  const undone = await call('POST', `hotends/${hot.id}/swap-undo`, { token: second.token });
  ok(undone.status === 200 && db.prepare('SELECT status FROM hotends WHERE id = ?').get(hot.id).status === 'installed',
    `Düsenwechsel rückgängig nach dem Umbenennen (${undone.status})`);
} finally {
  db?.close();
  await S.stop();
}
