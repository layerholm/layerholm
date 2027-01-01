// Desiccant of dry boxes (due after days or from a humidity value, „Gewechselt“ settles it) and the higher wear of abrasive
// filament: only new prints and only while switched on, old costs stay to the cent, a nozzle task counts such a print twice.
import './offline.mjs';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import crypto from 'node:crypto';

const S = await startServer(), call = client(S.H, { strictMode: true });
/** A day, so many days back. @param {number} days @returns {string} */
const ago = (days) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
/** The desiccant rows of „Wartet auf dich“. @returns {Promise<any[]>} */
const due = async () => (await call('GET', 'waiting')).items.filter((i) => i.source.startsWith('desiccant'));
let booked = 0;
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await desiccant();
  await wear();
} finally { await S.stop(); }

/** Reminder by days, at a place and at a unit, then by humidity. */
async function desiccant() {
  const box = await call('POST', 'locations', { name: 'Trockenbox', is_dry: 1, desiccant: 'Silicagel', desiccant_g: 500, desiccant_at: ago(40), desiccant_days: 30 });
  const unit = await call('POST', 'ams_units', { name: 'AMS 1', slots: 4, desiccant: 'Silicagel', desiccant_at: ago(1), desiccant_days: 30 });
  ok((await due()).length === 0, 'switched off nothing is reminded');
  await setFeatures(call, { desiccant: true, humidity: true });
  let rows = await due();
  ok(rows.length === 1 && /Trockenbox/.test(rows[0].text) && rows[0].done.url === `locations/${box.id}`, `only the box is due (${rows.map((r) => r.text)})`);
  ok(rows[0].since.startsWith(ago(10)), `due since the day the interval ran out (${rows[0].since})`);
  await call('PUT', rows[0].done.url, { desiccant_at: ago(0) });
  ok((await due()).length === 0, '„Gewechselt“ settles it');
  await call('PUT', `ams_units/${unit.id}`, { desiccant_at: ago(30) });
  ok((await due()).map((r) => r.source).join() === 'desiccant_units', 'the unit is due on its day');
  await call('PUT', `ams_units/${unit.id}`, { desiccant_days: null });
  await byHumidity(box);
}

/** A reading of the day of the change does not count, a later one does. @param {any} box the dry box */
async function byHumidity(box) {
  await call('PUT', `locations/${box.id}`, { desiccant_at: ago(3), desiccant_days: null, desiccant_rh: 30 });
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  /** One reading. @param {string} day @param {number} rh */
  const read = (day, rh) => db.prepare("INSERT INTO humidity_log (location, ts, rh) VALUES ('Trockenbox', ?, ?)").run(`${day}T12:00:00.000Z`, rh);
  try { await humidityRows(read); } finally { db.close(); }
}

/** The due rows by humidity, one reading after the other. @param {(day: string, rh: number) => void} read writes one reading */
async function humidityRows(read) {
  read(ago(3), 55);
  ok((await due()).length === 0, 'the reading from the day of the change does not count');
  read(ago(1), 41);
  const rows = await due();
  ok(rows.length === 1 && /41 %/.test(rows[0].text), `a later reading above the value reminds (${rows.map((r) => r.text)})`);
  read(ago(0), 20);
  ok((await due()).length === 0, 'and a dry reading after it takes the row away');
}

/** Costs and nozzle counter. */
async function wear() {
  const printer = (await call('GET', 'printers'))[0];
  await call('PUT', `printers/${printer.id}`, { price: 1000, lifetime_hours: 1000, power_w: 0 });
  const plain = await spool('PLA'), carbon = await spool('PLA-CF');
  const before = await book(carbon);
  ok(before.cost.depreciation === 10, `off: as always (${before.cost.depreciation})`);
  await setFeatures(call, { abrasive_wear: true, maintenance: true });
  const task = await call('POST', 'maintenance', { printer_id: printer.id, title: 'Düse prüfen', every_hours: 100 });
  const other = await call('POST', 'maintenance', { printer_id: printer.id, title: 'Riemen prüfen', every_hours: 100 });
  const hard = await book(carbon), soft = await book(plain);
  ok(hard.cost.depreciation === 15 && soft.cost.depreciation === 10, `on: only the abrasive print costs more (${hard.cost.depreciation}, ${soft.cost.depreciation})`);
  const tasks = (await call('GET', 'maintenance')).find((x) => x.printer.id === printer.id).tasks;
  /** Counted hours of a task. @param {number} id */
  const since = (id) => tasks.find((t) => t.id === id).since_hours;
  ok(since(task.id) === 30 && since(other.id) === 20, `the nozzle counts the abrasive hours twice (${since(task.id)}, ${since(other.id)})`);
  const old = (await call('GET', 'prints')).find((p) => p.id === before.id);
  ok(old.cost_depreciation === 10, 'the old print keeps its cost');
  await call('PUT', `prints/${hard.id}`, { duration_s: 7200 * 10 });
  const changed = (await call('GET', 'prints')).find((p) => p.id === hard.id);
  ok(changed.cost_depreciation === 30, `a new duration keeps the factor of the booking (${changed.cost_depreciation})`);
}

/** A new spool. @param {string} material @returns {Promise<number>} */
async function spool(material) {
  return (await call('POST', 'spools', { manufacturer: 'Demo', material, color: 'Schwarz' })).id;
}
/** Ten hours of printing with this spool. @param {number} spoolId */
async function book(spoolId) {
  booked += 1;
  return call('POST', 'prints', { name: `Teil ${booked}`, date: ago(0), duration_s: 36000, success: 1, items: [{ spool_id: spoolId, grams: 10 }] });
}
