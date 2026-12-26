// Creality K2 with CFS via Moonraker (mock): CFS slots as AMS, layer, remaining time, nozzle diameter, grams per color,
// re-fetch object list (diagnostics) and models K2 / K2 Plus / K2 Pro
import fs from 'node:fs';
import http from 'node:http';
import { ok, waitUntil } from './helpers.mjs';
const L = '../layerholm/lib/';
const { createMoonraker } = await import(`${L}printers/adapters/moonraker.js`);
const { summarize } = await import(`${L}printers/printer-state.js`);
const { PRINTER_MODELS } = await import(`${L}printers/printer-types.js`);

for (const m of ['K2', 'K2PLUS', 'K2PRO']) ok(PRINTER_MODELS.includes(m), `Modell ${m} wählbar`);

const FIXTURE = JSON.parse(fs.readFileSync(new URL('./data/k2-cfs-box.json', import.meta.url), 'utf8')).calm; // rebuilt from real K2 recordings
let listCalls = 0, queryUrl = '';
/** State with the slot (letter) in the way. @param {string} filament @returns {any} */
const withCompartment = (filament) => { const st = structuredClone(FIXTURE); st.box.T1.filament = filament; return st; };
let status = withCompartment('D');
const BASE_OBJECTS = ['print_stats', 'virtual_sdcard', 'display_status', 'extruder', 'heater_bed'];
let objects = [...BASE_OBJECTS, 'box'];
const srv = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url.startsWith('/printer/objects/list')) { listCalls++; return res.end(JSON.stringify({ result: { objects } })); }
  if (req.url.startsWith('/printer/objects/query')) { queryUrl = req.url; return res.end(JSON.stringify({ result: { status } })); }
  if (req.url.startsWith('/server/history')) return res.end(JSON.stringify({ result: { jobs: [{ job_id: 7, filename: 'Teil.gcode' }] } }));
  if (req.url.startsWith('/server/files/metadata')) return res.end(JSON.stringify({ result: { size: 3561280 } })); // without print time: it comes from cur_print_data
  res.statusCode = 404;
  return res.end('{}');
}).listen(0, '127.0.0.1');
await new Promise((done) => {
  srv.once('listening', done);
});
let rep = null, multiple = true;
/** Settings of the fake printer. @returns {{ ip: string, enabled: boolean }} */
function settings() {
  return { ip: `127.0.0.1:${srv.address().port}`, enabled: true };
}
/** Remember the message of the printer. @param {any} r @returns {void} */
function report(r) {
  rep = r;
}
/** Feature "multi_slot" on or off. @returns {boolean} */
function multipleAn() {
  return multiple;
}
const mr = createMoonraker({ getConfig: settings, onReport: report, feat: multipleAn, log: { error: Function.prototype, log: Function.prototype } });
mr.start();
await waitUntil(() => rep && rep.print.ams && rep.print.ams.ams, 5000);
const p = rep.print;
const s = summarize(rep);
/**
 * Slot i of unit a.
 * @param {number} a unit
 * @param {number} i slot
 * @returns {any}
 */
function compartment(a, i) {
  return s.ams[a].trays[i];
}
ok(/box/.test(decodeURIComponent(queryUrl)), 'CFS-Objekt „box“ wird abonniert');
ok(s.ams.length === 1 && compartment(0, 0).type === 'PLA' && compartment(0, 0).color === '#72a530' && compartment(0, 1).color === '#ffffff'
  && compartment(0, 2).color === '#fff014' && compartment(0, 3).color === '#000000' && compartment(0, 3).name === '',
`CFS als AMS: ${JSON.stringify(s.ams.map((x) => x.trays.map((t) => `${t.type || '-'}${t.color || ''}`)))}`);
ok(s.nozzles[0].loaded && s.nozzles[0].loaded.ams === 0 && s.nozzles[0].loaded.slot === 4 && !s.nozzles[0].loaded.ext,
  `aktives Fach D, nicht „ext 254“: ${JSON.stringify(s.nozzles[0].loaded)}`);
ok(p.mc_percent === 14, `Fortschritt wie die Druckeranzeige (display_status): ${p.mc_percent} %`);
ok(p.mc_remaining_time === Math.round(4541 * 0.86 / 60), `Restzeit aus der geschätzten Druckzeit: ${p.mc_remaining_time} min`);
ok(p.layer_num === 1 && p.total_layer_num === 21, `Schicht ${p.layer_num}/${p.total_layer_num}`);
ok(p.nozzle_diameter === 0.4 && s.nozzles[0].diameter === 0.4, `Düsendurchmesser ${p.nozzle_diameter}`);
ok(JSON.stringify(p.filament_used_g) === '[0,0,33.61,2.63]' && p.filament_colors[2] === '#fff014',
  `Gramm je Farbe ${JSON.stringify(p.filament_used_g)} ${JSON.stringify(p.filament_colors)}`);
