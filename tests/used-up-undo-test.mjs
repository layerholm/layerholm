// Booking a spool out and back: the app's own question about the empty spool does not count it twice, and a spool that a
// stocktaking wrote off and that turns up again counts as no consumption. Taking back "used up" or a mistyped remainder takes
// the consumption back with it, but never a print. A slot that the AMS does not have is refused.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { consumptionCounts } from '../layerholm/lib/inventory/spool-booking.js';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const server = await startServer({ keepData: true });
const call = client(server.H);
/** Request that must succeed. @param {string} method @param {string} route @param {any} [body] @returns {Promise<any>} */
async function must(method, route, body) {
  const answer = await call(method, route, body);
  if (answer.status >= 400) throw new Error(`${method} ${route}: ${answer.status} ${JSON.stringify(answer.body)}`);
  return answer.body;
}
/** A full spool in the stock. @param {string} color @returns {Promise<any>} */
const add = (color) => must('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color, weight_g: 1000, price: 20, status: 'opened', remaining_g: 400 });

/** The app asks about the empty spool itself: nothing is put into the stock before the answer. @returns {Promise<void>} */
async function askedEmptySpool() {
  const variety = await must('POST', 'emptyspools', { manufacturer: 'Sunlu', name: 'Pappe', size_g: 1000, count: 0, auto_count: true });
  /** Empty spools of the variety. */
  const count = async () => (await must('GET', 'emptyspools')).items?.find((x) => x.id === variety.id)?.count;
  const asked = await add('Rot');
  await must('PUT', `spools/${asked.id}`, { status: 'empty', _empty_ask: true });
  ok(await count() === 0, `the app asks: the empty spool is not booked yet (${await count()})`);
  const silent = await add('Blau');
  await must('PUT', `spools/${silent.id}`, { status: 'empty' });
  ok(await count() === 1, `nobody asks: the empty spool is booked by itself (${await count()})`);
}

/** A stocktaking writes a spool off, later it turns up: no consumption stays behind. @returns {Promise<void>} */
async function foundAgain() {
  const lost = await add('Grau');
  await must('PUT', `spools/${lost.id}`, { status: 'empty', missing_at: new Date().toLocaleDateString('sv'), missing_prev: 'opened|400' });
  /** Consumption of the spool that the evaluations count. */
  const used = () => {
    const db = new DatabaseSync(path.join(server.data, 'layerholm.db'), { readOnly: true });
    const row = db.prepare(`SELECT COALESCE(SUM(delta_g), 0) AS g FROM usage_log WHERE spool_id = ? AND ${consumptionCounts()}`).get(lost.id);
    db.close();
    return row.g;
  };
  ok(used() === -400, `written off: the rest counts as used up (${used()})`);
  const back = await must('POST', 'stocktaking/restore', { id: lost.id });
  ok(back.status === 'opened' && back.remaining_g === 400 && used() === 0, `found again: in stock, no consumption (${back.status}, ${back.remaining_g}, ${used()})`);
}

/** Consumption of a spool that the evaluations count, in grams as a positive number. @param {number} id @returns {number} */
function consumed(id) {
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'), { readOnly: true });
  const row = db.prepare(`SELECT COALESCE(SUM(delta_g), 0) AS g FROM usage_log WHERE spool_id = ? AND ${consumptionCounts()}`).get(id);
  db.close();
  return 0 - row.g;
}
/** The fields that "undo" in the stock list writes back (public/stock-basics.js). */
const UNDO_FIELDS = ['status', 'opened_at', 'emptied_at', 'remaining_g', 'location'];
/** The old values of a spool as "undo" sends them. @param {any} spool @returns {any} */
const oldValues = (spool) => Object.fromEntries(UNDO_FIELDS.map((f) => [f, spool[f] ?? null]));
/** A spool as the app lists it. @param {number} id @returns {Promise<any>} */
const listed = async (id) => (await must('GET', 'spools')).find((s) => s.id === id);

/** "Used up" and back, on every way: spool and consumption as before. @returns {Promise<void>} */
async function usedUpTakenBack() {
  const ways = {
    'undo': (before) => must('PUT', `spools/${before.id}`, oldValues(before)),
    'undo of a bulk action': (before) => must('POST', 'spools/bulk', { items: [{ id: before.id, body: oldValues(before) }] }),
    'status over edit or API': (before) => must('PUT', `spools/${before.id}`, { status: before.status, remaining_g: before.remaining_g }),
  };
  for (const [way, takeBack] of Object.entries(ways)) {
    const before = await listed((await add(way)).id);
    await must('PUT', `spools/${before.id}`, { status: 'empty' });
    ok(consumed(before.id) === 400, `${way}: used up counts the rest (${consumed(before.id)})`);
    await takeBack(before);
    const after = await listed(before.id);
    ok(after.remaining_g === 400 && after.status === 'opened' && consumed(before.id) === 0,
      `${way}: spool and consumption as before (${after.remaining_g}, ${consumed(before.id)})`);
  }
}

/** A full new spool: used up and back to new over the edit form. @returns {Promise<void>} */
async function fullSpoolTakenBack() {
  const made = await must('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Blau', weight_g: 250, price: 5 });
  await must('PUT', `spools/${made.id}`, { status: 'empty' });
  await must('PUT', `spools/${made.id}`, { status: 'new' });
  ok(consumed(made.id) === 0, `full spool back to new: no consumption (${consumed(made.id)})`);
}

