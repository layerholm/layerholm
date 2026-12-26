// Stock flows through the running app: the scale opens a new spool, a revived spool takes its empty spool back out of the
// stock, import reasons, the glance layout keeps switched-off tiles, a trash restore leaves a taken AMS slot alone, maintenance
// intervals refuse "2.000", a job without progress is not stored at 0 %. Printers and scale are stand-ins on 127.0.0.1.
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import './offline.mjs';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { scaleBook } from '../layerholm/lib/scale/scale-book.js';
import { spoolmanRows } from '../layerholm/lib/util/importer.js';

// Spoolman: the vendor of a filament is optional
ok(spoolmanRows([{ filament: { material: 'PLA', name: 'PLA Blau' }, remaining_weight: 500 }])[1][0] === 'Unbekannt', 'Spoolman ohne Hersteller → „Unbekannt“');

/** PrusaLink stand-in that prints without ever reporting a progress. */
const prusa = http.createServer((req, res) => {
  const body = req.url === '/api/v1/status' ? { printer: { state: 'PRINTING', temp_nozzle: 215, target_nozzle: 215, temp_bed: 60, target_bed: 60 }, job: { id: 7 } }
    : req.url === '/api/v1/job' ? { id: 7, state: 'PRINTING', file: { name: 'a.gcode', display_name: 'a.gcode' } } : null;
  res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' });
  res.end(body ? JSON.stringify(body) : '');
});
await new Promise((resolve) => prusa.listen(0, '127.0.0.1', resolve));

const s = await startServer();
const call = client(s.H);
/** Read the database of the running app. */
const sql = (query, ...values) => {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  try { return /^\s*select/i.test(query) ? db.prepare(query).all(...values) : db.prepare(query).run(...values); } finally { db.close(); }
};
/** Create a spool. */
const spool = async (fields) => (await call('POST', 'spools', { manufacturer: 'Testhaus', material: 'PLA', color: 'Weiß', weight_g: 1000, status: 'new', ...fields })).body;
/** Stored spool. */
const row = (id) => sql('SELECT * FROM spools WHERE id = ?', id)[0];

