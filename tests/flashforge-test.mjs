// Flashforge Adventurer 5M / AD5X (local HTTP interface, read only) against a mock built from the public descriptions of the answer.
// The mock checks OUR reading of those descriptions, not a real device: none was available. Only 127.0.0.1 is contacted.
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, waitUntil } from './helpers.mjs';
import { quiet, watcher, printThroughApp } from './printer-beta.helpers.mjs';
const L = '../layerholm/lib/';
const { createFlashforge, withoutPrivate } = await import(`${L}printers/adapters/flashforge.js`);
const { summarize } = await import(`${L}printers/printer-state.js`);
const { subscribe, keyPrinter } = await import(`${L}printers/printer-listener.js`);

const SERIAL = 'SNTEST0001', CODE = 'c0de1234';
/** One slot of the material station. */
const slot = (slotId, materialName, materialColor, hasFilament = true) => ({ slotId, materialName, materialColor, hasFilament });
/** Answer of an idle printer. */
const ready = () => ({ status: 'ready', printFileName: '', printProgress: 0, printLayer: 0, targetPrintLayer: 0, estimatedTime: 0, printDuration: 0,
  rightTemp: 25, rightTargetTemp: 0, platTemp: 24, platTargetTemp: 0, chamberTemp: 0, errorCode: '', name: 'Werkstatt Müller', ipAddr: '192.0.2.7',
  macAddr: '00:11:22:33:44:55', flashRegisterCode: 'REGCODE1', location: 'Keller' });
const printer = { detail: ready(), raw: null };
const requests = [];
const srv = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    requests.push({ line: `${req.method} ${req.url}`, body });
    res.setHeader('content-type', 'application/json');
    if (printer.raw !== null) return res.end(printer.raw);
    const given = JSON.parse(body || '{}');
    if (given.serialNumber !== SERIAL || given.checkCode !== CODE) return res.end('{"code":1,"message":"Access code is different"}');
    res.end(JSON.stringify({ code: 0, message: 'Success', detail: printer.detail }));
  });
});
await new Promise((done) => srv.listen(0, '127.0.0.1', done));
const ip = `127.0.0.1:${srv.address().port}`;

const seen = watcher();
const config = { id: 9, ip, serial: SERIAL, code: CODE, enabled: true };
// no other switch is needed for the colours
const conn = createFlashforge({ getConfig: () => config, onReport: seen.remember, log: quiet, intervalMs: 30, feat: (k) => k === 'flashforge' });
const recorded = [];
const unsubscribe = subscribe(keyPrinter(9), (source, data) => recorded.push({ source, data }));
/** Wait until the report shows this state. @param {string} state @returns {Promise<boolean>} */
const shows = (state) => seen.shows(conn, state);
/** Change some fields of the answer. @param {object} fields @returns {void} */
const set = (fields) => { printer.detail = { ...printer.detail, ...fields }; };

set({ status: 'printing', printFileName: 'Zahnrad.gcode.3mf', printProgress: 0.45, printLayer: 50, targetPrintLayer: 100, estimatedTime: 3600,
  printDuration: 1800, rightTemp: 209, rightTargetTemp: 210, platTemp: 58, platTargetTemp: 60,
  matlStationInfo: { currentSlot: 2, slotCnt: 4, slotInfos: [slot(1, 'PETG', '#4CAAF8'), slot(2, 'PLA', '#FFFFFF'), slot(3, '', '', false), slot(4, 'PLA', '#F82D29')] } });
conn.start();
ok(await shows('RUNNING'), 'prints');
let p = seen.last.print;
ok(p.mc_percent === 45 && p.mc_remaining_time === 60 && p.subtask_name === 'Zahnrad.gcode.3mf', `45 %, 60 min (${p.mc_percent} ${p.mc_remaining_time} ${p.subtask_name})`);
ok(p.layer_num === 50 && p.total_layer_num === 100 && p.nozzle_temper === 209 && p.bed_target_temper === 60 && p.chamber_temper === null, 'layer and temperatures');
const trays = summarize(seen.last).ams[0].trays;
ok(trays.length === 4 && trays[0].type === 'PETG' && /4CAAF8/i.test(trays[0].color) && !trays[2].type && p.ams.tray_now === '1', `four slots: ${JSON.stringify(trays)}`);

set({ status: 'canceling' });
await waitUntil(() => seen.last.print.state_unsure === true, 4000, 20);
ok(seen.last.print.gcode_state === 'RUNNING', '"canceling" also shows up while pausing: no end');
set({ status: 'pause', estimatedTime: 3000 });
ok(await shows('PAUSE') && seen.last.print.mc_remaining_time === null, 'paused: the frozen remaining time is not shown');
set({ status: 'error', errorCode: 'E0001' });
await waitUntil(() => /E0001/.test(conn.live().error || ''), 4000, 20);
ok(seen.last.print.gcode_state === 'PAUSE', 'error while printing: shown, not booked as failed');
set({ status: 'completed', errorCode: '', printProgress: 0, estimatedTime: 0 });
ok(await shows('FINISH') && seen.last.print.mc_percent === 100, 'completed: 100 % although the printer reports 0');
set(ready());
await waitUntil(() => false, 200);
ok(seen.last.print.gcode_state === 'FINISH', 'ready afterwards: the end stays');
set({ status: 'printing', printFileName: 'Ring.gcode', printProgress: 0.98 });
ok(await shows('RUNNING'), 'next print');
set(ready());
ok(await shows('IDLE'), 'at 98 % nothing is made up without completed or cancel');
set({ status: 'printing', printFileName: 'Ring.gcode', printProgress: 0.3 });
ok(await shows('RUNNING'), 'prints again');
set({ status: 'cancel' });
ok(await shows('FAILED') && seen.last.print.mc_percent === 30, 'cancel: failed at 30 %');