/** The roll went to the trash in between: taking back still works. @returns {Promise<void>} */
async function takenBackAfterTrash() {
  const before = await listed((await add('Lila')).id);
  await must('PUT', `spools/${before.id}`, { status: 'empty' });
  const gone = await must('DELETE', `spools/${before.id}`);
  await must('POST', `trash/${gone.trash_id}/restore`);
  await must('PUT', `spools/${before.id}`, oldValues(before));
  ok(consumed(before.id) === 0, `from the trash and back: no consumption (${consumed(before.id)})`);
}

/** A mistyped remainder corrected upward lifts the hand entry before it, never a print. @returns {Promise<void>} */
async function mistypedRemainder() {
  const spool = await add('Weiss');
  await must('POST', 'prints', { name: 'Teil', duration_s: 60, items: [{ spool_id: spool.id, grams: 50 }] });
  await must('PUT', `spools/${spool.id}`, { remaining_g: 35 });
  await must('PUT', `spools/${spool.id}`, { remaining_g: 335 });
  ok(consumed(spool.id) === 65, `typo 35 instead of 335: print 50 g and 15 g by hand stay (${consumed(spool.id)})`);
  await must('PUT', `spools/${spool.id}`, { remaining_g: 800 });
  ok(consumed(spool.id) === 50, `more than the hand entry: the print stays, nothing turns negative (${consumed(spool.id)})`);
  for (const remaining of [797, 800]) await must('PUT', `spools/${spool.id}`, { remaining_g: remaining }); // scale noise, down and up again
  ok(consumed(spool.id) === 50, `scale noise leaves the print alone and adds nothing (${consumed(spool.id)})`);
  const usage = await must('GET', `spoolusage/${spool.id}`);
  ok(!usage.rows.some((r) => r.kind !== 'print' && !r.grams) && usage.last_weighed?.via === 'hand',
    `history without empty lines, weighing kept (${JSON.stringify(usage.rows.map((r) => r.grams))})`);
}

/** Opened without a known remainder: used up counts the nominal weight minus what was booked, once; taking back removes it (p16a). @returns {Promise<void>} */
async function unknownRemainder() {
  const made = await must('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Braun hell', weight_g: 1000, price: 20, status: 'opened' });
  await must('POST', 'prints', { name: 'Teil', duration_s: 60, items: [{ spool_id: made.id, grams: 120 }] });
  const before = await listed(made.id);
  await must('PUT', `spools/${made.id}`, { status: 'empty' });
  ok(consumed(made.id) === 1000, `unknown remainder used up: 120 g printed and 880 g more (${consumed(made.id)})`);
  await must('PUT', `spools/${made.id}`, oldValues(before));
  ok(consumed(made.id) === 120, `undone: only the print counts (${consumed(made.id)})`);
  await must('PUT', `spools/${made.id}`, { status: 'empty' });
  await must('PUT', `spools/${made.id}`, { status: 'opened', remaining_g: 300 });
  ok(consumed(made.id) === 700, `taken back with a weighed remainder: nominal weight minus 300 g (${consumed(made.id)})`);
}

/** Slots count from 1 to the size of the unit. @returns {Promise<void>} */
async function slotOutside() {
  const unit = await must('POST', 'ams_units', { name: 'AMS', slots: 4 });
  const spool = await add('Gelb');
  for (const slot of [0, 5]) {
    const answer = await call('POST', 'ams/load', { unit_id: unit.id, slot, spool_id: spool.id });
    ok(answer.status === 400, `slot ${slot} does not exist (${answer.status})`);
  }
  await must('PUT', `spools/${spool.id}`, { status: 'empty' });
  const gone = await call('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: spool.id });
  ok(gone.status === 400, `an emptied spool goes into no slot (${gone.status})`);
}

/** A print emptied a spool; deleting it revived the spool, it went into the AMS, then the print came back. @returns {Promise<void>} */
async function emptyAgainLeavesTheSlot() {
  const unit = await must('POST', 'ams_units', { name: 'AMS 2', slots: 4 });
  const spool = await add('Braun');
  await must('PUT', `spools/${spool.id}`, { remaining_g: 80 });
  const print = await must('POST', 'prints', { name: 'bis leer', duration_s: 60, items: [{ spool_id: spool.id, grams: 80 }] });
  await must('PUT', `spools/${spool.id}`, { status: 'empty' });
  const gone = await must('DELETE', `prints/${print.id}?restore=1`);
  await must('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: spool.id });
  await must('POST', `trash/${gone.trash_id}/restore`);
  const shown = (await must('GET', 'spools')).find((s) => s.id === spool.id);
  ok(shown.status === 'empty' && shown.ams_slot === null && shown.ams_unit_id === null, `empty again: out of the slot (${shown.status}, ${shown.ams_slot})`);
}

try {
  await must('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { empty_spools: true });
  await askedEmptySpool();
  await foundAgain();
  await usedUpTakenBack();
  await fullSpoolTakenBack();
  await takenBackAfterTrash();
  await mistypedRemainder();
  await unknownRemainder();
  await slotOutside();
  await emptyAgainLeavesTheSlot();
} catch (e) {
  ok(false, String(e.stack || e));
} finally {
  await server.stop();
}
