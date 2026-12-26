// A Bambu printer reports a cancelled print at 100 % that nobody ever saw running, minutes after a finished one: over the real
// server, with the app connected and with the app restarted in between.
import { ok, startServer, client, waitUntil } from './helpers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fakeBambu } from './fake-bambu.mjs';
import { zipFiles } from '../layerholm/lib/util/zip.js';

const SERIAL = '01S00A000000001', CODE = '12345678';
const slice = '<config><plate><metadata key="index" value="1"/><metadata key="prediction" value="1800"/>'
  + '<filament id="1" type="PLA" color="#FF0000" used_g="5.34"/></plate></config>';
const card = ['part', 'part (1)', 'part (2)'].map((n) => ({ name: `${n}.gcode.3mf`, data: zipFiles([['Metadata/slice_info.config', slice]]) }));
const fake = await fakeBambu({ serial: SERIAL, code: CODE, folders: { '/cache': card, '/': [], '/model': [] } });
let report = null;
const timer = setInterval(() => { if (report) fake.report(report); }, 300);
/** What the printer says from now on. @param {string} state @param {number} percent @param {number} task @param {string} name */
const says = (state, percent, task, name) => {
  report = { command: 'push_status', gcode_state: state, mc_percent: percent, task_id: String(task), subtask_name: name, gcode_file: `${name}.gcode.3mf`,
    vt_tray: { id: '254', tray_type: 'PLA', tray_color: 'FF0000FF' } };
};

let app = await startServer({ keepData: true, env: { LH_FAST_PORTS: Object.entries(fake.ports).map(([a, b]) => `${a}:${b}`).join(',') },
  args: ['--import', new URL('./fast-clock.mjs', import.meta.url).href] });
let call = client(app.H);
const login = { name: 'chef', password: 'leftover-end-123' };
await call('POST', 'auth/setup', login);
await call('PUT', 'settings', { auto_book: 1 });
const printer = (await call('POST', 'printers', { name: 'P', active: true })).body.id;
await call('PUT', 'printer/config', { id: printer, iface: 'bambu', enabled: true, fetch: true, ip: '127.0.0.1', serial: SERIAL, code: CODE, model: 'H2C' });
/** The jobs as the app lists them. */
const jobs = async () => (await call('GET', 'printer/jobs')).body;
/** The open job of a file name, once it is there with its file. @param {string} name */
const jobOf = async (name) => {
  let job = null;
  await waitUntil(async () => { job = (await jobs()).find((j) => j.name === name && j.plates?.length); return !!job; }, 20000);
  return job;
};
/** Codes of the reasons of a job. @param {any} job */
const codes = (job) => (job?.auto_reasons || []).map((r) => r.code);

says('RUNNING', 10, 1, 'part');
await jobOf('part');
says('FINISH', 100, 1, 'part');
/** Has the app taken in the end of the first print? (A job booked at its start is not in the list.) */
const finished = () => {
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'), { readOnly: true });
  try { return !!db.prepare("SELECT 1 FROM printer_jobs WHERE name = 'part' AND state = 'FINISH'").get(); } finally { db.close(); }
};
ok(await waitUntil(finished, 20000), 'the first print is done');

says('FAILED', 100, 2, 'part (1)');
const seen = await jobOf('part (1)');
ok(seen?.state === 'FAILED' && seen.percent === null, `app connected: cancelled without progress (${seen?.state} ${seen?.percent})`);
ok(codes(seen).includes('unwatched') && !codes(seen).includes('offline'), `app connected: nobody claims it was away (${codes(seen)})`);
ok(codes(seen).includes('too_short'), `app connected: no time for a 30 minute print (${codes(seen)})`);

report = null;
app.srv.kill('SIGKILL');
app = await app.restartServer();
call = client(app.H);
await call('POST', 'auth/login', login);
says('FAILED', 100, 3, 'part (2)');
const away = await jobOf('part (2)');
ok(away?.percent === null && codes(away).includes('offline') && codes(away).includes('too_short'), `after a restart: away, and no time (${codes(away)})`);
const prints = (await call('GET', 'prints')).body;
ok(prints.every((p) => !/part \(/.test(p.name)), `neither cancelled print was booked by itself (${prints.map((p) => p.name)})`);

clearInterval(timer);
fake.stop();
await app.stop();
fs.rmSync(app.data, { recursive: true, force: true });
