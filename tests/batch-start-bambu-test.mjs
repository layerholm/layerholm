// Batch start on a Bambu printer: without the answer about the build plate nothing is sent; a sliced .gcode.3mf goes over FTPS and is
// started over MQTT, the same way as a single start; a transfer that breaks off is shown as "unklar". Stand-in on 127.0.0.1.
// Run: node tests/batch-start-bambu-test.mjs
import { ok, waitUntil } from './helpers.mjs';
import { bedMark } from './fake-moonraker.mjs';
import { startBambuBatch, FILE } from './batch-start-bambu.mjs';

/** The stand-in reports every half second: after this the app has read the change. */
const REPORTED_MS = 2000;
const world = await startBambuBatch();
const { call, fake, printer, id } = world;
/** What the batch window shows. @returns {Promise<any>} */
const view = async () => (await call('GET', 'queue/batch')).body;
/** Wait until the printer is proposed. @returns {Promise<any>} the window */
async function proposed() {
  let v;
  ok(await waitUntil(async () => { v = await view(); return v.printers.length === 1; }, 30000, 300), `proposed (${JSON.stringify(v)})`);
  ok(await waitUntil(async () => (await call('GET', `printer/live?id=${id}`)).body.ams?.length === 1, 30000, 100), 'the AMS is reported');
  return v;
}
/** Confirm the proposal and wait for the end of the run. @param {any} v @param {boolean} plate answer about the plate @returns {Promise<any>} the row */
async function start(v, plate = true) {
  const rows = v.printers.map((r) => ({ printer_id: r.printer_id, entry_id: r.entry.id, spools: r.spools_key, bed: r.bed,
    warnings: r.warnings.map((w) => w.key), bed_clear: true, bed_plate: plate }));
  const sent = await call('POST', 'queue/batch', { rows, rev: v.rev, gap_s: 0, own_risk: true });
  ok(sent.status === 200, `accepted (${sent.status} ${JSON.stringify(sent.body)})`);
  let run;
  ok(await waitUntil(async () => { run = (await view()).run; return !run.active && !run.rows.some((r) => r.state === 'sending'); }, 60000, 300), 'the run ends');
  return run.rows[0];
}
/** The start commands the printer got. */
const commands = () => fake.requests.filter((r) => r.print?.command === 'project_file');

try {
  const first = await proposed();
  ok(/Liegt die drauf\?/.test(first.printers[0].plate.question), `the plate is asked about (${JSON.stringify(first.printers[0].plate)})`);
  ok(first.printers[0].plate.type === 'Textured PEI Plate', 'the plate is named, not its value in the file');
  let row = await start(first, false);
  ok(row.state === 'refused' && /Druckplatte ist nicht bestätigt/.test(row.note), `without the answer not started (${row.state}: ${row.note})`);
  ok(!Object.keys(fake.stored).length, 'and no file was sent');

  row = await start(await proposed());
  ok(row.state === 'started', `started (${row.state}: ${row.note})`);
  const names = Object.keys(fake.stored);
  ok(names.length === 1 && names[0].endsWith('.gcode.3mf') && fake.stored[names[0]].equals(FILE), `the file is on the printer (${names})`);
  const [command] = commands();
  ok(commands().length === 1 && command.print.param === 'Metadata/plate_1.gcode' && command.print.ams_mapping.join() === '0', `one start command (${JSON.stringify(command)})`);
  ok(command.print.bed_levelling === true && command.print.timelapse === false, 'with levelling, without time-lapse');

  /** Another print ran to its end on the printer, too short to be seen running. */
  const short = (/** @type {string} */ task) => Object.assign(printer, { state: 'FINISH', job: `Short${task}`, task });
  Object.assign(printer, { state: 'RUNNING', job: 'Clip', task: '1' });
  ok(await waitUntil(async () => (await view()).printers.length === 0 && /RUNNING/.test((await call('GET', `printer/live?id=${id}`)).text), 30000, 300), 'printing');
  printer.state = 'FINISH';
  // ---- refused before the transfer: the reason and "not started", never "unclear" ----
  // the red filament now sits on the external holder: the app sees it, the start needs it in the AMS
  Object.assign(printer, { tray: '0000FFFF', outside: 'FF0000FF' });
  let v = await proposed();
  row = await start(v);
  ok(row.state === 'refused' && /Nicht im AMS: PLA #FF0000/.test(row.note), `not in the AMS (${row.state}: ${row.note})`);
  ok(commands().length === 1, 'and nothing was started');
  Object.assign(printer, { tray: 'FF0000FF', outside: '00FF00FF' });
  ok(await waitUntil(async () => (await call('GET', `printer/live?id=${id}`)).body.ams?.[0]?.trays[0].color === '#ff0000', 30000, 200), 'the red roll is back in the AMS');

  // ---- a single start whose upload is overtaken by another print ----
  v = await proposed();
  // the upload takes long: meanwhile another print runs on the printer, and the app hears of it
  /** Confirms the transfer only after the app has heard of the other print. @param {() => void} done */
  fake.fault.storHold = (done) => {
    short('7');
    setTimeout(done, REPORTED_MS);
  };
  const entry = v.printers[0].entry.id;
  const single = await call('POST', `planned/${entry}/send`, { printer_id: id, start: true, bed_clear: true, own_risk: true,
    bed: await bedMark(call, entry, id) });
  ok(single.status === 409 && single.body.reason === 'bed' && commands().length === 1, `uploaded, not started (${single.status} ${single.body.error})`);
  delete fake.fault.storHold;

  v = await proposed();
  fake.fault.storFull = true;
  row = await start(v);
  ok(row.state === 'unknown', `a broken transfer is unclear (${row.state}: ${row.note})`);
  ok(commands().length === 1, 'and nothing was started');
} finally {
  await world.stop();
}
console.log('batch-start-bambu: passed');
