// "Rückgängig" puts things back as they were: state together with the slot, consumption in its month, the drying log, and it says what is
// missing (audit run 19, p19c M1, M4, N1, N4, N5).
import { ok } from './helpers.mjs';
import { trashServer } from './trash-helpers.mjs';

const world = await trashServer({ undo: true, sealed: true, empty_spools: true });
/** Requests of the server that runs now. @type {(...args: any[]) => Promise<any>} */
const must = (...args) => world.must(...args);
/** @type {(...args: any[]) => Promise<any>} */
const call = (...args) => world.call(...args);
/** A spool with 700 g left. @param {object} more */
const add = (more) => world.add({ remaining_g: 700, ...more });
/** The spool as the server has it. @param {number} id */
const spool = (id) => world.spool(id);
/** A change as the app sends it for "Rückgängig". @param {number} id @param {object} body @returns {Promise<any[]>} */
const change = async (id, body) => (await must('PUT', `spools/${id}`, { ...body, _undo: true })).undo;
/** Tap "Rückgängig". @param {any[]} items @returns {Promise<any>} */
const undo = (items) => must('POST', 'spools/undo', { items });
/** Run SQL on the server's database. @param {(db: any) => any} fn */
const inDb = (fn) => world.inDb(fn);
/** The usage log of a spool. @param {number} id */
const lines = (id) => inDb((db) => db.prepare('SELECT date, delta_g, source FROM usage_log WHERE spool_id = ? ORDER BY id').all(id));

/** "Angebrochen", into a slot, "Rückgängig": a new spool never lies in the printer. */
async function loadedSince() {
  const unit = await must('POST', 'ams_units', { name: 'AMS', type: 'ams', slots: 4 });
  for (const [name, more] of [['new', {}], ['shrink-wrapped', { sealed: 1 }]]) {
    const s = await add({ status: 'new', remaining_g: null, ...more });
    const items = name === 'new' ? await change(s.id, { status: 'opened' })
      : (await must('POST', 'ams/load', { unit_id: unit.id, slot: 3, spool_id: s.id, _undo: true })).undo;
    await must('POST', 'ams/load', { unit_id: unit.id, slot: name === 'new' ? 1 : 4, spool_id: s.id });
    const before = await spool(s.id), done = await undo(items), now = await spool(s.id);
    ok(now.status === before.status && now.sealed === before.sealed && now.ams_slot === before.ams_slot && done.restored === 0 && done.kept[0]?.why === 'loaded',
      `${name} spool loaded since keeps its state: ${now.status} sealed=${now.sealed} ${JSON.stringify(done)}`);
  }
}

/** "Zurückholen" and "Rückgängig" leave the consumption in its month; a corrected remainder too. */
async function sameMonth() {
  const s = await add({ remaining_g: 300 });
  await change(s.id, { status: 'empty' });
  inDb((db) => {
    db.prepare("UPDATE usage_log SET date = '2026-11-10' WHERE spool_id = ?").run(s.id);
    db.prepare("UPDATE spools SET emptied_at = '2026-11-10' WHERE id = ?").run(s.id);
  });
  const was = JSON.stringify(lines(s.id));
  for (const [what, body] of [['Zurückholen', { status: 'opened', remaining_g: 300 }], ['correction up', { remaining_g: 100, status: 'opened' }]]) {
    const done = await undo(await change(s.id, body));
    ok(done.restored === 1 && JSON.stringify(lines(s.id)) === was, `${what} and "Rückgängig": ${JSON.stringify(lines(s.id))}`);
  }
}

/** "Als getrocknet markiert" and back: no drying stays in the log. */
async function dried() {
  const s = await add();
  /** Drying log entries of the spool. */
  const count = () => inDb((db) => db.prepare('SELECT COUNT(*) AS n FROM dry_log WHERE spool_id = ?').get(s.id).n);
  const items = await change(s.id, { dried_at: '2026-12-20' });
  ok(count() === 1, 'marked as dried: one entry');
  await undo(items);
  ok(count() === 0 && !(await spool(s.id)).dried_at, `"Rückgängig" removes the entry: ${count()}`);
  await must('POST', 'drylog', { spool_id: s.id, date: '2026-12-01', hours: 6 });
  const again = await change(s.id, { dried_at: '2026-12-20' });
  await undo(again);
  ok(count() === 1 && (await spool(s.id)).dried_at === '2026-12-01', 'an older drying stays');
}

/** The unit is deleted before "Rückgängig": status and grams come back, the spool stays in stock. */
async function unitGone() {
  const unit = await must('POST', 'ams_units', { name: 'AMS 2', type: 'ams', slots: 4 });
  const s = await add({ location: 'Regal' });
  await must('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: s.id });
  const items = (await must('POST', 'ams/unload', { unit_id: unit.id, slot: 1, action: 'empty', _undo: true })).undo;
  await must('DELETE', `ams_units/${unit.id}`);
  const answer = await call('POST', 'spools/undo', { items }), now = await spool(s.id);
  ok(answer.status === 200 && now.status === 'opened' && now.remaining_g === 700 && !now.ams_unit_id && answer.body.kept[0]?.why === 'unit',
    `unit gone: ${answer.status} ${now.status} ${now.remaining_g} ${JSON.stringify(answer.body)}`);
}

/** The nozzle change after a restart says why there is no way back. */
async function restart() {
  const old = await must('POST', 'hotends', { name: 'Alt', size: 0.4, status: 'installed', tool_slot: 0 });
  const fresh = await must('POST', 'hotends', { name: 'Neu', size: 0.4 });
  const done = await must('POST', `hotends/${old.id}/swap`, { with: fresh.id, old_to: 'stock' });
  await must('POST', `hotends/${old.id}/swap-undo`, { token: done.token });
  const twice = await call('POST', `hotends/${old.id}/swap-undo`, { token: done.token });
  ok(twice.status === 409 && /schon zurückgenommen/.test(twice.body.error), `second tap: ${twice.body.error}`);
  const next = await must('POST', `hotends/${old.id}/swap`, { with: fresh.id, old_to: 'stock' });
  await world.restart();
  const after = await call('POST', `hotends/${old.id}/swap-undo`, { token: next.token });
  ok(after.status === 409 && /neu gestartet/.test(after.body.error) && !/Inzwischen/.test(after.body.error), `after a restart: ${after.body.error}`);
}

await loadedSince();
await sameMonth();
await dried();
await unitGone();
await restart();
await world.server.stop();
process.exit(process.exitCode || 0);
