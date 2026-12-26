// A spool without colour code (p16a-3): queue and print suggestion compare it by the colour of its name (the one of the colour dot), nothing is
// stored from it, a name the app does not know is said, and the automatic booking is no bolder than before. Own server, invented data.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';

const app = await startServer({ keepData: true });
const call = client(app.H);

/** G-code with slicer data: PETG of another maker, 40 g. @param {string} color @returns {string} */
const gcode = (color) => ['; filament used [g] = 40', '; filament_type = PETG', '; filament_vendor = Anderswo', `; filament_colour = ${color}`,
  '; estimated printing time (normal mode) = 1h 0m 0s', 'G28', ''].join('\n');
/** A spool without colour code. @param {string} color @returns {Promise<any>} */
const newSpool = async (color) => (await call('POST', 'spools', { manufacturer: 'Prusament', material: 'PETG', color, weight_g: 1000, price: 25,
  status: 'opened', remaining_g: 630 })).body;
/** Plan a file for the queue. @param {string} name @param {string} color */
const plan = (name, color) => call('POST', `planned/upload?name=${name}`, gcode(color), 'a', 'application/octet-stream');
/** The demand of the queue for one colour. @param {string} color @returns {Promise<any>} */
const need = async (color) => (await call('GET', 'planned')).body.needs.find((n) => n.color_hex.toLowerCase() === color || n.need_g === 40);

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const black = await newSpool('Schwarz'), odd = await newSpool('Fantasie');
  ok(!black.color_hex && !odd.color_hex, 'both spools have no colour code');
  await plan('Black.gcode', '#000000');
  const covered = await need('#000000');
  ok(covered.known && covered.have_g === 630 && covered.missing_g === 0, `queue: the black spool counts (${JSON.stringify(covered)})`);
  await call('DELETE', `planned/${(await call('GET', 'planned')).body.items[0].id}`);
  await plan('Green.gcode', '#00ff00');
  const missing = await need('#00ff00');
  ok(missing.missing_g === 40 && missing.no_code.length === 1 && missing.no_code[0].includes('Fantasie'),
    `queue: only the spool with an unknown name is named (${JSON.stringify(missing)})`);

  const dir = path.join(app.data, 'printfiles', 'Drucke');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'black.gcode'), gcode('#000000'));
  const shown = (await call('GET', 'printfiles/black.gcode')).body.plates[0].filaments[0];
  ok(shown.best === black.id, `capture: the black spool is suggested (${JSON.stringify(shown)})`);

  const printer = (await call('GET', 'printers')).body[0];
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  const job = Number(db.prepare(`INSERT INTO printer_jobs (task_key, name, state, started_at, ended_at, printer_id, file_name)
    VALUES ('k', 'k', 'FINISH', '2026-11-28T08:00:00Z', '2026-11-28T09:00:00Z', ?, 'black.gcode')`).run(printer.id).lastInsertRowid);
  db.prepare("INSERT INTO job_events (job_id, ts, kind, title) VALUES (?, '2026-11-28T08:00:00Z', 'start', 'Start')").run(job);
  db.close();
  const reasons = (await call('GET', 'printer/jobs')).body.find((j) => j.id === job).auto_reasons;
  ok(reasons.some((r) => ['no_spool', 'uncertain'].includes(r.code)), `automatic booking: no spool picked by name (${JSON.stringify(reasons)})`);
  ok((await call('GET', `spools/${black.id}`)).body.color_hex === null, 'nothing is stored: the spool still has no colour code');
} catch (err) {
  ok(false, `stopped: ${err.stack}`);
} finally {
  await app.stop();
}
