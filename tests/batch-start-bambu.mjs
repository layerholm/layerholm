// Shared world of the batch start tests with a Bambu printer: the app, one P1S stand-in on 127.0.0.1 with a red PLA in its AMS, and two
// sliced files for another build plate than the one entered. No real printer.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startServer, client, setFeatures, TESTS } from './helpers.mjs';
import { fakeBambu } from './fake-bambu.mjs';
import { spoolCreate } from './mqtt-stub.mjs';
import { zipBuild } from './zip-build.mjs';

const SERIAL = '01S00A000000077', CODE = 'c0ffee12';
const SLICE = '<config><plate><metadata key="index" value="1"/><filament id="1" type="PLA" color="#FF0000" used_g="4"/></plate></config>';
export const FILE = zipBuild([['Metadata/slice_info.config', SLICE], ['Metadata/plate_1.gcode', 'G28\n'], ['Metadata/plate_1.json', '{"bed_type":"textured_plate"}']]);
const REPORT_MS = 500;

/** The stand-in with a timer that reports the state in `printer` with one red PLA in the AMS. */
async function fakeWithReports() {
  const fake = await fakeBambu({ serial: SERIAL, code: CODE, folders: { '/': [], '/cache': [], '/model': [] } });
  const printer = { state: 'IDLE', job: '', task: '0', tray: 'FF0000FF', outside: '00FF00FF' };
  /** One full report. */
  const report = () => fake.report({ command: 'push_status', gcode_state: printer.state, mc_percent: printer.state === 'FINISH' ? 100 : 10,
    subtask_name: printer.job, gcode_file: printer.job ? `${printer.job}.gcode.3mf` : '', task_id: printer.task, nozzle_temper: 25, bed_temper: 25,
    nozzle_target_temper: 0, bed_target_temper: 0, nozzle_diameter: '0.4', vt_tray: { id: '254', tray_type: 'PLA', tray_color: printer.outside },
    ams: { tray_now: '255', ams: [{ id: '0', tray: [{ id: '0', tray_type: 'PLA', tray_color: printer.tray, remain: 80 }] }] } });
  fake.answer = (request) => (request.print ? { print: { ...request.print, result: 'success' } } : null);
  return { fake, printer, timer: setInterval(report, REPORT_MS) };
}

/** Create the printer with its AMS, the entered plate and two queue entries. @param {(...a: any[]) => Promise<any>} call */
async function fill(call) {
  const { id } = (await call('POST', 'printers', { name: 'P1S', active: true })).body;
  await call('PUT', 'printer/config', { id, iface: 'bambu', ip: '127.0.0.1', serial: SERIAL, code: CODE, model: 'P1S', enabled: true, live: true });
  const unit = (await call('POST', 'ams_units', { name: 'AMS', type: 'AMS 2 Pro', slots: 4, printer_id: id })).body;
  const spool = await spoolCreate(call, { manufacturer: 'Acme' });
  await call('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: spool.id });
  await call('POST', 'plates', { name: 'Bambu Smooth PEI Plate', type: 'PEI, glatt', printer_id: id, is_default: true });
  for (const name of ['Clip', 'Box']) await call('POST', `planned/upload?name=${name}.gcode.3mf`, FILE, 'a', 'application/octet-stream');
  return id;
}

/** Start the app so that the fixed ports of a printer on 127.0.0.1 lead to this stand-in. @param {{ ports: Record<string, number> }} fake */
export function startBehind(fake) {
  const map = Object.fromEntries(Object.entries(fake.ports).map(([real, port]) => [`127.0.0.1:${real}`, port]));
  return startServer({ env: { LAYERHOLM_WORKSHOP_REDIRECT: JSON.stringify(map),
    NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${pathToFileURL(path.join(TESTS, 'workshop-redirect.mjs')).href}` } });
}

/**
 * Start app and stand-in with an admin "chef".
 * @returns {Promise<{ s: any, call: (...a: any[]) => Promise<any>, fake: any, printer: Record<'state'|'job'|'task'|'tray'|'outside', string>, id: number,
 *   stop: () => Promise<void> }>}
 */
export async function startBambuBatch() {
  const { fake, printer, timer } = await fakeWithReports();
  const s = await startBehind(fake);
  const call = client(s.H);
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { queue: true, batch_start: true, live_control: true, bambu_send: true, plates: true, plate_question: true });
  const id = await fill(call);
  /** Stop everything and remove the data folder. */
  const stop = async () => {
    clearInterval(timer);
    await s.stop();
    fake.stop();
    fs.rmSync(s.data, { recursive: true, force: true, maxRetries: 5 });
  };
  return { s, call, fake, printer, id, stop };
}