/** Does the app show the slot with this number (from 0) as loaded after the next poll? @param {number} n @returns {Promise<boolean>} */
async function ladeCompartment(n) {
  await waitUntil(() => rep && rep.print.ams.tray_now === String(n), 7000);
  return !!rep && rep.print.ams.tray_now === String(n);
}
// slot change: first C, then briefly no slot (during the change), then D; the app must never jump to "external" or "nothing"
status = withCompartment('C'); status.box.T1.filament_detected = 'None';
ok(await ladeCompartment(2), 'Fach C aktiv');
status = withCompartment('None'); status.extruder.target = 240; // purging: nozzle briefly to 240 °C
await waitUntil(() => rep && rep.print.nozzle_target_temper === 240, 7000);
ok(rep.print.ams.tray_now === '2' && rep.print.vt_tray.id === '254', `während des Wechsels bleibt Fach C (${rep.print.ams.tray_now})`);
status = withCompartment('D');
ok(await ladeCompartment(3), 'nach dem Wechsel Fach D');
status = withCompartment('None'); status.print_stats.state = 'standby';
ok(await ladeCompartment(255), 'Druck zu Ende und kein Fach gemeldet: nichts geladen');
status = withCompartment('D');
ok(await ladeCompartment(3), 'Wieder aktiv: Fach D');
const before = listCalls;
mr.rediscover();
await waitUntil(() => listCalls > before, 5000);
ok(listCalls > before, 'Objektliste wird auf Anforderung (Diagnose) neu geholt');
multiple = false; rep = null;
await waitUntil(() => rep && !rep.print.ams.ams, 6000);
ok(rep && !rep.print.ams.ams, 'Funktion „mehrfach“ aus: keine CFS-Fächer');

// ---------- f13n-1: the unit the app creates for these slots is named after the device, not „AMS Lite“ ----------
const { createAmsDetection } = await import(`${L}inventory/ams-detection.js`);
const { setupSchema } = await import(`${L}db/schema.js`);
const { DatabaseSync } = await import('node:sqlite');
/** Run the detection twice on a report and return the units. @param {any} report summarized message @returns {any[]} */
function detectedUnits(report) {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.prepare('DELETE FROM ams_units').run();
  /** Units the app knows now. @returns {any[]} */
  const units = () => db.prepare('SELECT * FROM ams_units').all();
  for (let i = 0; i < 2; i++) { // the second message must not create a second unit
    createAmsDetection({ db, getRow: () => ({ name: 'K2' }), notify: Boolean, prTag: () => '', unitsOf: units },
      { printerState: () => ({}), featOn: () => true }).amsSync(report, 1);
  }
  return units().filter((u) => u.type !== 'Extern').map((u) => `${u.name}/${u.type}`);
}
ok(detectedUnits(s).join() === 'CFS 1/CFS', `CFS wird als CFS angelegt: ${detectedUnits(s)}`);
ok(s.ams[0].name === 'CFS 1', `Name in der Live-Ansicht: ${s.ams[0].name}`);
/** Poll with other printer objects and return the detected units. @param {string[]} more objects of this kind @param {object} extra status @returns {Promise<string>} */
async function detectedKind(more, extra) {
  objects = [...BASE_OBJECTS, ...more]; status = { ...withCompartment('D'), box: undefined, ...extra }; multiple = true; rep = null;
  mr.rediscover();
  await waitUntil(() => rep && rep.print.ams.ams, 7000);
  return detectedUnits(summarize(rep)).join();
}
const mmu = await detectedKind(['mmu'], { mmu: { num_gates: 4, gate_material: ['PLA'], gate: 0 } });
ok(mmu === 'MMU 1/MMU', `Happy Hare wird als MMU angelegt: ${mmu}`);
const tools = await detectedKind(['extruder1', 'toolhead'], { extruder1: { temperature: 20, target: 0 }, toolhead: { extruder: 'extruder' } });
ok(tools === 'Toolchanger 1/Toolchanger', `Toolchanger: ${tools}`);
const four = await detectedKind(['extruder1', 'extruder2', 'extruder3', 'toolhead'], { toolhead: { extruder: 'extruder' } });
ok(four === 'Toolchanger 1/Toolchanger' && summarize(rep).ams[0].trays.length === 4, `vier Werkzeugköpfe (Snapmaker U1): vier Fächer: ${four}`);
mr.stop(); srv.close();
