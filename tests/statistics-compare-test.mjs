// The comparison with the stretch before over the API: insights, printplus/overview and stats; `Nur ansehen` gets no spending, also not the earlier one.
// Invented test data only, own server with an empty temp data folder on 127.0.0.1.
import crypto from 'node:crypto';
import { ok, client } from './helpers.mjs';
import { seededOwner } from './statistics-compare-data.mjs';

const { S, call } = await seededOwner();
/** Body of a GET. @param {typeof call} who @param {string} route @returns {Promise<any>} */
const get = async (who, route) => (await who.plain('GET', route)).body;
try {
  const month = await get(call, 'insights?period=month');
  ok(month.compare.now.prints === 2 && month.compare.before.prints === 1, `this month 2 prints, 1 in the same days before (${JSON.stringify(month.compare)})`);
  ok(month.compare.now.emptied === 1, 'one roll used up');
  ok((await get(call, 'insights?period=all')).compare.before === null, 'all: no comparison');
  ok((await get(call, 'insights')).compare === null, 'without a period as before, no comparison');
  const overview = await get(call, 'printplus/overview?period=month');
  ok(overview.compare.before.prints === 1 && overview.compare.now.ok === 1, 'print statistics: the same figures');
  const other = await get(call, 'printplus/overview?period=month&printer=999');
  ok(other.compare.now.prints === 0 && other.compare.now.emptied === 0, 'one printer: only its prints, rolls belong to none');
  const owner = await get(call, 'stats?period=month');
  ok(owner.previous.total === 7, `spending of the month before (${JSON.stringify(owner.previous)})`);

  const password = crypto.randomBytes(9).toString('hex');
  await call('POST', 'users', { name: 'looker', password, role: 'view' });
  const looker = client(S.H, { strictMode: true });
  await looker('POST', 'auth/login', { name: 'looker', password });
  const seen = await get(looker, 'stats?period=month');
  ok(seen.total === undefined && seen.previous?.total === undefined, `Nur ansehen: no spending, also not the earlier one (${JSON.stringify(seen.previous)})`);
  ok((await get(looker, 'insights?period=month')).compare.now.cost === month.compare.now.cost, 'Nur ansehen: print costs stay visible, as before');
} finally {
  await S.stop();
}
