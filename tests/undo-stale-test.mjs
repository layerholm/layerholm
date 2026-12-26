// "Rückgängig" never overwrites what another device, the printer or the scale booked meanwhile (audit run 18, p18g M2): spools
// (one, several, slot changes), ticks in the queue, filament added to a print, a print brought back from the trash, the last import.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const server = await startServer({ keepData: true });
/** Requests that must succeed; `call` answers with status and body. */
const must = client(server.H, { strictMode: true }), call = must.plain;
await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomUUID() });
await setFeatures(must, { undo: true, sealed: true, queue: true, empty_spools: true });

/** A spool. @param {object} [more] @returns {Promise<any>} */
const add = (more) => must('POST', 'spools', { manufacturer: 'Prusament', material: 'PLA', color: 'Orange', weight_g: 1000, status: 'opened', remaining_g: 424, ...more });
/** @param {number} id */
const spool = (id) => must('GET', `spools/${id}`);
/** Another device books a print from this spool. @param {number} id @param {number} [grams] @returns {Promise<any>} */
const print = (id, grams = 100) => must('POST', 'prints', { name: 'Halter', items: [{ spool_id: id, grams }] });
/** A change as the app sends it for "Rückgängig". @param {number} id @param {object} body @returns {Promise<any[]>} */
const change = async (id, body) => (await must('PUT', `spools/${id}`, { ...body, _undo: true })).undo;
/** Tap "Rückgängig". @param {any[]} items @returns {Promise<any>} */
const undo = (items) => must('POST', 'spools/undo', { items });

/** A booking before the own change stays, one after it is not overwritten either. */
async function usedUp() {
  const s = await add();
  await print(s.id); // the window of this device still shows 424 g
  const done = await undo(await change(s.id, { status: 'empty' }));
  const now = await spool(s.id);
  ok(done.restored === 1 && now.status === 'opened' && now.remaining_g === 324, `booking before the change stays: ${now.status} ${now.remaining_g} g`);
  const t = await add({ status: 'new', remaining_g: null });
  const opened = await change(t.id, { status: 'opened' });
  await print(t.id);
  const kept = await undo(opened);
  // the step back would make it new again although the printer used it
  ok(kept.restored === 0 && kept.kept[0]?.why === 'changed' && (await spool(t.id)).status === 'opened', `print after "Angebrochen" stays: ${JSON.stringify(kept)}`);
}

/** A print on the emptied spool changes no remainder and still blocks the step back. */
async function printedWhileEmpty() {
  const s = await add();
  const emptied = await change(s.id, { status: 'empty' });
  await print(s.id);
  const done = await undo(emptied), now = await spool(s.id);
  ok(done.restored === 0 && now.status === 'empty' && now.remaining_g === 0, `print on the used-up spool: stays used up (${now.status})`);
}

/** Several spools at once, one of them changed; fields the booking did not touch come back. */
async function several() {
  const a = await add(), b = await add(), c = await add({ location: 'Regal' });
  const bulk = await must('POST', 'spools/bulk', { items: [a, b].map((s) => ({ id: s.id, body: { status: 'empty', _undo: true } })) });
  await must('PUT', `spools/${b.id}`, { status: 'opened', remaining_g: 50 }); // weighed elsewhere
  const done = await undo(bulk.flatMap((row) => row.undo));
  ok(done.restored === 1 && done.kept.length === 1, `one of two comes back: ${JSON.stringify(done)}`);
  ok((await spool(a.id)).remaining_g === 424 && (await spool(b.id)).remaining_g === 50, 'the untouched one is restored, the weighed one keeps its value');
  const moved = await change(c.id, { location: 'Keller' }), dried = await change(c.id, { dried_at: '2026-12-20' });
  await print(c.id);
  await undo([...moved, ...dried]);
  const now = await spool(c.id);
  ok(now.location === 'Regal' && !now.dried_at && now.remaining_g === 324, `place and drying date come back, the print stays: ${now.location} ${now.remaining_g}`);
}

/** "Zurückholen" on a list that is out of date is refused. */
async function takeBack() {
  const s = await add();
  await change(s.id, { status: 'empty' });
  await must('PUT', `spools/${s.id}`, { status: 'opened', remaining_g: 70 });
  const answer = await call('PUT', `spools/${s.id}`, { status: 'opened', remaining_g: 424, _if_status: 'empty' });
  ok(answer.status === 409 && (await spool(s.id)).remaining_g === 70, `stale "Zurückholen": ${answer.status} ${answer.body.error}`);
}

