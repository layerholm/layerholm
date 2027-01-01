// What the spool card gets from GET spoolusage: one point per booking or weighing with the remainder afterwards, the grams
// used (sum of the bookings, not "full minus remainder"), the forecast of the list, and the residual value at the price per
// gram of the print costs. „Nur ansehen“ gets no residual value. Gaps stay gaps: unknown remainder, deleted and taken back prints.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H, { strictMode: true });
const PASSWORD = crypto.randomBytes(9).toString('hex');
await call('POST', 'auth/setup', { name: 'inhaber', password: PASSWORD });
await setFeatures(call, { scale: true, empty_forecast: true });
await call('POST', 'users', { name: 'gucker', password: PASSWORD, role: 'view' });
await call('POST', 'auth/login', { name: 'gucker', password: PASSWORD }, 'v');

/** Date n days ago. @param {number} n @returns {string} */
const day = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString('sv');
/** New spool of 1000 g for 20 €. @param {object} [fields] @returns {Promise<any>} */
const spool = async (fields = {}) => (await call('POST', 'spools', { manufacturer: 'Testhaus', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20, ...fields }));
/** Print grams from a spool n days ago. @returns {Promise<any>} */
const print = (id, grams, ago = 0, name = 'Vase') => call('POST', 'prints', { name, date: day(ago), items: [{ spool_id: id, grams }] });
/** What the card gets. @param {number} id @param {string} [who] @returns {Promise<any>} */
const log = (id, who) => call('GET', `spoolusage/${id}`, undefined, who);
/** Remainder and source of every point. @param {any} d @returns {string} */
const points = (d) => d.history.map((h) => `${h.source}:${h.remaining_after}`).join(' ');

/** A spool entered when already opened: nothing used yet, a print and a weighing count. */
async function openedEntry() {
  const s = await spool({ status: 'opened', remaining_g: 400 });
  let d = await log(s.id);
  ok(d.used_g === 0 && d.history.length === 0, `entered opened: 0 g used, no point (${d.used_g}, ${points(d)})`);
  ok(d.rest_value === 8, `residual value is rest times price per gram (${d.rest_value})`);
  await print(s.id, 50, 1);
  await call('PUT', `spools/${s.id}`, { remaining_g: 300 });
  d = await log(s.id);
  ok(d.used_g === 100 && points(d) === 'print:350 manual:300', `used = sum of bookings (${d.used_g}, ${points(d)})`);
  ok(d.history.every((h) => /^\d{4}-\d\d-\d\d$/.test(h.date) && h.created_at), 'every point has its date and the time it was written');
  ok(d.history[0].name === 'Vase' && d.history[0].print_id > 0, 'the point of a print knows the print');
  const item = (await call('GET', 'prints'))[0].items?.[0];
  ok(!item || item.cost === 1, `print costs use the same price per gram (${item?.cost})`);
}

/** Weighed heavier: a jump upward. The same day twice keeps its order. */
async function upwardAndSameDay() {
  const s = await spool({ color: 'Blau' });
  await print(s.id, 100, 0, 'A');
  await print(s.id, 100, 0, 'B');
  await call('PUT', `spools/${s.id}`, { remaining_g: 850 });
  const d = await log(s.id);
  ok(points(d) === 'print:900 print:800 manual:850', `same day in booking order, weighing jumps up (${points(d)})`);
  ok(d.used_g === 200, `a jump upward takes nothing from the consumption (${d.used_g})`);
}

/** Deleted print (grams stay gone) and print booked back. */
async function deletedPrints() {
  const s = await spool({ color: 'Grün' });
  const kept = await print(s.id, 100, 2, 'Weg'), back = await print(s.id, 50, 1, 'Zurück');
  await call('DELETE', `prints/${kept.id}`);
  await call('DELETE', `prints/${back.id}?restore=1`);
  const d = await log(s.id);
  ok(d.history.every((h) => h.print_id === null || h.name), 'a deleted print is not linked');
  ok(d.history.some((h) => h.source === 'print' && h.print_id === null), `the line of the deleted print stays (${points(d)})`);
  ok(d.history.some((h) => h.source === 'print-undo' && h.delta_g === 50), 'the booking back is its own point');
  ok(d.used_g === 100, `booked back grams do not count, the others do (${d.used_g})`);
}

/** Unknown remainder, no booking, no price, refill. */
async function gaps() {
  const s = await spool({ color: 'Unbekannt', status: 'opened' });
  await print(s.id, 30, 0);
  let d = await log(s.id);
  ok(points(d) === 'print:null' && d.used_g === 30 && !('rest_value' in d), `unknown rest: a gap, no value (${points(d)}, ${d.rest_value})`);
  const free = await spool({ color: 'Geschenk', price: null });
  d = await log(free.id);
  ok(!('rest_value' in d) && d.history.length === 0 && d.used_g === 0 && d.forecast === null, 'no price: no value instead of 0 €; no booking: empty');
  const refill = await spool({ color: 'Refill', refill: true });
  await print(refill.id, 40, 0);
  ok(points(await log(refill.id)) === 'print:960', 'a refill has the same history');
}

/** A booking of the scale is named as weighing. */
async function scaleWeighing() {
  await call('PUT', 'scale/config', { level2: true, stock: true, auto: true });
  const key = (await call('GET', 'scale/config')).key;
  const s = await spool({ color: 'Waage', tare_g: 200 });
  await fetch(`${S.B}scale`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': key }, body: JSON.stringify({ grams: 900, spool_id: s.id }) });
  const d = await log(s.id);
  ok(points(d) === 'scale:700', `weighed by the scale (${points(d)})`);
}

/** Forecast as in the list, „über 1 Jahr“ included, and what „Nur ansehen“ reads. */
async function forecastAndViewer() {
  const s = await spool({ color: 'Prognose' });
  await print(s.id, 100, 20);
  const list = (await call('GET', 'forecast'))[s.id], d = await log(s.id);
  ok(!!list && JSON.stringify(d.forecast) === JSON.stringify(list), `the same forecast as the list (${JSON.stringify(d.forecast)})`);
  const slow = await spool({ color: 'Langsam', weight_g: 10000 });
  await print(slow.id, 25, 50);
  const far = (await log(slow.id)).forecast;
  ok(far?.days > 365 && !(await call('GET', 'forecast'))[slow.id], `more than a year: on the card, not in the list (${far?.days})`);
  const seen = await log(s.id, 'v');
  ok(seen.history?.length === 1 && seen.used_g === 100 && seen.rest_value === 18, `„Nur ansehen“ sees the spool price, so also the residual value (${seen.rest_value})`);
  ok(d.rest_value === 18, `the owner gets it (${d.rest_value})`);
  await setFeatures(call, { empty_forecast: false });
  ok((await log(s.id)).forecast === null, 'forecast switched off: none');
}

/** 500 bookings all arrive. */
async function manyBookings() {
  const s = await spool({ color: 'Viele', weight_g: 5000 });
  for (let n = 0; n < 500; n += 1) await print(s.id, 2, Math.floor((499 - n) / 5), `Teil ${n}`);
  const d = await log(s.id);
  ok(d.history.length === 500 && d.used_g === 1000 && d.history.at(-1).remaining_after === 4000, `500 points (${d.history.length}, ${d.used_g})`);
}

try {
  for (const part of [openedEntry, upwardAndSameDay, deletedPrints, gaps, scaleWeighing, forecastAndViewer, manyBookings]) await part();
} finally {
  await S.stop();
}