// only one request exists, and it goes to /detail
ok(requests.every((r) => r.line === 'POST /detail' && Object.keys(JSON.parse(r.body)).sort().join() === 'checkCode,serialNumber'), 'only POST /detail');

// diagnosis: no name, address, code or serial number
const text = JSON.stringify(recorded);
const leaks = ['Müller', 'Keller', '192.0.2.7', '00:11:22', 'REGCODE1', SERIAL, CODE].filter((v) => text.includes(v));
ok(recorded.length > 0 && !leaks.length, `recording without private fields ${leaks}`);
ok(text.includes('platTemp') && !('detail' in withoutPrivate({ code: 1, message: 'x' })), 'recording with the readings');

// broken answers
for (const raw of ['<html>', 'null', '{"code":0}', '{"code":0,"detail":7}', '{"code":5,"message":"x"}', `{"x":"${'x'.repeat(300 * 1024)}"}`, '['.repeat(100000)]) {
  printer.raw = raw;
  ok(await waitUntil(() => conn.live().status === 'error', 8000, 20), `broken answer is an error: ${raw.slice(0, 20)} → ${conn.live().error}`);
  printer.raw = null;
  conn.restart();
  ok(await waitUntil(() => conn.live().status === 'connected', 8000, 20), 'connected again');
}
set({ status: 'something-new' });
await waitUntil(() => seen.last.print.state_unsure === true, 4000, 20);
ok(!['FINISH', 'RUNNING'].includes(seen.last.print.gcode_state), `unknown word claims nothing (${seen.last.print.gcode_state})`);
printer.raw = '{"code":-2,"message":"Lan mode error"}';
ok(await waitUntil(() => /Nur LAN/.test(conn.live().error || ''), 8000, 20), 'LAN mode off: says what to do');
printer.raw = null;
conn.stop();

// wrong code, feature off, no file, no camera
const wrong = createFlashforge({ getConfig: () => ({ ...config, code: 'nope' }), log: quiet, intervalMs: 30 });
wrong.start();
ok(await waitUntil(() => wrong.live().status === 'rejected', 8000, 20), 'wrong code: rejected');
ok(!wrong.live().error.includes('nope') && !wrong.live().error.includes(SERIAL), 'no secret in the message');
wrong.stop();
const off = createFlashforge({ getConfig: () => config, log: quiet, intervalMs: 30, feat: () => false });
const count = requests.length;
off.start();
await waitUntil(() => false, 200);
ok(off.live().status === 'off' && requests.length === count, 'feature off: no request');
await off.fetchFile({ name: 'x' }).then(() => ok(false, 'fetchFile'), () => ok(true, 'no print file'));
await off.snapshot().then(() => ok(false, 'snapshot'), () => ok(true, 'no camera image'));
unsubscribe();

// in the app: switch, printer card, a print from start to end, the code is never sent to the browser
await printThroughApp({ feature: 'flashforge', card: { iface: 'flashforge', ip, serial: SERIAL, code: CODE, enabled: true },
  start: () => set({ ...ready(), status: 'printing', printFileName: 'Halter.gcode', printProgress: 0.3, printDuration: 100 }),
  finish: () => set({ status: 'completed', printProgress: 0 }),
  /** What the browser and the data base hold afterwards. @param {Function} call @param {{ data: string }} server @returns {Promise<void>} */
  after: async (call, server) => {
    ok(!JSON.stringify(await call('GET', 'printer/config')).includes(CODE), 'the access code never goes to the browser');
    const [listed] = (await call('GET', 'printers')).filter((x) => x.iface === 'flashforge');
    ok(listed.serial === SERIAL && !listed.login && (await call('GET', 'printer/config')).serial === SERIAL, 'the card shows the serial number in its field');
    // a version before this type takes the row for a Bambu printer: without "serial" it counts as not set up and sends nothing
    const db = new DatabaseSync(path.join(server.data, 'layerholm.db'), { readOnly: true });
    const stored = db.prepare("SELECT serial, login FROM printers WHERE iface = 'flashforge'").get();
    db.close();
    ok(stored.serial === null && stored.login === SERIAL, 'an older version finds no serial number');
    await call('PUT', 'printer/config', { id: listed.id, iface: 'flashforge', ip, serial: listed.serial, login: '', enabled: true });
    ok((await call('GET', 'printer/config')).serial === SERIAL, 'saving the card again keeps the serial number');
  } });
srv.closeAllConnections();
srv.close();