/** Slots: load a sealed spool, take it back; with another spool put there meanwhile it stays. */
async function slots() {
  const unit = await must('POST', 'ams_units', { name: 'AMS', type: 'ams', slots: 4 });
  const old = await add(), fresh = await add({ status: 'new', remaining_g: null, sealed: 1, location: 'Regal' });
  await must('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: old.id });
  /** Put the sealed spool in and use up the old one. */
  const swap = () => must('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: fresh.id, old_action: 'empty', _undo: true });
  let done = await undo((await swap()).undo);
  const [o, f] = [await spool(old.id), await spool(fresh.id)];
  ok(done.restored === 2 && o.ams_slot === 1 && o.remaining_g === 424 && f.sealed === 1 && !f.ams_unit_id && f.location === 'Regal',
    `load undone: old back in the slot, new one sealed on the shelf ${JSON.stringify(done)} ${o.ams_slot} ${f.sealed} ${f.location}`);
  const loaded = await swap(), third = await add();
  await must('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: third.id, old_action: 'stock' });
  done = await undo(loaded.undo);
  ok((await spool(third.id)).ams_slot === 1 && !(await spool(old.id)).ams_unit_id, `the spool put in meanwhile stays in the slot ${JSON.stringify(done)}`);
  ok(done.kept.some((k) => k.why === 'slot' || k.why === 'changed'), 'and the notice says what stays');
}

/** "Umlegen" and back; printed from the moved spool: it stays. */
async function relocation() {
  const unit = await must('POST', 'ams_units', { name: 'B', type: 'ams', slots: 4 });
  const a = await add({ location: 'Regal' }), b = await add({ location: 'Kiste' });
  await must('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: a.id });
  await must('POST', 'ams/load', { unit_id: unit.id, slot: 2, spool_id: b.id });
  /** Move b into the slot of a. */
  const move = () => must('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: b.id, old_action: 'stock', _undo: true });
  await undo((await move()).undo);
  const [x, y] = [await spool(a.id), await spool(b.id)];
  ok(x.ams_slot === 1 && y.ams_slot === 2 && x.prev_location === 'Regal' && y.prev_location === 'Kiste', `both back: ${x.ams_slot} ${y.ams_slot}`);
  const moved = await move();
  await print(b.id);
  await undo(moved.undo);
  ok((await spool(b.id)).ams_slot === 1 && (await spool(b.id)).remaining_g === 324, 'printed from the moved spool: it stays where it printed');
}

/** A tick is taken back only while the entry is open. */
async function queueTick() {
  const project = await must('POST', 'projects', { name: 'P' });
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'));
  const id = Number(db.prepare("INSERT INTO planned_prints (project_id, name, qty, created_at) VALUES (?, 'x', 2, '2026-12-25')").run(project.id).lastInsertRowid);
  db.close();
  await must('PUT', `planned/${id}`, { tick: 1 });
  await must('PUT', `planned/${id}`, { done: true }); // the printer finished the last copy
  const answer = await call('PUT', `planned/${id}`, { tick: -1 });
  ok(answer.status === 409, `tick on a finished entry: ${answer.status} ${answer.body.error || ''}`);
}

/** "Rückgängig" after filament added to a print. */
async function addedFilament() {
  const a = await add(), b = await add(), c = await add();
  const p = await print(a.id);
  const id = p.id ?? p.print_id;
  for (const s of [b, c]) await must('PUT', `prints/${id}`, { items: [{ spool_id: s.id, grams: 10 }] });
  await must('PUT', `spools/${b.id}`, { remaining_g: 200 }); // weighed
  const weighed = await call('PUT', `prints/${id}`, { items: [{ spool_id: b.id, remove: true, added_g: 10 }] });
  ok(weighed.status === 409 && (await spool(b.id)).remaining_g === 200, `weighed since: ${weighed.status}`);
  const item = (await must('GET', 'prints')).find((x) => x.id === id).items.find((x) => x.spool_id === c.id);
  await must('PUT', `prints/${id}`, { items: [{ id: item.id, spool_id: c.id, grams: 30 }] }); // corrected elsewhere
  const changed = await call('PUT', `prints/${id}`, { items: [{ spool_id: c.id, remove: true, added_g: 10 }] });
  ok(changed.status === 409 && (await spool(c.id)).remaining_g === 394, `grams changed since: ${changed.status}`);
}

/** A print brought back from the trash charges nothing on top of a weighing done meanwhile. */
async function trashedPrint() {
  const s = await add();
  const p = await print(s.id);
  const gone = await must('DELETE', `prints/${p.id ?? p.print_id}?restore=1`);
  await must('PUT', `spools/${s.id}`, { remaining_g: 250 }); // the scale
  await must('POST', `trash/${gone.trash_id}/restore`);
  ok((await spool(s.id)).remaining_g === 250, `weighed value stays after "Zurückholen": ${(await spool(s.id)).remaining_g} g`);
}

/** Undoing the import keeps what was changed since. */
async function imported() {
  const csv = 'Hersteller;Material;Farbe\nImp;PLA;Rot\nImp;PLA;Blau\n';
  const preview = (await call('POST', 'import/file?name=a.csv', Buffer.from(csv), 'a', 'text/csv')).body;
  await must('POST', 'import/run', { token: preview.token, mapping: preview.mapping, kind: 'spools' });
  const rows = (await must('GET', 'spools')).filter((x) => x.manufacturer === 'Imp');
  await must('PUT', `spools/${rows[0].id}`, { location: 'Werkbank' });
  const done = await must('POST', 'import/undo');
  ok(done.removed === 1 && done.kept === 1 && (await spool(rows[0].id)).location === 'Werkbank', `changed record stays: ${JSON.stringify(done)}`);
}

process.on('exit', () => { const t = server.log(); if (/Error/.test(t)) console.log(t.slice(-1500)); });
for (const step of [usedUp, printedWhileEmpty, several, takeBack, slots, relocation, queueTick, addedFilament, trashedPrint, imported]) {
  await step().catch((e) => ok(false, `${step.name}: ${e.message}`));
}
await server.stop();
process.exit(process.exitCode || 0);