try {
  ok((await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') })).status === 200, 'Konto angelegt');
  await setFeatures(call, { scale: true, queue: true, maintenance: true, printing: true });

  // ---- scale: every booking way opens a clearly used new spool ----
  await call('PUT', 'scale/config', { level2: true, stock: true, auto: true });
  const key = (await call('GET', 'scale/config')).body.key;
  /** Measure like the scale does. */
  const weigh = async (body) => (await fetch(`${s.B}scale`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': key },
    body: JSON.stringify(body) })).json();
  const used = await spool({ tare_g: 200 }), full = await spool({ color: 'Voll', tare_g: 200 });
  await weigh({ grams: 900, spool_id: used.id });
  await weigh({ grams: 1155, spool_id: full.id });
  ok(row(used.id).status === 'opened' && row(used.id).remaining_g === 700, `automatisch gebucht: ${row(used.id).status} ${row(used.id).remaining_g}`);
  ok(row(full.id).status === 'new', `volle neue Rolle mit ungenauem Leergewicht (955 g) bleibt „neu“: ${row(full.id).status}`);
  /** Status the scale books for a new spool of this nominal weight. */
  const bookedAs = (weight_g, net) => { let set; scaleBook((_t, _id, fields) => { set = fields; }, { id: 1, status: 'new', weight_g }, net); return set.status || 'new'; };
  const limits = [[1000, 950, 'new'], [1000, 949, 'opened'], [250, 230, 'new'], [250, 229, 'opened'], [50, 45, 'new'], [50, 44, 'opened']];
  for (const [weight, net, want] of limits) ok(bookedAs(weight, net) === want, `Rolle ${weight} g mit ${net} g gewogen: ${want}`);
  await call('PUT', 'scale/config', { auto: false });
  const byHand = await spool({ color: 'Hand', tare_g: 200 });
  const measured = await weigh({ grams: 500, spool_id: byHand.id });
  const booked = (await call('POST', `scale/${measured.id}/book`, {})).body;
  ok(row(byHand.id).status === 'opened' && booked.net === 300 && booked.spool_id === byHand.id, `„Übernehmen“ im Verlauf: ${row(byHand.id).status}`);
  const rest = await spool({ color: 'Auftrag', tare_g: 200 });
  await call('POST', 'scale/rest', { spool_id: rest.id });
  await weigh({ grams: 650 });
  const state = (await call('GET', 'scale/rest')).body;
  const confirmed = await call('POST', 'scale/rest/confirm', { nr: state.job.result.nr });
  ok(confirmed.status === 200, `bestätigt: ${confirmed.status} ${JSON.stringify(confirmed.body)} ${JSON.stringify(state)}`);
  ok(row(rest.id).status === 'opened' && row(rest.id).remaining_g === 450, `„Mit Waage wiegen“: ${row(rest.id).status} ${row(rest.id).remaining_g}`);

  // ---- empty spool stock follows the spool out of and into "empty" ----
  const variety = (await call('POST', 'emptyspools', { manufacturer: 'Testhaus', name: 'Spule', size_g: 1000, count: 0, auto_count: true })).body;
  /** Empty spools of the variety. */
  const stock = () => sql('SELECT count FROM empty_spools WHERE id = ?', variety.id)[0].count;
  const e = await spool({ color: 'Leer', status: 'opened', remaining_g: 100 });
  await call('PUT', `spools/${e.id}`, { status: 'empty' });
  ok(stock() === 1, `aufgebraucht → 1 Spule (${stock()})`);
  await call('PUT', `spools/${e.id}`, { status: 'opened', remaining_g: 100 });
  ok(stock() === 0, `zurückgenommen → 0 Spulen (${stock()})`);
  await call('PUT', `spools/${e.id}`, { status: 'empty' });
  ok(stock() === 1, `erneut aufgebraucht → wieder genau 1 (${stock()})`);
  await call('POST', 'stocktaking/restore', { id: e.id });
  ok(stock() === 0 && row(e.id).status !== 'empty', `Inventur „doch da“ → 0 Spulen (${stock()})`);
  await call('PUT', `spools/${e.id}`, { status: 'opened', remaining_g: 100 });
  const print = (await call('POST', 'prints', { name: 'Rest', date: '2026-12-01', success: true, items: [{ spool_id: e.id, grams: 100 }] })).body;
  const printId = print.id || print.print?.id;
  if (row(e.id).status !== 'empty') await call('PUT', `spools/${e.id}`, { status: 'empty', _empty_ask: true });
  await call('POST', 'emptyspools/from-spool', { spool_id: e.id, empty_id: variety.id });
  ok(stock() === 1, `nach Druck als verbraucht gebucht (${stock()})`);
  await call('DELETE', `prints/${printId}?restore=1`);
  ok(row(e.id).status !== 'empty' && stock() === 0, `Druck gelöscht: Rolle wieder da, Spule raus (${row(e.id).status}, ${stock()})`);
  const entry = (await call('GET', 'trash')).body.find((t) => t.kind === 'print' || t.counts.prints);
  await call('POST', `trash/${entry.id}/restore`, {});
  ok(row(e.id).status === 'empty' && stock() === 1, `Druck aus dem Papierkorb: leer, Spule wieder da (${row(e.id).status}, ${stock()})`);

  // ---- import: say why nothing is left ----
  const csv = 'Hersteller;Material;Farbe\nDupli;PLA;Rot\n;PLA;Blau\n';
  /** Upload a CSV and run it with the guessed mapping, as the app does. */
  const importCsv = async (text) => {
    const up = (await call('POST', 'import/file?name=a.csv', text, 'a', 'text/csv')).body;
    return call('POST', 'import/run', { token: up.token, mapping: up.mapping });
  };
  ok((await importCsv('Hersteller;Material;Farbe\nDupli;PLA;Rot\n')).status === 200, 'erste Zeile importiert');
  const answer = await importCsv(csv);
  ok(answer.status === 400 && /Dublette/.test(answer.body.error) && /1 Zeile übersprungen/.test(answer.body.error) && !/zugeordnet/.test(answer.body.error),
    `Import: ${answer.body.error}`);

  // ---- glance: a switched-off module keeps its tile choice ----
  await call('PUT', 'glance/layout', { order: ['queue', 'printers'], hidden: ['queue'] });
  await setFeatures(call, { queue: false });
  await call('PUT', 'glance/layout', { order: ['printers'], hidden: [] });
  await setFeatures(call, { queue: true });
  const layout = (await call('GET', 'glance')).body.layout;
  ok(layout.hidden.includes('queue') && layout.order[0] === 'queue', `Kachel bleibt ausgeblendet und an ihrem Platz: ${JSON.stringify(layout)}`);

  // ---- trash: restoring into a slot that is taken meanwhile ----
  const printer = (await call('POST', 'printers', { name: 'Slot', active: true })).body;
  const unit = Number(sql('INSERT INTO ams_units (printer_id, name) VALUES (?, ?)', printer.id, 'AMS').lastInsertRowid);
  const a = await spool({ color: 'A' }), b = await spool({ color: 'B' });
  /** Put a spool into slot 1 (the AMS routes need a live printer). */
  const slot = (id) => sql('UPDATE spools SET ams_unit_id = ?, ams_slot = 1, location = ? WHERE id = ?', unit, 'AMS · Fach 1', id);
  slot(a.id);
  ok(row(a.id).ams_slot === 1, 'A liegt in Fach 1');
  await call('DELETE', `spools/${a.id}`);
  slot(b.id);
  const gone = (await call('GET', 'trash')).body.find((t) => t.counts.spools);
  await call('POST', `trash/${gone.id}/restore`, {});
  ok(row(a.id) && row(a.id).ams_unit_id === null && row(b.id).ams_slot === 1, `Fach 1 gehört nur B (A: ${row(a.id)?.ams_unit_id} ${row(a.id)?.location})`);

  // ---- maintenance: "2.000" is not 2 ----
  for (const [field, value] of [['every_prints', '2.000'], ['every_days', '3.650'], ['every_days', '1,5']]) {
    const r = await call('POST', 'maintenance', { printer_id: printer.id, title: 'Fetten', [field]: value });
    ok(r.status === 400 && /ganze Zahl/.test(r.body.error), `Wartung ${field} „${value}“ → ${r.status} ${r.body.error || ''}`);
  }
  ok((await call('POST', 'maintenance', { printer_id: printer.id, title: 'Fetten', every_prints: '2000', every_days: 90 })).status === 201, 'ganze Zahlen gehen');

  // ---- merging and splitting small parts: the spare part of a maintenance task moves along ----
  /** A small part. @param {string} name @param {number} stock @returns {Promise<number>} */
  const part = async (name, stock) => (await call('POST', 'parts', { name, stock })).body.id;
  const [double, kept, set] = [await part('Filter alt', 10), await part('Filter', 5), await part('Filter-Set', 4)];
  /** A task that uses one of the part. @param {number} id @returns {Promise<number>} */
  const uses = async (id) => (await call('POST', 'maintenance', { printer_id: printer.id, title: `Filter ${id}`, every_days: 30, part_id: id, part_qty: 1 })).body.id;
  /** The spare part a task names now; „Erledigt“ books from it. @param {number} id @returns {number|null} */
  const linked = (id) => sql('SELECT p.id FROM maint_tasks t JOIN parts p ON p.id = t.part_id WHERE t.id = ?', id)[0]?.id ?? null;
  const [task, setTask] = [await uses(double), await uses(set)];
  await call('POST', `parts/${double}/merge`, { into: kept });
  ok(linked(task) === kept, `zusammengeführt: die Wartung nennt das neue Teil (${linked(task)})`);
  const fine = (await call('POST', `parts/${set}/split`, { items: [{ name: 'Filter fein', qty: 4 }] })).body.ids[0];
  ok(linked(setTask) === fine, `Set aufgeteilt: die Wartung nennt das erste neue Teil (${linked(setTask)})`);

  // ---- a job without progress is stored without one ----
  const link = (await call('POST', 'printers', { name: 'Prusa', active: true })).body;
  await call('PUT', 'printer/config', { id: link.id, ip: `127.0.0.1:${prusa.address().port}`, iface: 'prusalink', enabled: true, model: 'MK4', code: 'k' });
  await waitUntil(() => sql('SELECT 1 FROM printer_jobs WHERE printer_id = ?', link.id).length > 0, 30000, 500);
  const stored = sql('SELECT percent FROM printer_jobs WHERE printer_id = ?', link.id)[0];
  ok(stored && stored.percent === null, `Fortschritt unbekannt statt 0 % (${JSON.stringify(stored)})`);
} catch (err) {
  ok(false, `error: ${/** @type {Error} */ (err).stack}`);
} finally {
  prusa.close();
  await s.stop();
}
