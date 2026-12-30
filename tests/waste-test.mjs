// Flush and prime tower over the API of a running app (feature "waste"): off by default, read from the print file after capturing,
// spool and costs unchanged, values by hand, rebooking, older prints on a click, overview, reviews and export.
// Invented files and data, own server with an empty temp data folder.
import fs from 'node:fs';
import path from 'node:path';
import { ok } from './helpers.mjs';
import { serverWithData, TODAY } from './period-data.mjs';
import { zipBuild } from './zip-build.mjs';

const GCODE = ['M83', 'T0', 'G1 X1 E10', '; FLUSH_START', 'G1 E30', '; FLUSH_END', 'T1', '; WIPE_TOWER_START', 'G1 X2 E5', '; WIPE_TOWER_END',
  'G1 X2 E15'].join('\n');
const SLICE = `<config><plate><metadata key="index" value="1"/>
  <filament id="1" type="PLA" color="#FFFFFF" used_g="40" used_m="13" used_for_object="true"/>
  <filament id="2" type="PETG" color="#000000" used_g="20" used_m="6" used_for_object="true"/></plate></config>`;
const FILE = zipBuild([['Metadata/slice_info.config', SLICE], ['Metadata/plate_1.gcode', GCODE]]);
const YEAR = TODAY.slice(0, 4), MONTH = TODAY.slice(0, 7);

const { S, printerId, send, get } = await serverWithData('lh-waste-', (db, printer) => {
  db.exec(`INSERT INTO spools (id, manufacturer, material, color, price, weight_g, remaining_g) VALUES (1, 'M', 'PLA', 'Weiß', 20, 1000, 1000),
    (2, 'M', 'PETG', 'Schwarz', 30, 1000, 1000);
    INSERT INTO prints (id, printer_id, name, date, grams, cost_total, file_name) VALUES (90, ${printer}, 'Older', '${TODAY}', 60, 1, 'older.gcode.3mf');
    INSERT INTO print_items (print_id, spool_id, label, grams, cost) VALUES (90, 1, 'PLA', 40, 0.8), (90, 2, 'PETG', 20, 0.6)`);
});
const folder = path.join(S.data, 'printfiles', 'Drucke');
fs.mkdirSync(folder, { recursive: true });
for (const name of ['fresh.gcode.3mf', 'older.gcode.3mf', 'early.gcode.3mf']) fs.writeFileSync(path.join(folder, name), FILE);

/** The print with this id. @param {number} id */
const print = async (id) => (await get(`prints?id=${id}`)).j[0];
/** Flush, tower and source per position. @param {number} id */
const values = async (id) => (await print(id)).items.map((/** @type {any} */ i) => [i.flush_g, i.tower_g, i.waste_source]);
/** Wait until a check holds (the file is read after the answer). @param {() => Promise<boolean>} check */
async function until(check) {
  for (let i = 0; i < 100; i++) { if (await check()) return true; await new Promise((r) => { setTimeout(r, 50); }); }
  return false;
}
/** Capture a print with both spools. @param {string} file */
const capture = async (file) => (await send('POST', 'prints', { printer_id: printerId, name: file, date: TODAY, duration_s: 3600, result: 'good', file_name: file,
  delete_file: false, items: [{ spool_id: 1, grams: 40, filament: 1 }, { spool_id: 2, grams: 20, filament: 2 }] })).j;
/** Remaining grams of the spools. */
const stock = async () => (await get('spools')).j.sort((/** @type {any} */ a, /** @type {any} */ b) => a.id - b.id).map((/** @type {any} */ s) => s.remaining_g);
/** Equal as JSON? */
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);
/** The print export as text. */
const csv = async () => (await get('export/prints.csv')).j.toString('utf8');

