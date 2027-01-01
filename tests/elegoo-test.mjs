// Elegoo Centauri Carbon (local protocol SDCP, read only) against a mock built from the public descriptions of the protocol.
// The mock checks OUR reading of those descriptions, not a real device: none was available. Only 127.0.0.1 is contacted.
import http from 'node:http';
import crypto from 'node:crypto';
import { ok, waitUntil } from './helpers.mjs';
import { quiet, watcher, printThroughApp } from './printer-beta.helpers.mjs';
const L = '../layerholm/lib/';
const { createElegoo, elegooState, withoutIds } = await import(`${L}printers/adapters/elegoo.js`);
const { subscribe, keyPrinter } = await import(`${L}printers/printer-listener.js`);
const { parseWsFrame, wsFrame, WS_OP, WS_GUID } = await import(`${L}http/ws-frame.js`);

const BOARD = '0123456789abcdef0123456789abcdef';
const printer = { code: 0, current: [0], file: '', progress: 0, ticks: 0, total: 3600, attributes: true, answers: true };
const sent = []; // every text the app sent
const open = new Set();
let connections = 0;

/** Status message like the printer pushes it. @returns {string} */
const statusMessage = () => JSON.stringify({ MainboardID: BOARD, Topic: `sdcp/status/${BOARD}`, TimeStamp: 1, Status: {
  CurrentStatus: printer.current, TempOfNozzle: 214.6, TempTargetNozzle: 220, TempOfHotbed: 59.8, TempTargetHotbed: 60, TempOfBox: 31,
  PrintInfo: { Status: printer.code, CurrentLayer: 12, TotalLayer: 200, CurrentTicks: printer.ticks, TotalTicks: printer.total, Progress: printer.progress,
    Filename: printer.file, ErrorNumber: 0, TaskId: '5' } } });
/** Send a text to every open connection. @param {string} text @returns {void} */
const push = (text) => { for (const s of open) s.write(wsFrame(WS_OP.TEXT, text)); };

