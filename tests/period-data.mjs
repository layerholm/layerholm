// Shared helpers of the period tests (period-evaluation-test.mjs, period-costs-test.mjs): dates relative to today
// and a server with a prepared data folder and a logged-in admin. Not a test script of its own (the name does not end in -test.mjs).
import path from 'node:path'; import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { APP_URL, ok, startServer, client, tempDir } from './helpers.mjs';

const { setupSchema } = await import(`${APP_URL}/lib/db/schema.js`);

/**
 * Date YYYY-MM-DD (local), n months before today on the given day.
 * @param {number} n months back
 * @param {number} day day of the month
 * @returns {string}
 */
export function beforeMonths(n, day) {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - n); d.setDate(day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Today as YYYY-MM-DD (local) */
export const TODAY = beforeMonths(0, new Date().getDate());

/**
 * Create and fill a data folder, start the server, set up the admin.
 * @param {string} prefix name of the temp folder
 * @param {(db: DatabaseSync, printerId: number) => void} fill write test data (the printer "Testdrucker" already exists)
 * @returns {Promise<{ S: any, printerId: number, get: (path: string) => Promise<{ s: number, j: any }>,
 *   send: (method: string, path: string, body?: unknown) => Promise<{ s: number, j: any }> }>} get and send as the admin
 */
export async function serverWithData(prefix, fill) {
  const data = tempDir(prefix);
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  setupSchema(db);
  const printerId = Number(db.prepare("INSERT INTO printers (name, price, purchase_date) VALUES ('Testdrucker', 500, '2024-02-01')").run().lastInsertRowid);
  fill(db, printerId);
  db.close();
  const S = await startServer({ data });
  const call = client(S.H, { whoFirst: true, short: true });
  await call('admin', 'POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  return { S, printerId, get: (route) => call('admin', 'GET', route), send: (method, route, body) => call('admin', method, route, body) };
}

/**
 * Invalid periods must give 400 on every route.
 * @param {(path: string) => Promise<{ s: number }>} get
 * @param {string[]} values invalid values
 * @param {string[]} routes e.g. ['costs', 'insights']
 * @returns {Promise<void>}
 */
export async function invalidRejected(get, values, routes) {
  for (const wrong of values) {
    const status = [];
    for (const route of routes) status.push((await get(`${route}?period=${encodeURIComponent(wrong)}`)).s);
    ok(status.every((s) => s === 400), `„${wrong}“ → 400 (${routes.map((r, i) => `${r} ${status[i]}`).join(', ')})`);
  }
}
