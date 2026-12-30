// What a stocktaking writes off: no empty spool for a spool that was not found, one for a spool found empty; the server takes the
// state before from its own records, and "found again" takes back this booking only.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, sharedServer } from './helpers.mjs';

const { s, admin } = await sharedServer();
await admin('POST', 'auth/setup', { name: 'chef', password: 'Test-Passwort-1' });
/** Request that must succeed. @param {string} method @param {string} route @param {any} [body] */
const must = async (method, route, body) => {
  const answer = await admin(method, route, body);
  if (answer.status >= 400) throw new Error(`${method} ${route}: ${answer.status} ${JSON.stringify(answer.body)}`);
  return answer.body;
};
/** Rows of the database. @param {string} sql @param {...any} args @returns {any[]} */
const rows = (sql, ...args) => {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'), { readOnly: true });
  try { return db.prepare(sql).all(...args); } finally { db.close(); }
};
const today = new Date().toLocaleDateString('sv');
await must('POST', 'emptyspools', { manufacturer: 'Counted Ltd', name: 'Spule', size_g: 1000, count: 0, auto_count: true });
/** Empty spools in stock. */
const count = () => rows("SELECT COALESCE(SUM(count), 0) AS n FROM empty_spools WHERE manufacturer = 'Counted Ltd'")[0].n;
/** A new opened spool. */
const add = async () => (await must('POST', 'spools', { manufacturer: 'Counted Ltd', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20,
  status: 'opened', remaining_g: 400 })).id;
/** Written off as the stocktaking page does it. @param {number} id @param {string} [prev] what the browser claims */
const writeOff = (id, prev = 'opened|400') => must('PUT', `spools/${id}`, { status: 'empty', missing_at: today, missing_prev: prev });
/** The spool as stored. @param {number} id */
const spool = (id) => rows('SELECT * FROM spools WHERE id = ?', id)[0];

const lost = await add();
await writeOff(lost, 'new|999');
ok(count() === 0, `not found: no empty spool (${count()})`);
ok(spool(lost).missing_prev === 'opened|400', `the server notes the state before itself (${spool(lost).missing_prev})`);
await writeOff(lost, 'new|999');
ok(spool(lost).missing_prev === 'opened|400', `writing off an empty spool changes nothing (${spool(lost).missing_prev})`);
await must('POST', 'stocktaking/dismiss', { id: lost });
ok(count() === 0, `finally gone: still no empty spool (${count()})`);
await must('PUT', `spools/${lost}`, { status: 'empty', missing_at: today, missing_prev: 'opened|400' });
ok(spool(lost).missing_at === today && spool(lost).missing_prev === 'done', 'an empty spool does not go missing again; it stays a shortfall');

const found = await add();
await must('PUT', `spools/${found}`, { status: 'empty' });
ok(count() === 1, `found empty: one empty spool (${count()})`);

const twice = await add();
await must('PUT', `spools/${twice}`, { status: 'empty' });
await must('PUT', `spools/${twice}`, { status: 'opened', remaining_g: 300 });
await writeOff(twice, 'opened|300');
/** Consumption bookings "empty" of the spool. */
const bookings = () => rows("SELECT delta_g FROM usage_log WHERE spool_id = ? AND source = 'empty' ORDER BY id", twice).map((r) => r.delta_g);
const before = bookings();
await must('POST', 'stocktaking/restore', { id: twice });
ok(before.length === 2 && JSON.stringify(bookings()) === JSON.stringify(before.slice(0, 1)), `found again takes back this booking only (${before} -> ${bookings()})`);
ok(count() === 1 && spool(twice).remaining_g === 300, `empty spools and remainder as before the stocktaking (${count()}, ${spool(twice).remaining_g})`);
await s.stop?.();
