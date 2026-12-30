// Changing a nozzle ("Düse wechseln", lib/printers/hotend-place.js) over the API: one transaction, 409 when something changed in between,
// undo, a second nozzle on a taken slot (edit, create, goods receipt), changer compartments, two printers, a nozzle without printer,
// view-only, and what follows from it: queue nozzle check, usage and costs per printer. No printer, no network.
// Run: node tests/nozzle-swap-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

// port 9: nothing listens, the printer of the queue check stays "not connected"
const S = await startServer({ env: { BAMBU_PLAIN: '9' } });
const call = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
let db;
/** One nozzle as the database has it. @param {number} id @returns {Record<string, any>} */
const row = (id) => db.prepare('SELECT * FROM hotends WHERE id = ?').get(id);
/** The place of a nozzle in short. @param {number} id @returns {string} */
const where = (id) => { const h = row(id); return JSON.stringify([h.status, h.printer_id, h.tool_slot, h.changer, h.slot_compartment, h.location, h.retired_at ? 'x' : null]); };
/** Everything about all nozzles, for "nothing changed". @returns {string} */
const everything = () => JSON.stringify(db.prepare('SELECT * FROM hotends ORDER BY id').all());
/** Create a nozzle. @param {Record<string, any>} h @returns {Promise<number>} */
const nozzle = async (h) => {
  const r = await call('POST', 'hotends', { name: 'Standard', size: 0.4, price: 10, purchase_date: '2026-12-01', ...h });
  if (r.status !== 201) throw new Error(`hotend: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.id;
};
/** Change nozzle `id`. @returns {Promise<any>} */
const swap = (id, body, who) => call('POST', `hotends/${id}/swap`, body, who);
/** What the window sends about the old one. @param {number} id @returns {Record<string, any>} */
const expectOf = (id) => { const h = row(id); return { printer_id: h.printer_id, tool_slot: h.tool_slot, changer: h.changer, slot_compartment: h.slot_compartment }; };

/** A second account, signed in as `who`. @param {string} name @param {string} userRole @param {string} who @returns {Promise<any>} */
const account = (name, userRole, who) => call('POST', 'users', { name, password: PW, role: userRole }).then(() => call('POST', 'auth/login', { name, password: PW }, who));

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await account('shop', 'workshop', 'w');
  await account('viewer', 'view', 'v');
  await setFeatures(call, { hotends: true, queue: true, printer_pick: true });
  db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const p1 = db.prepare('SELECT id FROM printers ORDER BY id').get().id;
  db.prepare("UPDATE printers SET model = 'H2C', name = 'One' WHERE id = ?").run(p1);
  const p2 = (await call('POST', 'printers', { name: 'Zwei' })).body.id;
  db.prepare("UPDATE printers SET model = 'H2D' WHERE id = ?").run(p2);

  // ---- swap ----
  const old = await nozzle({ status: 'installed', printer_id: p1, tool_slot: 0, location: 'Schublade' });
  const next = await nozzle({ status: 'stock', size: 0.6, price: 25, location: 'Regal' });
  const spare = await nozzle({ status: 'stock' });
  const before = everything();
  ok((await swap(old, { with: next, old_to: 'stock' }, 'v')).status === 403 && everything() === before, 'Nur ansehen darf nicht wechseln');
  ok((await swap(old, { with: next, old_to: 'nowhere' })).status === 400, 'unbekannte Antwort: 400');
  const stale = await swap(old, { with: next, old_to: 'stock', expect: { ...expectOf(old), tool_slot: 1 } });
  ok(stale.status === 409 && /sitzt nicht mehr an diesem Platz/.test(stale.body.error) && everything() === before, `alte nicht mehr dort: 409, nichts geändert (${stale.status})`);
  db.exec("CREATE TRIGGER boom BEFORE UPDATE ON hotends WHEN NEW.status = 'installed' BEGIN SELECT RAISE(ABORT, 'boom'); END");
  ok((await swap(old, { with: next, old_to: 'stock' })).status === 500 && everything() === before,
    'bricht der zweite Schritt ab, bleibt der erste nicht stehen (eine Transaktion)');
  db.exec('DROP TRIGGER boom');
  const done = await swap(old, { with: next, old_to: 'stock', old_location: 'Kiste', expect: expectOf(old) }, 'w');
  ok(done.status === 200 && where(next) === JSON.stringify(['installed', p1, 0, 0, null, 'Regal', null]), `neue sitzt am Platz der alten (${where(next)})`);
  ok(where(old) === JSON.stringify(['stock', p1, null, 0, null, 'Kiste', null]), `alte ist frei, im Lager am gewählten Ort, Drucker bleibt (${where(old)})`);
  const again = await swap(old, { with: next, old_to: 'stock', expect: done.body.old && expectOf(next) });
  ok(again.status === 409, `zweites Antippen mit dem alten Stand: 409 (${again.status})`);
  const gone = await swap(next, { with: next, old_to: 'stock' });
  ok(gone.status === 409 && /nicht mehr im Lager/.test(gone.body.error), 'neue nicht im Lager: 409');

  // ---- undo ----
  const after = everything();
  ok((await call('POST', `hotends/${old}/swap-undo`, { token: 'wrong' })).status === 409 && everything() === after, 'Rückgängig ohne gültige Kennung: 409');
  ok((await call('POST', `hotends/${old}/swap-undo`, { token: done.body.token })).status === 200 && everything() === before, 'Rückgängig stellt genau den Stand davor her');
  ok((await call('POST', `hotends/${old}/swap-undo`, { token: done.body.token })).status === 409, 'Rückgängig geht nur einmal');
  const second = await swap(old, { with: next, old_to: 'defective', expect: expectOf(old) });
  ok(where(old) === JSON.stringify(['defective', p1, null, 0, null, 'Schublade', 'x']), `Defekt: Datum, Drucker bleibt, Platz leer (${where(old)})`);
  await call('PUT', `hotends/${next}`, { location: 'woanders' });
  const changed = everything();
  const refused = await call('POST', `hotends/${old}/swap-undo`, { token: second.body.token });
  ok(refused.status === 409 && /Inzwischen wurde etwas geändert/.test(refused.body.error) && everything() === changed, 'nach einer Änderung lehnt Rückgängig ab');

  // ---- remove only, discarded ----
  const only = await swap(next, { old_to: 'discarded', expect: expectOf(next) });
  ok(only.status === 200 && only.body.fresh === null && row(next).status === 'retired', 'nur herausnehmen: Platz bleibt leer, ausgemustert');
  await call('POST', `hotends/${next}/swap-undo`, { token: only.body.token });
  const taken = await swap(next, { old_to: 'stock' });
  await nozzle({ status: 'installed', printer_id: p1, tool_slot: 0 });
  ok((await call('POST', `hotends/${next}/swap-undo`, { token: taken.body.token })).status === 409 && row(next).status === 'stock', 'Rückgängig auf einen belegten Platz: 409');
  db.prepare("DELETE FROM hotends").run();

  // ---- a taken slot, the other ways ----
  const a = await nozzle({ name: 'A', status: 'installed', printer_id: p1, tool_slot: 0, serial: 'ERFUNDENA' });
  const b = await nozzle({ name: 'B', status: 'stock' });
  const state = everything();
  const put = await call('PUT', `hotends/${b}`, { status: 'installed', printer_id: p1, tool_slot: 0 });
  ok(put.status === 409 && /Dort sitzt laut App schon „A · 0,4 mm · SN ERFUNDENA“\. Wohin damit\?/.test(put.body.error) && /occupant_to/.test(put.body.error)
    && put.body.occupied?.[0]?.id === a && put.body.occupied[0].printer_id === p1 && everything() === state,
    `Bearbeiten: 409 mit Klartext und Antwortfeld (${put.status} ${put.body.error})`);
  ok((await call('PUT', `hotends/${b}`, { status: 'installed', printer_id: p1, tool_slot: 0, occupant_to: 'bogus' })).status === 400
    && everything() === state, 'falsche Antwort: 400');
  const post = await call('POST', 'hotends', { name: 'C', status: 'installed', printer_id: p1, tool_slot: 0 });
  ok(post.status === 409 && everything() === state, `Neuanlage: 409 (${post.status})`);
  const receipts = db.prepare('SELECT COUNT(*) AS n FROM purchases').get().n;
  const item = { kind: 'hotend', name: 'Aus Beleg', size: 0.4, status: 'installed', printer_id: p1, tool_slot: 0, price: 5, qty: 1 };
  const receipt = await call('POST', 'receipt', { date: '2026-12-02', items: [item] });
  ok(receipt.status === 409 && everything() === state && db.prepare('SELECT COUNT(*) AS n FROM purchases').get().n === receipts,
    `Wareneingang: 409, nichts gebucht (${receipt.status})`);
  const two = await call('POST', 'receipt', { date: '2026-12-02', items: [{ ...item, printer_id: p2, qty: 2 }] });
  ok(two.status === 409 && everything() === state, `Wareneingang mit 2 Stück auf denselben Platz: 409 (${two.status})`);
  const viaPut = await call('PUT', `hotends/${b}`, { status: 'installed', printer_id: p1, tool_slot: 0, occupant_to: 'stock' });
  ok(viaPut.status === 200 && row(a).status === 'stock' && row(a).tool_slot === null && row(b).status === 'installed', 'mit Antwort: alte ins Lager, neue sitzt');
  const booked = await call('POST', 'receipt', { date: '2026-12-02', items: [{ ...item, occupant_to: 'discarded' }] });
  ok(booked.status === 201 && row(b).status === 'retired', `Wareneingang mit Antwort (${booked.status})`);
  db.prepare("DELETE FROM hotends").run();

  // ---- two printers, no fixed slot, no printer ----
  await nozzle({ status: 'installed', printer_id: p1, tool_slot: 0 });
  await nozzle({ status: 'installed', printer_id: p2, tool_slot: 0 });
  await nozzle({ status: 'installed', printer_id: p1 });
  await nozzle({ status: 'installed', printer_id: p1 });
  const free = await nozzle({ name: 'unassigned', status: 'installed', tool_slot: 0 });
  ok(true, 'zwei Drucker, „kein fester Platz“ und ohne Drucker bei zwei Druckern: keine Frage');
  db.prepare('UPDATE printers SET active = 0 WHERE id = ?').run(p2);
  const solo = await call('POST', 'hotends', { name: 'N', status: 'installed', printer_id: p1, tool_slot: 0 });
  ok(solo.status === 409 && solo.body.occupied.some((h) => h.id === free), `ein Drucker: die ohne Zuordnung zählt mit (${JSON.stringify(solo.body.occupied)})`);
  db.prepare('UPDATE printers SET active = 1 WHERE id = ?').run(p2);
  db.prepare("DELETE FROM hotends").run();

  // ---- H2C changer: only the same compartment counts ----
  const c1 = await nozzle({ name: 'Fach1', status: 'installed', printer_id: p1, tool_slot: 1, changer: true, slot_compartment: 1 });
  await nozzle({ name: 'Fach2', status: 'installed', printer_id: p1, tool_slot: 1, changer: true, slot_compartment: 2 });
  await nozzle({ name: 'NoComp', status: 'installed', printer_id: p1, tool_slot: 1, changer: true });
  await nozzle({ name: 'Kopf', status: 'installed', printer_id: p1, tool_slot: 1 });
  ok(true, 'H2C: verschiedene Fächer und ohne Fach-Angabe: keine Frage');
  const same = await call('POST', 'hotends', { name: 'N', status: 'installed', printer_id: p1, tool_slot: 1, changer: true, slot_compartment: 2 });
  ok(same.status === 409 && same.body.occupied.length === 1 && same.body.occupied[0].name === 'Fach2',
    `gleiches Fach: 409 nur für dieses (${JSON.stringify(same.body.occupied)})`);
  const inComp = await nozzle({ name: 'Lager', status: 'stock' });
  const changerSwap = await swap(c1, { with: inComp, old_to: 'stock', expect: expectOf(c1) });
  ok(changerSwap.status === 200 && where(inComp) === JSON.stringify(['installed', p1, 1, 1, 1, null, null]), `Wechsler und Fach gehen mit (${where(inComp)})`);
  db.prepare("DELETE FROM hotends").run();

  // ---- double occupancy that is already there: shown, not changed, solvable ----
  const d1 = await nozzle({ name: 'D1', status: 'installed', printer_id: p1, tool_slot: 0 });
  const d2 = await nozzle({ name: 'D2', status: 'installed', printer_id: p2, tool_slot: 0 });
  db.prepare('UPDATE hotends SET printer_id = ? WHERE id = ?').run(p1, d2);
  const doubles = await call('GET', 'hotends/doubles', undefined, 'v');
  ok(doubles.status === 200 && JSON.stringify(doubles.body) === JSON.stringify([[d1, d2]]), `Doppelbelegung gemeldet, auch an Nur ansehen (${JSON.stringify(doubles.body)})`);
  ok((await call('PUT', `hotends/${d1}`, { notes: 'x' })).status === 200 && row(d2).status === 'installed', 'Notiz ändern fragt nicht und ändert nichts');
  ok((await swap(d2, { old_to: 'stock' })).status === 200 && (await call('GET', 'hotends/doubles')).body.length === 0 && row(d1).status === 'installed',
    'lösbar mit denselben Antworten');
  db.prepare("DELETE FROM hotends").run();

  // ---- what follows: queue nozzle check, usage, costs per printer ----
  const u1 = await nozzle({ name: 'Alt', status: 'installed', printer_id: p1, tool_slot: 0, price: 11 });
  const u2 = await nozzle({ name: 'Neu', status: 'stock', size: 0.6, price: 23 });
  db.prepare("INSERT INTO planned_prints (name, qty, created_at, filaments) VALUES ('Q', 1, datetime('now'), ?)")
    .run(JSON.stringify([{ type: 'PLA', used_g: 5, nozzle_diameter: 0.6 }]));
  await call('PUT', 'printer/config', { id: p1, enabled: true, iface: 'bambu', ip: '127.0.0.1', serial: '01P00A000000999', code: 'c0ffee12', model: 'H2C' });
  /** Short call for "fit". */
  const fit = async () => (await call('GET', 'queue/fit')).body[0].printers.find((p) => p.id === p1).nozzle;
  /** Short call for "print". */
  const print = (name, ids) => call('POST', 'prints', { name, duration_s: 3600, printer_id: p1, hotend_ids: ids, items: [] });
  /** Short call for "usage". */
  const usage = async () => (await call('GET', 'usagestats')).body.hotends;
  /** Short call for "costs". */
  const costs = async () => JSON.stringify((await call('GET', 'insights')).body.by_printer.printers.find((p) => p.id === p1));
  ok((await fit()).ok === false, `vor dem Wechsel passt die 0,6-Datei nicht (${JSON.stringify(await fit())})`);
  ok((await print('before', [u1])).status === 201, 'Druck mit der alten gebucht');
  const costBefore = await costs();
  await swap(u1, { with: u2, old_to: 'stock', expect: expectOf(u1) });
  ok((await fit()).ok === true && JSON.stringify((await fit()).have) === '[0.6]', `Warteschlange nimmt die neue Düse (${JSON.stringify(await fit())})`);
  await print('after', [u2]);
  const u = await usage();
  ok(u[u1]?.prints === 1 && u[u2]?.prints === 1 && u[u1].hours === 1 && u[u2].hours === 1, `Nutzung je Düse stimmt (${JSON.stringify(u)})`);
  ok(JSON.stringify((await call('GET', 'prints')).body.find((x) => x.name === 'before').hotend_ids) === JSON.stringify([u1]), 'gebuchte Drucke behalten ihre Düse');
  const costAfter = await costs();
  // the old one goes into stock and stays assigned: what was bought for the printer counts in its costs, as a spare assigned by hand does
  /** Ids and prices of the nozzles in a printer's costs. */
  const hotendsOf = (json) => JSON.parse(json).items.filter((i) => i.kind === 'hotend').map((i) => [i.id, i.price]);
  ok(JSON.stringify(hotendsOf(costBefore)) === JSON.stringify([[u1, 11]]) && JSON.stringify(hotendsOf(costAfter)) === JSON.stringify([[u2, 23], [u1, 11]]),
    `Kosten je Drucker: vorher die alte, danach beide (${JSON.stringify([hotendsOf(costBefore), hotendsOf(costAfter)])})`);
} catch (e) {
  ok(false, `Abbruch: ${e.message}`);
} finally {
  db?.close();
  await S.stop();
}
