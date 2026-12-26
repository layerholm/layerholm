// A change that names only some details of a spool keeps it consistent: a remainder alone brings a used-up spool back exactly as
// "Zurückholen" does, "used up" with a remainder and an opened spool that shall be shrink-wrapped are refused.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const server = await startServer({ keepData: true }), call = client(server.H);
await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomUUID() });
await setFeatures(call, { empty_spools: true, sealed: true });

/** Request that must succeed. @param {string} method @param {string} route @param {any} [sent] @returns {Promise<any>} */
const must = async (method, route, sent) => {
  const { status, body } = await call(method, route, sent);
  if (status < 400) return body;
  throw new Error(`${route} (${method}) answered ${status}: ${body?.error}`);
};
/** Read from the database. @param {string} sql @param {...any} args @returns {any} */
function read(sql, ...args) {
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'), { readOnly: true });
  const row = db.prepare(sql).get(...args);
  db.close();
  return row;
}
/** A spool of this maker. @param {string} maker @param {object} [more] @returns {Promise<any>} */
const add = (maker, more) => must('POST', 'spools', { manufacturer: maker, material: 'PLA', weight_g: 1000, price: 20, status: 'opened', remaining_g: 400, ...more });
/** @param {number} id */
const spool = async (id) => (await must('GET', `spools/${id}`));
/** The refusal of a change: status and sentence. @param {string} method @param {string} route @param {any} body @param {RegExp} sentence @param {string} label */
async function refused(method, route, body, sentence, label) {
  const answer = await call(method, route, body);
  ok(answer.status === 400 && sentence.test(answer.body.error), `${label}: ${answer.status} ${answer.body.error || ''}`);
}
const NO_REST = /verbrauchte Rolle hat keinen Rest/, NO_WRAP = /angebrochen und kann nicht eingeschweißt sein/;

/** A used-up spool whose empty spool is booked. @param {string} maker @returns {Promise<{ id: number, reels: () => Promise<number> }>} */
async function usedUp(maker) {
  const variety = await must('POST', 'emptyspools', { manufacturer: maker, name: 'Pappe', size_g: 1000, count: 0, auto_count: true });
  const { id } = await add(maker);
  await must('PUT', `spools/${id}`, { status: 'empty' });
  return { id, reels: async () => (await must('GET', 'emptyspools')).items.find((x) => x.id === variety.id).count };
}
/** What must be alike after both ways back. @param {{ id: number, reels: () => Promise<number> }} one */
async function outcome(one) {
  const s = await spool(one.id);
  const log = read('SELECT COALESCE(SUM(delta_g), 0) AS g FROM usage_log WHERE spool_id = ?', one.id).g;
  return JSON.stringify({ status: s.status, rest: s.remaining_g, opened: s.opened_at, emptied: s.emptied_at, sealed: s.sealed, before: s.missing_prev,
    missing: s.missing_at, reels: await one.reels(), log });
}
/** Only the remainder of a used-up spool. */
async function remainderAlone() {
  const byRest = await usedUp('Alpha'), byTakeBack = await usedUp('Beta');
  ok(await byRest.reels() === 1 && (await spool(byRest.id)).emptied_at, 'used up: empty spool booked, date set');
  await must('PUT', `spools/${byRest.id}`, { remaining_g: 300 });
  await must('PUT', `spools/${byTakeBack.id}`, { status: 'opened', remaining_g: 300 });
  const a = await outcome(byRest), b = await outcome(byTakeBack);
  ok(a === b && JSON.parse(a).status === 'opened' && JSON.parse(a).rest === 300 && !JSON.parse(a).emptied, `remainder alone = "Zurückholen": ${a} / ${b}`);
  const bulk = await usedUp('Gamma');
  await must('POST', 'spools/bulk', { items: [{ id: bulk.id, body: { remaining_g: 250 } }] });
  ok((await spool(bulk.id)).status === 'opened' && await bulk.reels() === 0, 'bulk change brings it back too');
}
/** Nothing left or a cleared field: the spool stays used up. */
async function nothingLeft() {
  const one = await usedUp('Delta'), date = (await spool(one.id)).emptied_at;
  for (const remaining_g of [0, null, '']) {
    await must('PUT', `spools/${one.id}`, { remaining_g });
    const s = await spool(one.id);
    ok(s.status === 'empty' && s.remaining_g === 0 && s.emptied_at === date && await one.reels() === 1, `rest ${JSON.stringify(remaining_g)}: stays used up`);
  }
}
/** "Used up" together with a remainder. */
async function usedUpWithRest() {
  const { id } = await add('Epsilon'), other = (await add('Zeta')).id;
  await refused('PUT', `spools/${id}`, { status: 'empty', remaining_g: 50 }, NO_REST, 'used up with rest');
  await refused('POST', 'spools', { manufacturer: 'T', material: 'PLA', status: 'empty', remaining_g: 50 }, NO_REST, 'new record used up with rest');
  await refused('POST', 'spools/bulk', { items: [{ id: other, body: { location: 'X' } }, { id, body: { status: 'empty', remaining_g: 50 } }] }, NO_REST, 'bulk');
  ok((await spool(id)).remaining_g === 400 && !(await spool(other)).location, 'nothing was changed');
  await must('PUT', `spools/${id}`, { status: 'empty', remaining_g: 0 });
  await must('PUT', `spools/${other}`, { status: 'empty', missing_at: '2026-12-25', missing_prev: 'opened|400' });
  ok((await spool(id)).status === 'empty' && (await spool(other)).status === 'empty', '0 g and the way of the stocktaking pass');
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'));
  db.prepare('UPDATE spools SET remaining_g = 70 WHERE id = ?').run(id); // as an imported list can hold it
  db.close();
  await must('PUT', `spools/${id}`, { status: 'empty', remaining_g: 70, location: 'Regal' });
  ok((await spool(id)).location === 'Regal', '"Rückgängig" may send a stored remainder back unchanged');
  const whole = (await add('Theta')).id;
  await must('PUT', `spools/${whole}`, { ...(await spool(whole)), status: 'empty' });
  ok((await spool(whole)).remaining_g === 0, 'a whole record sent back with "used up" passes as before');
}
/** Shrink-wrap and an opened spool. */
async function wrapped() {
  const { id } = await add('Eta');
  await refused('PUT', `spools/${id}`, { sealed: true }, NO_WRAP, 'opened and shrink-wrapped');
  await refused('PUT', `spools/${id}`, { sealed: true, unpacked_at: null }, NO_WRAP, 'the body of the dialog "eingeschweißt"');
  await must('PUT', `spools/${id}`, { sealed: false, unpacked_at: '2026-12-25' });
  await must('PUT', `spools/${id}`, { status: 'new', sealed: true });
  const s = await spool(id);
  ok(s.status === 'new' && s.sealed === 1, `status "Neu" plus shrink-wrapped is allowed (${s.status}, ${s.sealed})`);
  await must('PUT', `spools/${id}`, { sealed: true });
  ok((await spool(id)).sealed === 1, 'a new spool takes the tick alone');
}

for (const run of [remainderAlone, nothingLeft, usedUpWithRest, wrapped]) await run().catch((e) => ok(false, `${run.name}: ${e.message}`));
await server.stop();
process.exit(process.exitCode || 0);
