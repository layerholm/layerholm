// The app restarts during a print of a Moonraker printer without print history (no job number), against an invented printer: the filament is
// taken off the spool once, there is one print and one job, and when the printer then stands idle the job is over and can be rated.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, ok, waitUntil } from './helpers.mjs';
import { testGcode } from './fake-moonraker.mjs';

// The invented printer: `state` is set by the test, the print file needs 300 g of red PLA
const printer = { state: 'standby', since: 0, polls: 0 };
const gcode = testGcode(0.4).replace('filament used [g] = 12.5', 'filament used [g] = 300');
const fake = http.createServer((req, res) => {
  const url = req.url || '';
  if (url.startsWith('/server/files/gcodes/')) return res.end(gcode);
  /** Answer like Moonraker. @param {object} result */
  const answer = (result) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ result }));
  const printing = printer.state === 'printing';
  const elapsed = printing ? (Date.now() - printer.since) / 1000 + 600 : 0;
  const status = { print_stats: { state: printer.state, filename: printing ? 'Halter.gcode' : '', print_duration: elapsed, total_duration: elapsed },
    virtual_sdcard: { progress: printing ? 0.3 : 0 }, extruder: { temperature: 25, target: 0 }, heater_bed: { temperature: 24, target: 0 } };
  if (url.startsWith('/printer/objects/list')) return answer({ objects: Object.keys(status) });
  if (url.startsWith('/printer/objects/query')) { printer.polls += 1; return answer({ status }); }
  return answer(url.startsWith('/server/history/list') ? { jobs: [] } : {});
});
await new Promise((resolve) => fake.listen(0, '127.0.0.1', () => resolve(undefined)));

let app = await startServer({ keepData: true });
const data = app.data;
let call = client(app.H);
/** Run a query on the app's database. @param {string} sql @returns {any[]} */
function rows(sql) {
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  try { return db.prepare(sql).all(); } finally { db.close(); }
}
/** Rest of the spool, prints, jobs. */
const stock = () => ({ spool: rows('SELECT remaining_g FROM spools')[0].remaining_g, prints: rows('SELECT id, review, notes FROM prints'),
  jobs: rows('SELECT state, ended_at, end_unseen, print_id FROM printer_jobs') });

try {
  const password = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password });
  await call('PUT', 'settings', { auto_book: 1 });
  await call('POST', 'spools', { manufacturer: 'Acme', material: 'PLA', color: 'Rot', color_hex: '#FF0000', weight_g: 1000, price: 20, status: 'opened' });
  const added = (await call('POST', 'printers', { name: 'Voron', active: true })).body;
  await call('PUT', 'printer/config', { id: added.id, ip: `127.0.0.1:${/** @type {any} */ (fake.address()).port}`, iface: 'moonraker', enabled: true, model: 'VORON' });
  // the only spool into the holder of the printer, so the booking is certain
  await waitUntil(() => rows('SELECT 1 FROM ams_units WHERE printer_id IS NOT NULL').length > 0, 20000);
  const unit = rows("SELECT id FROM ams_units WHERE type = 'Extern'")[0].id;
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  db.prepare('UPDATE spools SET ams_unit_id = ?, ams_slot = 1, remaining_g = 1000').run(unit);
  db.close();

  printer.since = Date.now();
  printer.state = 'printing';
  await waitUntil(() => stock().prints.length === 1, 30000);
  ok(stock().spool === 700, `300 g booked at the start (${stock().spool} g left)`);

  app = await app.restartServer();
  call = client(app.H);
  const seen = printer.polls;
  await waitUntil(() => printer.polls >= seen + 3, 40000);
  let now = stock();
  ok(now.spool === 700 && now.prints.length === 1 && now.jobs.length === 1, `after the restart booked once (${JSON.stringify(now)})`);

  // the print ends while the app is off: the next start finds an idle printer
  await app.stop();
  printer.state = 'standby';
  app = await startServer({ keepData: true, data });
  await waitUntil(() => !!stock().jobs[0].ended_at, 60000);
  now = stock();
  ok(now.jobs[0].state === 'UNKNOWN' && now.jobs[0].end_unseen === 1, `the job is over, its result unknown (${now.jobs[0].state})`);
  ok(now.prints[0].review === 1 && /nicht gesehen/.test(now.prints[0].notes), `the print asks for a rating and says why (${JSON.stringify(now.prints[0])})`);
  ok(now.spool === 700 && now.prints.length === 1, 'still booked once');
  call = client(app.H);
  await call('POST', 'auth/login', { name: 'chef', password });
  const card = (await call('GET', 'printreview')).body.items[0];
  ok(card.end_unseen === 1, 'the list of booked prints knows that the end was not seen');
} finally {
  await app.stop();
  fake.close();
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 });
}