try {
  const off = await capture('early.gcode.3mf');
  ok((await get('insights')).j.waste === undefined && !/Spülung/.test(await csv()), 'factory default: no waste in overview or export');
  ok((await send('POST', 'waste/scan', {})).j.running === false, 'feature off: no look-up starts');
  ok(same(await values(off.id), [[null, null, null], [null, null, null]]), 'feature off: the file is not read');

  await send('PUT', 'settings', { ui: { features: { waste: true } } });
  const before = await stock();
  const added = await capture('fresh.gcode.3mf');
  ok(await until(async () => (await values(added.id))[0][0] !== null), 'the file is read after capturing');
  ok(same(await values(added.id), [[30, 0, 'file'], [0, 5, 'file']]), `shares of the file (${JSON.stringify(await values(added.id))})`);
  ok(same(await stock(), [before[0] - 40, before[1] - 20]) && added.cost.material === 1.4 && (await print(added.id)).grams === 60,
    'stock, material cost and grams are those of the booking: waste is a part, never added');

  ok((await send('POST', 'waste/scan', {})).s === 200, 'look-up of older prints starts');
  ok(await until(async () => !(await get('waste/scan')).j.running), 'look-up ends');
  ok(same(await values(90), [[30, 0, 'file'], [0, 5, 'file']]), 'the older print is filled in, matched by grams');
  ok((await get('waste/scan')).j.found === 2, 'counts both older prints');

  const items = (await print(added.id)).items;
  const over = await send('PUT', `prints/${added.id}`, { waste: [{ id: items[0].id, flush_g: '30', tower_g: '10,1' }] });
  ok(over.s === 400 && /höchstens so viel wie der Verbrauch/.test(over.j.error), `more than used is refused (${over.s})`);
  await send('PUT', `prints/${added.id}`, { waste: [{ id: items[0].id, flush_g: '12,5', tower_g: '' }, { id: items[1].id, flush_g: '', tower_g: '' }] });
  ok(same(await values(added.id), [[12.5, 0, 'hand'], [null, null, 'unknown']]), 'typed by hand; both empty = not known');
  const foreign = await send('PUT', `prints/90`, { waste: [{ id: items[0].id, flush_g: 1 }] });
  ok(foreign.s === 404, `a position of another print is refused (${foreign.s})`);

  const spools = (await print(90)).items;
  await send('PUT', 'prints/90', { items: [{ id: spools[0].id, spool_id: 1, grams: 20 }] });
  ok(same((await values(90))[0], [15, 0, 'estimate']), `rebooking with half the grams halves the waste (${JSON.stringify((await values(90))[0])})`);

  const gone = await send('DELETE', 'prints/90');
  await send('POST', `trash/${gone.j.trash_id}/restore`, {});
  ok(same(await values(90), [[15, 0, 'estimate'], [0, 5, 'file']]), `deleted and restored from the trash: the values come back (${JSON.stringify(await values(90))})`);

  const w = (await get('insights')).j.waste;
  // known: the two older prints (the look-up also filled the one captured while the feature was off); the new one has an unknown position
  ok(w.prints === 3 && w.known_prints === 2 && w.flush_g === 57.5 && w.tower_g === 10, `overview: ${w.known_prints} of ${w.prints}, ${w.flush_g} + ${w.tower_g} g`);
  ok(w.months[0].name === MONTH && w.materials.length === 2 && w.printers[0].name === 'Testdrucker' && w.eur > 0 && w.share_pct > 0, 'month, printer, material, euros, share');
  ok((await get(`review?year=${YEAR}`)).j.waste.flush_g === 57.5, 'year review');
  ok((await get(`monthreview?month=${MONTH}`)).j.waste.tower_g === 10, 'month review');

  const lines = (await csv()).split(/\r?\n/);
  ok(/Spülung g;Wischturm g;Abfall €/.test(lines[0]), 'export has the columns');
  ok(lines.some((l) => l.includes(';Older;') && /;15;5;0,/.test(l)), `export: sums of a fully known print (${lines.find((l) => l.includes('Older'))})`);
  ok(lines.some((l) => l.includes('fresh.gcode.3mf') && /;;;$/.test(l)), 'export: a print with an unknown position stays empty');
} finally {
  await S.stop();
}
