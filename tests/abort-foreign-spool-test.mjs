// Two invented Klipper printers against the real app, grams checked on the spools: a spool on the holder of the other printer is never
// booked, and a cancel (Klipper reports 0 % then) books the share printed up to it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, ok, waitUntil } from './helpers.mjs';
import { testGcode } from './fake-moonraker.mjs';

const gcode = testGcode(0.4).replace('filament used [g] = 12.5', 'filament used [g] = 300');

/** An invented Klipper printer: `state` (print_stats) and `progress` (0 to 1) are set by the test. @returns {Promise<any>} */
function klipper() {
  const fake = { state: 'standby', progress: 0, since: 0, srv: http.createServer() };
  fake.srv.on('request', (req, res) => {
    const url = req.url || '';
    if (url.startsWith('/server/files/gcodes/')) return res.end(gcode);
    /** Answer like Moonraker. @param {object} result */
    const answer = (result) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ result }));
    const busy = fake.state !== 'standby';
    const elapsed = busy ? (Date.now() - fake.since) / 1000 + 600 : 0;
    const status = { print_stats: { state: fake.state, filename: busy ? 'Halter.gcode' : '', print_duration: elapsed, total_duration: elapsed },
      virtual_sdcard: { progress: fake.progress }, extruder: { temperature: 25, target: 0 }, heater_bed: { temperature: 24, target: 0 } };
    if (url.startsWith('/printer/objects/list')) return answer({ objects: Object.keys(status) });
    if (url.startsWith('/printer/objects/query')) return answer({ status });
    return answer(url.startsWith('/server/history/list') ? { jobs: [] } : {});
  });
  return new Promise((resolve) => fake.srv.listen(0, '127.0.0.1', () => resolve(fake)));
}

const voron = await klipper(), other = await klipper();
const app = await startServer({ keepData: true });
const call = client(app.H);
/** Run one statement on the app's database. @param {string} sql @param {any[]} args @returns {any[]} */
function sql(sql, ...args) {
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  try { return db.prepare(sql).all(...args); } finally { db.close(); }
}
/** Remainders of the spools. */
const rest = () => sql('SELECT remaining_g FROM spools ORDER BY id').map((s) => s.remaining_g);
/** The jobs of the app. */
const jobs = () => sql('SELECT state, percent, print_id FROM printer_jobs ORDER BY id');

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await call('PUT', 'settings', { auto_book: 1 });
  const spool = { manufacturer: 'Acme', material: 'PLA', color: 'Rot', color_hex: '#FF0000', weight_g: 1000, price: 20, status: 'opened' };
  await call('POST', 'spools', spool);
  await call('POST', 'spools', spool);
  const ids = [];
  for (const [name, fake] of [['Voron', voron], ['Ender', other]]) {
    const added = (await call('POST', 'printers', { name, active: true })).body;
    await call('PUT', 'printer/config', { id: added.id, ip: `127.0.0.1:${fake.srv.address().port}`, iface: 'moonraker', enabled: true, model: 'VORON' });
    ids.push(added.id);
  }
  await waitUntil(() => sql("SELECT 1 FROM ams_units WHERE type = 'Extern' AND printer_id IN (?, ?)", ...ids).length === 2, 20000);
  const holder = sql("SELECT id FROM ams_units WHERE type = 'Extern' AND printer_id = ?", ids[1])[0].id;
  // spool 1 sits on the holder of the other printer, spool 2 lies on the shelf
  sql('UPDATE spools SET remaining_g = 1000');
  sql('UPDATE spools SET ams_unit_id = ?, ams_slot = 1 WHERE id = (SELECT min(id) FROM spools)', holder);

  voron.since = Date.now();
  voron.state = 'printing';
  await waitUntil(() => jobs().some((j) => j.print_id), 30000);
  ok(JSON.stringify(rest()) === '[1000,700]', `booked from the shelf spool, not from the one in the other printer (${JSON.stringify(rest())})`);

  voron.progress = 0.6;
  await waitUntil(() => jobs()[0].percent === 60, 30000);
  voron.state = 'cancelled';
  voron.progress = 0;
  await waitUntil(() => rest()[1] !== 700, 30000);
  ok(JSON.stringify(rest()) === '[1000,820]', `cancelled at 60 %: 180 g used (${JSON.stringify(rest())})`);
  ok(jobs()[0].percent === 60 && jobs()[0].state === 'FAILED', `the job keeps 60 % (${JSON.stringify(jobs()[0])})`);
} finally {
  await app.stop();
  voron.srv.close();
  other.srv.close();
  fs.rmSync(app.data, { recursive: true, force: true, maxRetries: 5 });
}
