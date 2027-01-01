// „Ausgaben … mehr als davor“ only with a stretch before that the data cover, as for the other figures (lib/billing/period-compare.js).
// All data made up. Run: node tests/spending-compare-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const S = await startServer();
const call = client(S.H, { strictMode: true });
/** First day of the month some months ago, moved by days. @param {number} months @param {number} [days] */
const monthStart = (months, days = 0) => {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth() - months, 1 + days)).toISOString().slice(0, 10);
};
/** @param {string} date @param {number} price */
const spend = (date, price) => call('POST', 'expenses', { date, description: 'Teil', price, category: 'Zubehör' });
/** The comparison of „Ausgaben & Verbrauch“ over 12 months. */
const both = async () => ({ stats: await call('GET', 'stats?period=12m'), insights: await call('GET', 'insights?period=12m') });

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await spend(monthStart(12), 1.11); // the last month before the 12 months: the year before is all but empty
  await spend(monthStart(0), 32.26);
  let got = await both();
  ok(got.insights.compare.before === null && got.insights.compare.previous === null, 'figures: no comparison with a stretch before that the data do not cover');
  ok(got.stats.previous === null, `spending: none either (${JSON.stringify(got.stats.previous)})`);
  await spend(monthStart(23), 2); // the first day of the stretch before: now it is covered
  got = await both();
  ok(got.insights.compare.previous?.from === monthStart(23), `figures compare again (${JSON.stringify(got.insights.compare.previous)})`);
  ok(got.stats.previous?.total === 3.11 && got.stats.total === 32.26, `spending compares again: 3,11 € before, 32,26 € now (${JSON.stringify(got.stats.previous)})`);
} finally {
  await S.stop();
}
