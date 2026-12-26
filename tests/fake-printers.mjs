// Stand-ins on 127.0.0.1 for the random printer sequences: Moonraker, OctoPrint, PrusaLink and Raise3D over HTTP, Creality over a
// WebSocket, Bambu through tests/fake-bambu.mjs, and a Tasmota socket. Each one shows the state of one invented machine (see machine());
// what it has told the app is remembered in `told`, so the test can judge what the app knew. No real devices.
import http from 'node:http';
import crypto from 'node:crypto';
import { fakeBambu } from './fake-bambu.mjs';
import { testGcode } from './fake-moonraker.mjs';
import { zipFiles } from '../layerholm/lib/util/zip.js';

export const KINDS = ['moonraker', 'octoprint', 'prusalink', 'raise3d', 'creality', 'bambu'];
const PUSH_MS = 40;
export const SERIAL = '01S00A000000001';
const CODE = 'c0ffee12';
const PRINTING = new Set(['printing', 'paused']);

/** The invented printer; `clock` gives the app's time. @param {string} kind @param {() => number} clock @returns {any} */
export const machine = (kind, clock) => ({ kind, clock, state: 'idle', job: null, online: true, powered: true, gap: 'none', warm: 0, percent: 0,
  told: null, previous: null, answers: 0, failedSince: 0, unsafeAt: 0, held: () => false });

/** Is the machine reachable at all? @param {any} m @returns {boolean} */
export const reachable = (m) => m.online && m.powered;
/** Temperatures of nozzle and bed, null = not reported. @param {any} m @returns {{ nozzle: any, bed: any }} */
export function temps(m) {
  const busy = PRINTING.has(m.state);
  const nozzle = { cur: busy ? 215 : m.warm || 25, tgt: busy ? 215 : 0 }, bed = { cur: busy ? 60 : 25, tgt: busy ? 60 : 0 };
  if (m.gap === 'none' || m.kind === 'bambu') return { nozzle, bed }; // Bambu sends changes only, a value never goes missing
  if (m.gap === 'targetOnly') return { nozzle: { cur: null, tgt: busy ? 215 : m.warm }, bed: { cur: null, tgt: bed.tgt } };
  return { nozzle: null, bed };
}
/** Does this state forbid switching off? @param {any} told @returns {boolean} */
export const unsafe = (told) => !!told && (PRINTING.has(told.state) || told.hot || told.missing);
/** Remember what the app is told right now. @param {any} m @returns {void} */
function remember(m) {
  const t = temps(m), list = [t.nozzle, t.bed];
  m.previous = m.told;
  m.told = { at: m.clock(), state: m.state, job: m.job?.name || null, hot: list.some((x) => x && Math.max(x.cur ?? 0, x.tgt ?? 0) > 50),
    missing: list.some((x) => !x || x.cur === null) };
  if (unsafe(m.told) && !unsafe(m.previous)) m.unsafeAt = Date.now();
  m.answers += 1;
  if (m.job && PRINTING.has(m.state)) m.job.seen += 1;
}
/** Seconds the print has been running. @param {any} m @returns {number} */
const elapsed = (m) => Math.max(1, Math.round((m.clock() - m.job.began) / 1000));
/** File name of the running or last print. @param {any} m @returns {string} */
const fileName = (m) => (m.job ? `${m.job.name}.gcode` : '');
const WORDS = {
  moonraker: { idle: 'standby', printing: 'printing', paused: 'paused', finished: 'complete', cancelled: 'cancelled', error: 'error' },
  octoprint: { printing: 'Printing', paused: 'Paused' },
  prusalink: { idle: 'IDLE', printing: 'PRINTING', paused: 'PAUSED', finished: 'FINISHED', cancelled: 'STOPPED', error: 'ERROR' },
  raise3d: { idle: 'idle', printing: 'running', paused: 'paused', finished: 'completed', cancelled: 'idle', error: 'error' },
  creality: { idle: 0, printing: 1, finished: 2, cancelled: 3, error: 4, paused: 5 },
};

