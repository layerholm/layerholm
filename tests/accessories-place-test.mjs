// Storage location type "Accessories and spare parts" (only_accessories): takes no filament, appears in no filament selection,
// but takes nozzles and small parts. Control: ordinary locations and spools behave as before.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
let db;
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const panda = (await call('POST', 'locations', { name: 'Panda-Station', capacity: 4 })).body;
  ok(panda.only_accessories === 0, 'gewöhnlicher Ort: only_accessories 0 (wie bisher)');
  const sch = await call('POST', 'locations', { name: 'Drawer Panda Station', parent_id: panda.id, only_accessories: true });
  ok(sch.status === 201 && sch.body.only_accessories === 1 && sch.body.parent_id === panda.id, `Zubehör-Ort in einem Filament-Ort angelegt (${sch.status})`);
  /** Spool with default values. @param {object} extra @returns {object} */
  const spool = (extra) => ({ manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', weight_g: 1000, status: 'new', ...extra });

  // spools: no accessories location
  const a = await call('POST', 'spools', spool({ location: 'Drawer Panda Station' }));
  ok(a.status === 400 && /Zubehör und Ersatzteile/.test(a.body.error || ''), `Rolle neu in Zubehör-Ort → 400 mit Hinweis (${a.status})`);
  ok((await call('POST', 'spools', spool({ location: 'drawer panda station' }))).status === 400, 'auch in anderer Schreibweise → 400');
  const r = await call('POST', 'spools', spool({ location: 'Panda-Station' }));
  ok(r.status === 201 && r.body.location === 'Panda-Station', 'Gegenprobe: Rolle in gewöhnlichem Ort geht');
  const move = await call('PUT', `spools/${r.body.id}`, { location: 'Drawer Panda Station' });
  ok(move.status === 400 && (await call('GET', `spools/${r.body.id}`)).body.location === 'Panda-Station', 'Rolle umlagern in Zubehör-Ort → 400, bleibt wo sie ist');
  ok((await call('PUT', `spools/${r.body.id}`, { location: '' })).status === 200, 'Gegenprobe: Lagerort leeren geht');

  // safety net in the database (import, scanner …): the location stays empty, nothing aborts
  db.prepare("INSERT INTO spools (manufacturer, material, location) VALUES ('X', 'PLA', 'Drawer Panda Station')").run();
  const raw = db.prepare("SELECT location FROM spools WHERE manufacturer = 'X'").get();
  ok(raw.location === null, 'am Prüfer vorbei eingefügt: Lagerort wird leer');
  db.prepare("UPDATE spools SET location = 'Drawer Panda Station' WHERE manufacturer = 'X'").run();
  ok(db.prepare("SELECT location FROM spools WHERE manufacturer = 'X'").get().location === null, 'am Prüfer vorbei geändert: Lagerort wird leer');
  db.prepare("UPDATE spools SET location = 'Panda-Station' WHERE manufacturer = 'X'").run();
  ok(db.prepare("SELECT location FROM spools WHERE manufacturer = 'X'").get().location === 'Panda-Station', 'Gegenprobe: gewöhnlicher Ort bleibt');

  // suggestion lists
  const sug = (await call('GET', 'suggest')).body;
  ok(!sug.location.includes('Drawer Panda Station') && sug.location.includes('Panda-Station'), 'Filament-Auswahl (suggest.location) ohne Zubehör-Ort');
  ok(sug.accessory_location.length === 1 && sug.accessory_location[0] === 'Drawer Panda Station', 'suggest.accessory_location nennt ihn');

  // nozzles and small parts may go there
  const d = await call('POST', 'hotends', { name: 'Düse 0.4 HS', location: 'Drawer Panda Station' });
  ok(d.status === 201 && d.body.location === 'Drawer Panda Station', `Düse im Zubehör-Ort (${d.status})`);
  const p = await call('POST', 'parts', { name: 'Ersatz-Filter', stock: 2, location: 'Drawer Panda Station' });
  ok(p.status === 201 && p.body.location === 'Drawer Panda Station', `Kleinteil im Zubehör-Ort (${p.status})`);

  // kind rules
  const compartmentInAcc = await call('POST', 'locations', { name: 'Fach in Schublade', parent_id: sch.body.id });
  ok(compartmentInAcc.status === 400, `Filament-Ort in Zubehör-Ort → 400 (${compartmentInAcc.status})`);
  const accInAcc = await call('POST', 'locations', { name: 'Kasten in Schublade', parent_id: sch.body.id, only_accessories: true });
  ok(accInAcc.status === 201, 'Zubehör-Ort in Zubehör-Ort geht');
  const full = await call('PUT', `locations/${panda.id}`, { only_accessories: true });
  ok(full.status === 400, `Ort mit Rolle/Filament-Unterorten wird nicht zum Zubehör-Ort (${full.status}: ${full.body.error})`);
  const spoolIn = (await call('POST', 'spools', spool({ location: 'Panda-Station' }))).body;
  const regal = (await call('POST', 'locations', { name: 'Regal Z' })).body;
  const r2 = (await call('POST', 'spools', spool({ location: 'Regal Z' }))).body;
  const withSpool = await call('PUT', `locations/${regal.id}`, { only_accessories: true });
  ok(withSpool.status === 400 && /liegt noch 1 Rolle/.test(withSpool.body.error || ''), `Ort mit Rolle → Art ändern abgelehnt (${withSpool.body.error})`);
  await call('PUT', `spools/${r2.id}`, { location: '' });
  ok((await call('PUT', `locations/${regal.id}`, { only_accessories: true })).status === 200, 'ohne Rollen darf der Ort Zubehör-Ort werden');
  const back = await call('PUT', `locations/${regal.id}`, { only_accessories: false });
  ok(back.status === 200 && back.body.only_accessories === 0, 'und wieder Filament-Ort');
  const reinPut = await call('PUT', `locations/${sch.body.id}`, { parent_id: null, only_accessories: false });
  ok(reinPut.status === 200 && reinPut.body.only_accessories === 0, 'Zubehör-Ort ohne Rollen darf Filament-Ort werden');
  ok((await call('PUT', `locations/${panda.id}`, { name: 'Panda Station neu' })).status === 200, 'Gegenprobe: gewöhnlicher Ort lässt sich umbenennen');
  ok(spoolIn.location === 'Panda-Station', 'Gegenprobe: Rolle blieb unverändert');
} finally { try { db.close(); } catch { /* does not matter */ } await S.stop(); }