const srv = http.createServer((req, res) => res.writeHead(404).end());
srv.on('upgrade', (req, socket) => {
  socket.on('error', () => {});
  if (req.url !== '/websocket') return void socket.destroy();
  connections += 1;
  const accept = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}${WS_GUID}`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  open.add(socket);
  socket.on('close', () => open.delete(socket));
  let buffer = Buffer.alloc(0);
  socket.on('data', (d) => {
    buffer = Buffer.concat([buffer, d]);
    while (buffer.length >= 2) {
      const f = parseWsFrame(buffer, 65536);
      if (!('op' in f)) return;
      buffer = buffer.subarray(f.consumed);
      if (f.op !== WS_OP.TEXT) continue;
      const text = f.data.toString('utf8');
      sent.push(text);
      if (text === 'ping') socket.write(wsFrame(WS_OP.TEXT, 'pong'));
      else if (printer.answers) socket.write(wsFrame(WS_OP.TEXT, statusMessage()));
    }
  });
  if (printer.attributes) socket.write(wsFrame(WS_OP.TEXT, JSON.stringify({ Attributes: { Name: 'Werkstatt Müller', MainboardIP: '192.0.2.7',
    MainboardMAC: '00:11:22:33:44:55' }, MainboardID: BOARD, Topic: `sdcp/attributes/${BOARD}` })));
});
await new Promise((done) => srv.listen(0, '127.0.0.1', done));
const ip = `127.0.0.1:${srv.address().port}`;
/** Pushes the current status like the printer does on changes. */
const ticker = setInterval(() => { if (printer.answers) push(statusMessage()); }, 40);

const seen = watcher();
const TIMES = { pingMs: 100, askMs: 150, staleMs: 600, waitMs: 40, waitSteps: 10 };
const config = { id: 7, ip, enabled: true };
const conn = createElegoo({ getConfig: () => config, onReport: seen.remember, log: quiet, times: TIMES, intervalMs: 50, feat: () => true });
const recorded = [];
const unsubscribe = subscribe(keyPrinter(7), (source, data) => recorded.push({ source, data }));
/** Wait until the report shows this state. @param {string} state @returns {Promise<boolean>} */
const shows = (state) => seen.shows(conn, state);

Object.assign(printer, { code: 13, current: [1], file: '/local/Zahnrad.gcode', progress: 25, ticks: 900 });
conn.start();
ok(await shows('RUNNING'), 'prints');
let p = seen.last.print;
ok(p.mc_percent === 25 && p.mc_remaining_time === 45 && p.subtask_name === 'Zahnrad', `25 %, 45 min, Zahnrad (${p.mc_percent} ${p.mc_remaining_time} ${p.subtask_name})`);
ok(p.layer_num === 12 && p.total_layer_num === 200 && p.nozzle_temper === 214.6 && p.bed_target_temper === 60 && p.chamber_temper === 31, 'layer and temperatures');
ok(!p.task_id, 'no job number: it is empty at first and would create the job twice');
await waitUntil(() => sent.filter((t) => t !== 'ping').length >= 2 && sent.includes('ping'), 4000, 20);
ok(sent.includes('ping') && sent.filter((t) => t !== 'ping').length >= 2, 'ping and repeated question keep the connection');

// pause, then the end: only the printer's own word ends a print
Object.assign(printer, { code: 6, current: [1] });
ok(await shows('PAUSE'), 'paused');
Object.assign(printer, { code: 9, current: [0], file: '', progress: 0, ticks: 0 });
ok(await shows('FINISH'), 'finished');
ok(seen.last.print.mc_percent === 100 && seen.last.print.subtask_name === 'Zahnrad', 'name and 100 % stay although the printer clears them');
Object.assign(printer, { code: 0 });
await waitUntil(() => false, 300);
ok(seen.last.print.gcode_state === 'FINISH', 'idle afterwards: the end stays');

Object.assign(printer, { code: 13, current: [1], file: 'Ring.gcode', progress: 97, ticks: 3500 });
ok(await shows('RUNNING'), 'next print');
Object.assign(printer, { code: 0, current: [0], file: '', progress: 0 });
ok(await shows('IDLE'), 'at 97 % nothing is made up without finished or stopped');

Object.assign(printer, { code: 13, current: [1], file: 'Ring.gcode', progress: 40 });
ok(await shows('RUNNING'), 'prints again');
Object.assign(printer, { code: 14 });
await waitUntil(() => seen.last.print.state_unsure === true, 4000, 20);
ok(seen.last.print.gcode_state === 'RUNNING' && seen.last.print.state_unsure, 'unknown number: state stays, marked unsure');
Object.assign(printer, { code: 8, current: [0] });
ok(await shows('FAILED'), 'stopped');
ok(seen.last.print.mc_percent === 40, `stopped at 40 % (${seen.last.print.mc_percent})`);

// broken input: the connection lives on and keeps the last state
Object.assign(printer, { code: 13, current: [1], file: 'Box.gcode', progress: 10 });
ok(await shows('RUNNING'), 'prints Box');
const broken = ['{"Status":', 'null', '[1,2]', '"x"', '['.repeat(50000),
  '{"Status":{"__proto__":{"x":1},"PrintInfo":7}, "MainboardID":{}}', '{"Status":[1]}'];
for (const bad of broken) push(bad);
await waitUntil(() => false, 200);
ok(await shows('RUNNING'), 'still connected after broken messages');
ok({}.x === undefined, 'nothing written into the prototype');
const before = connections;
push(JSON.stringify({ Status: { junk: 'x'.repeat(400 * 1024) } }));
ok(await waitUntil(() => connections > before, 8000, 20), 'huge message: connection closed and opened again');
ok(await shows('RUNNING'), 'connected again');

// only "ping" and the status request ever went to the printer
ok(sent.every((t) => t === 'ping' || (JSON.parse(t).Data.Cmd === 0 && JSON.parse(t).Data.MainboardID === BOARD)), 'only ping and Cmd 0 sent');

// diagnosis: no id, name, address
const text = JSON.stringify(recorded);
const leaks = [BOARD, '192.0.2.7', 'Müller', '00:11:22'].filter((v) => text.includes(v));
ok(recorded.length > 0 && !leaks.length, 'recording without id, address and name');
ok(text.includes('TempOfNozzle') && text.includes('PrintInfo'), 'recording with the readings');
const stripped = JSON.stringify(withoutIds({ a: [{ TaskId: 1, Filename: 'f' }] }));
ok(stripped === '{"a":[{"Filename":"f"}]}', 'ids are dropped at any depth, the file name stays (the recording redacts it)');

// silence, then the connection is gone
printer.answers = false;
ok(await waitUntil(() => conn.live().status === 'error', 8000, 20), `silent: an error instead of old values (${conn.live().status})`);
printer.answers = true;
ok(await shows('RUNNING'), 'talks again');
for (const s of open) s.destroy();
ok(await shows('RUNNING'), 'reconnected after a cut');
conn.stop();

// without a first frame from the printer (paused): a clear message, nothing but ping
Object.assign(printer, { attributes: false, answers: false });
sent.length = 0;
const mute = createElegoo({ getConfig: () => config, log: quiet, times: TIMES, intervalMs: 50 });
mute.start();
ok(await waitUntil(() => /sendet noch keinen Stand/.test(mute.live().error || ''), 8000, 20), `no status: ${mute.live().error}`);
ok(sent.every((t) => t === 'ping'), 'nothing is asked without the id');
mute.stop();
Object.assign(printer, { attributes: true, answers: true });

// feature off, and no file and no camera
const off = createElegoo({ getConfig: () => config, log: quiet, times: TIMES, feat: () => false });
const count = connections;
off.start();
await waitUntil(() => false, 200);
ok(off.live().status === 'off' && connections === count, 'feature off: no connection');
off.stop();
await off.fetchFile({ name: 'x' }).then(() => ok(false, 'fetchFile'), () => ok(true, 'no print file'));
await off.snapshot().then(() => ok(false, 'snapshot'), () => ok(true, 'no camera image'));

// times that are not seconds (the resin description counts milliseconds) give no remaining time
const memo = { state: 'IDLE', file: '', percent: null, total: null };
const odd = elegooState({ CurrentStatus: 1, PrintInfo: { Status: 13, CurrentTicks: 9e8, TotalTicks: 4e9, Filename: 'a.gcode' } }, memo);
ok(odd.remaining_min === null && odd.started_s === null && odd.state === 'RUNNING', 'times in another unit: no remaining time');
unsubscribe();

// in the app: the switch, the printer card, a print from start to end
await printThroughApp({ feature: 'elegoo', card: { iface: 'elegoo', ip, enabled: true },
  start: () => Object.assign(printer, { code: 13, current: [1], file: 'Halter.gcode', progress: 30, ticks: 100 }),
  finish: () => Object.assign(printer, { code: 9, current: [0], file: '', progress: 0, ticks: 0 }) });

clearInterval(ticker);
for (const s of open) s.destroy();
srv.close();