/** Answer of a Moonraker path. @param {any} m @param {string} path @returns {any} */
function moonraker(m, path) {
  if (path === '/printer/objects/list') return { result: { objects: ['print_stats', 'virtual_sdcard', 'extruder', 'heater_bed'] } };
  if (path === '/server/history/list') return { result: { jobs: m.job ? [{ job_id: m.job.no, filename: fileName(m) }] : [] } };
  if (path !== '/printer/objects/query') return { result: {} };
  remember(m);
  const t = temps(m), of = (/** @type {any} */ x) => (x ? { ...(x.cur === null ? {} : { temperature: x.cur }), target: x.tgt } : {});
  const run = m.job ? elapsed(m) : 0;
  return { result: { status: { print_stats: { state: WORDS.moonraker[m.state], filename: fileName(m), total_duration: run, print_duration: run },
    virtual_sdcard: { progress: m.percent / 100 }, extruder: of(t.nozzle), heater_bed: of(t.bed) } } };
}
/** Temperature pair in the words of OctoPrint. @param {any} x @returns {any} */
const octoTemp = (x) => ({ ...(x.cur === null ? {} : { actual: x.cur }), target: x.tgt });
/** Answer of an OctoPrint path. @param {any} m @param {string} path @returns {any} */
function octoprint(m, path) {
  const busy = PRINTING.has(m.state);
  if (path === '/api/job') {
    return { state: WORDS.octoprint[m.state] || 'Operational', job: { file: m.job ? { name: fileName(m), path: fileName(m), origin: 'local' } : {} },
      progress: m.job ? { completion: m.percent, printTime: elapsed(m) } : {} };
  }
  if (path !== '/api/printer') return {};
  remember(m);
  const t = temps(m);
  return { temperature: { ...(t.nozzle ? { tool0: octoTemp(t.nozzle) } : {}), ...(t.bed ? { bed: octoTemp(t.bed) } : {}) },
    state: { text: busy ? 'Printing' : 'Operational', flags: { printing: m.state === 'printing', paused: m.state === 'paused', error: m.state === 'error' } } };
}
/** Answer of a PrusaLink path. @param {any} m @param {string} path @returns {any} */
function prusalink(m, path) {
  if (path === '/api/v1/job') return m.job ? { id: m.job.no, file: { display_name: fileName(m), refs: { download: `/usb/${fileName(m)}` } } } : {};
  if (path !== '/api/v1/status') return {};
  remember(m);
  const t = temps(m), printer = { state: WORDS.prusalink[m.state] };
  for (const [word, x] of [['nozzle', t.nozzle], ['bed', t.bed]]) if (x) Object.assign(printer, { [`temp_${word}`]: x.cur ?? undefined, [`target_${word}`]: x.tgt });
  return { printer, ...(m.job && m.state !== 'idle' ? { job: { id: m.job.no, progress: m.percent, time_printing: elapsed(m) } } : {}) };
}
/** Answer of a Raise3D path. @param {any} m @param {string} path @returns {any} */
function raise3d(m, path) {
  const t = temps(m);
  if (path === '/v1/login') return { status: 1, data: { token: 't' } };
  if (path === '/v1/printer/system') return { status: 1, data: { nozzies_num: 1 } };
  if (path === '/v1/printer/basic') return { status: 1, data: { ...(t.bed ? { heatbed_cur_temp: t.bed.cur ?? undefined, heatbed_tar_temp: t.bed.tgt } : {}) } };
  if (path === '/v1/printer/nozzle1') return { status: 1, data: t.nozzle ? { nozzle_cur_temp: t.nozzle.cur ?? undefined, nozzle_tar_temp: t.nozzle.tgt } : {} };
  if (path === '/v1/job/currentjob') {
    return { status: 1, data: m.job ? { file_name: fileName(m), job_id: m.job.no, print_progress: m.percent, printed_time: elapsed(m), total_time: 3600 } : null };
  }
  remember(m);
  return { status: 1, data: { running_status: WORDS.raise3d[m.state] } };
}
const ROUTES = { moonraker, octoprint, prusalink, raise3d };

/** HTTP stand-in of one machine; an unreachable machine drops the connection. @param {any} m @returns {Promise<any>} */
async function overHttp(m) {
  const srv = http.createServer((req, res) => {
    const { pathname } = new URL(req.url || '/', 'http://x');
    if (!reachable(m) || m.held()) return void req.socket.destroy();
    if (/\.gcode$/.test(pathname)) return void res.end(testGcode(0.4));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(ROUTES[m.kind](m, pathname)));
  });
  await new Promise((done) => srv.listen(0, '127.0.0.1', () => done(undefined)));
  const port = /** @type {any} */ (srv.address()).port;
  /** Close the server. */
  const stop = () => { srv.closeAllConnections(); srv.close(); };
  return { config: { ip: `127.0.0.1:${port}`, code: CODE }, ports: {}, stop };
}

