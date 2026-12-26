// Run 10, gaps from the control check (mutants M2 and M10): cent split on goods receipt (the remainder goes to the last pieces, the sum is right
// to the cent) and the hour limit in the calendar (exactly as many hours as allowed are still free, one minute more is not).
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';
import { localDay } from './local-day.mjs';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
/** Change the database of the running app. @template T @param {(db: DatabaseSync) => T} fn @returns {T} */
function withDb(fn) {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  try { return fn(db); } finally { db.close(); }
}
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });

  // ---- M2: splitting cents ----
  /** Spools of a receipt: prices in cents in the order of creation. @param {string} total @param {number} quantity @returns {Promise<number[]>} */
  async function prices(total, quantity) {
    const r = await call('POST', 'receipt', { date: '2026-12-01', shop: 'S', items: [{ kind: 'spool', manufacturer: 'M', material: 'PLA', weight_g: 1000, qty: quantity,
      price: total, price_mode: 'total' }] });
    const id = r.body.purchase_id;
    return withDb((db) => db.prepare('SELECT price FROM spools WHERE purchase_id = ? ORDER BY id').all(id).map((x) => Math.round(Number(x.price) * 100)));
  }
  const third = await prices('10', 3);
  ok(third.length === 3 && third.join() === '333,333,334', `10,00 € auf 3 Rollen: 3,33 + 3,33 + 3,34 (${third.join()})`);
  const two = await prices('10,01', 3);
  ok(two.join() === '333,334,334', `10,01 € auf 3 Rollen: der Rest geht an die letzten zwei (${two.join()})`);
  const smooth = await prices('9', 3);
  ok(smooth.join() === '300,300,300', `9,00 € auf 3 Rollen: gleich (${smooth.join()})`);
  const seven = await prices('0,07', 5);
  ok(seven.join() === '1,1,1,2,2' && seven.reduce((a, b) => a + b, 0) === 7, `0,07 € auf 5 Rollen: Summe stimmt (${seven.join()})`);

  // ---- M10: hour limit in the calendar ----
  const st = (await call('GET', 'settings')).body;
  await call('PUT', 'settings', { cal_hours: 10, ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), wishes: true, queue: true,
    delivery_date: true, board: true, calendar: true, wish_dates: true } } });
  const w = (await call('POST', 'wishes', { title: 'Kalender' })).body;
  /** Set the open print time of the wish. @param {number} seconds @returns {void} */
  const duration = (seconds) => withDb((db) => {
    db.prepare('DELETE FROM planned_prints WHERE wish_id = ?').run(w.id);
    db.prepare('INSERT INTO planned_prints (name, qty, filaments, created_at, wish_id, duration_s) VALUES (?, 1, ?, ?, ?, ?)')
      .run('Platte', '[]', new Date().toISOString(), w.id, seconds);
  });
  const tag = localDay(20);
  /** Load of the day for the wish. @returns {Promise<Record<string, any>>} */
  const check = async () => (await call('GET', `wishes/${w.id}/appointment?date=${tag}`)).body;
  duration(36000);
  const exact = await check();
  ok(exact.hours === 10 && exact.too_much === false, `genau 10 von 10 Stunden: noch frei (${exact.hours} h, too_much ${exact.too_much})`);
  duration(36060);
  const tight = await check();
  ok(tight.hours > 10 && tight.too_much === true, `eine Minute mehr als erlaubt: zu voll (${tight.hours} h, too_much ${tight.too_much})`);
} finally {
  s.stop();
}
