// The demand of the queue never counts a spool of another colour: the missing colour is its own row with its name, and "record a print" does
// not suggest the spool either. Own server, invented data.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client } from './helpers.mjs';

const app = await startServer({ keepData: true });
const call = client(app.H);

/** G-code with slicer data, all PLA. @param {Array<[number, string]>} list [grams, colour] @returns {string} */
const gcode = (list) => [`; filament used [g] = ${list.map((f) => f[0]).join(',')}`, `; filament_type = ${list.map(() => 'PLA').join(';')}`,
  `; filament_vendor = ${list.map(() => '"Bambu Lab"').join(';')}`, `; filament_colour = ${list.map((f) => f[1]).join(';')}`,
  '; estimated printing time (normal mode) = 1h 0m 0s', 'G28', ''].join('\n');

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const red = (await call('POST', 'spools', { manufacturer: 'Bambu Lab', material: 'PLA', color: 'Rot', color_hex: '#FF0000', weight_g: 1000, price: 25,
    status: 'opened' })).body;
  const file = gcode([[200, '#FF0000'], [50, '#000000'], [400, '#0000FF']]);
  await call('POST', 'planned/upload?name=three.gcode', file, 'a', 'application/octet-stream');
  const needs = (await call('GET', 'planned')).body.needs;
  /** The demand row of a colour name. @param {string} label */
  function row(label) {
    return needs.find((/** @type {any} */ n) => n.label.endsWith(label));
  }
  ok(row('Rot')?.need_g === 200 && row('Rot').missing_g === 0, `red: only what the file needs in red (${JSON.stringify(needs)})`);
  ok(row('Schwarz')?.missing_g === 50 && row('Blau')?.missing_g === 400, 'black and blue are missing, each with its name');

  const dir = path.join(app.data, 'printfiles', 'Drucke');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'blue.gcode'), gcode([[100, '#0000FF']]));
  const shown = (await call('GET', 'printfiles/blue.gcode')).body.plates[0].filaments[0];
  ok(shown.best === null, `record a print: no spool of another colour is preselected (${shown.best})`);
  ok(shown.candidates.find((/** @type {any} */ c) => c.spool_id === red.id)?.other_color === true, 'the red spool is marked as another colour');
} catch (err) {
  ok(false, `stopped: ${err.stack}`);
} finally {
  await app.stop();
  fs.rmSync(app.data, { recursive: true, force: true, maxRetries: 5 });
}