/** WebSocket text frame from the server (unmasked). @param {string} text @returns {Buffer} */
function frame(text) {
  const body = Buffer.from(text);
  const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, body.length >> 8, body.length & 255]);
  return Buffer.concat([head, body]);
}
/** State message of the Creality firmware. @param {any} m @returns {string} */
function crealityState(m) {
  remember(m);
  const t = temps(m), out = { state: WORDS.creality[m.state], printProgress: m.percent, printFileName: m.job ? `/usr/data/${fileName(m)}` : '',
    printStartTime: m.job ? Math.round(m.job.began / 1000) : 0, printJobTime: m.job ? elapsed(m) : 0, nozzleTemp: null, targetNozzleTemp: null, bedTemp0: null,
    targetBedTemp0: null, err: { errcode: m.state === 'error' ? 7 : 0 } };
  if (t.nozzle) Object.assign(out, { nozzleTemp: t.nozzle.cur, targetNozzleTemp: t.nozzle.tgt });
  if (t.bed) Object.assign(out, { bedTemp0: t.bed.cur, targetBedTemp0: t.bed.tgt });
  return JSON.stringify(out);
}
/** Creality stand-in: upgrades to a WebSocket and pushes the state. @param {any} m @returns {Promise<any>} */
async function overWebSocket(m) {
  const open = new Set();
  const srv = http.createServer((req, res) => res.writeHead(404).end());
  srv.on('upgrade', (req, socket) => {
    socket.on('error', () => {});
    if (!reachable(m)) return void socket.destroy();
    const accept = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.on('data', () => {});
    open.add(socket);
    socket.on('close', () => open.delete(socket));
  });
  await new Promise((done) => srv.listen(0, '127.0.0.1', () => done(undefined)));
  const timer = setInterval(() => { for (const s of open) { if (m.held()) continue; if (reachable(m)) s.write(frame(crealityState(m))); else s.destroy(); } }, PUSH_MS);
  /** End every connection. */
  const stop = () => { clearInterval(timer); for (const s of open) s.destroy(); srv.close(); };
  return { config: { ip: '127.0.0.1' }, ports: { 9999: /** @type {any} */ (srv.address()).port }, stop };
}

const BAMBU_STATE = { idle: 'IDLE', printing: 'RUNNING', paused: 'PAUSE', finished: 'FINISH', cancelled: 'FAILED', error: 'FAILED' };
/** Full report of a Bambu printer. @param {any} m @returns {object} */
function bambuReport(m) {
  const t = temps(m);
  return { command: 'push_status', gcode_state: BAMBU_STATE[m.state], mc_percent: m.percent, subtask_name: m.job?.name || '', gcode_file: fileName(m),
    task_id: m.job ? String(m.job.no) : '0', gcode_start_time: m.job ? String(Math.round(m.job.began / 1000)) : '0',
    nozzle_temper: t.nozzle.cur, nozzle_target_temper: t.nozzle.tgt, bed_temper: t.bed.cur, bed_target_temper: t.bed.tgt,
    vt_tray: { id: '254', tray_type: 'PLA', tray_color: 'FF0000FF' }, ...m.ams?.() };
}
/** Print file of a Bambu job on the SD card. @param {string} name @returns {{ name: string, data: Buffer }} */
function project(name) {
  const slice = '<config><plate><metadata key="index" value="1"/><filament id="1" type="PLA" color="#FF0000" used_g="4"/></plate></config>';
  return { name: `${name}.gcode.3mf`, data: zipFiles([['Metadata/slice_info.config', slice]]) };
}
/** Bambu stand-in (tests/fake-bambu.mjs) that pushes the full state while reachable. @param {any} m @returns {Promise<any>} */
async function overMqtt(m) {
  const card = [], fake = await fakeBambu({ serial: SERIAL, code: CODE, folders: { '/cache': card, '/': [], '/model': [] } });
  fake.answer = () => null;
  const timer = setInterval(() => {
    fake.fault.closeOnConnect = !reachable(m);
    fake.fault.mqttSilent = !reachable(m);
    if (m.job && !card.some((f) => f.name.startsWith(`${m.job.name}.`))) card.push(project(m.job.name));
    if (reachable(m) && !m.held() && fake.report(bambuReport(m))) remember(m); // told only if the app listens
  }, PUSH_MS);
  /** Stop pushing and close the stand-in. */
  const stop = () => { clearInterval(timer); fake.stop(); };
  return { config: { ip: '127.0.0.1', serial: SERIAL, code: CODE }, ports: fake.ports, stop };
}

/** Start the stand-in of a machine. @param {any} m @returns {Promise<{ config: any, ports: Record<string, number>, stop: () => void }>} */
export function startMock(m) {
  if (m.kind === 'creality') return overWebSocket(m);
  return m.kind === 'bambu' ? overMqtt(m) : overHttp(m);
}

/** Tasmota socket with power measurement; `switched(on)` is told about every switching command. @param {(on: boolean) => void} switched */
export async function tasmota(switched) {
  const plug = { on: true };
  const srv = http.createServer((req, res) => {
    const command = decodeURIComponent((req.url || '').split('cmnd=')[1] || '').replace(/\+/g, ' ');
    if (/^Power O(n|ff)/i.test(command)) { plug.on = /^Power On/i.test(command); switched(plug.on); }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(/^Status/.test(command) ? { StatusSNS: { ENERGY: { Power: plug.on ? 120 : 0, Total: 1 } } } : { POWER: plug.on ? 'ON' : 'OFF' }));
  });
  await new Promise((done) => srv.listen(0, '127.0.0.1', () => done(undefined)));
  /** Close the server. */
  const stop = () => { srv.closeAllConnections(); srv.close(); };
  return { address: `tasmota:127.0.0.1:${/** @type {any} */ (srv.address()).port}`, plug, stop };
}
