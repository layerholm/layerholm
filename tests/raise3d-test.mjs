// Raise3D Pro2 (local, read-only) against a mock of the printer: signature login, state, progress, remaining time, both nozzles,
// bed, file, errors, expired token, wrong password, feature switch, diagnostic listener and "read-only".
// The mock answers with reconstructed values following the Remote Access API description (not data from a real device).
// A real printer is never contacted: the test server only listens on 127.0.0.1.
import http from 'node:http';
import crypto from 'node:crypto';
import { ok, waitUntil } from './helpers.mjs';
const L = '../layerholm/lib/';
const { createRaise3D } = await import(`${L}printers/adapters/raise3d.js`);
const { summarize } = await import(`${L}printers/printer-state.js`);
const { PRINTER_MODELS, PRINTER_TYPES } = await import(`${L}printers/printer-types.js`);
const { subscribe: lists, keyHttp } = await import(`${L}printers/printer-listener.js`);
const { baseUrl } = await import(`${L}printers/adapters/common.js`);

const PASSWORD = 'secret-access-4711';
for (const m of ['PRO2', 'PRO2PLUS']) ok(PRINTER_MODELS.includes(m), `Modell ${m} wählbar`);
ok(PRINTER_TYPES.raise3d.port === 10800 && PRINTER_TYPES.raise3d.feature === 'raise3d' && PRINTER_TYPES.raise3d.controls.length === 0 && PRINTER_TYPES.raise3d.send === null,
  'Typ: Port 10800, eigener Schalter, keine Steuerung, kein Senden');

/** Mock responses; the tests change them between queries. */
const state = {
  running: 'running', token: 'tok-1', bed: { heatbed_cur_temp: 59.6, heatbed_tar_temp: 60 },
  left: { nozzle_cur_temp: 214.8, nozzle_tar_temp: 215 }, right: { nozzle_cur_temp: 187, nozzle_tar_temp: 0 },
  job: { file_name: 'Local/Zahnrad-Satz.gcode', print_progress: 42.5, printed_layer: 85, total_layer: 200, printed_time: 1800, total_time: 4200, remaining_time: 2400,
    job_id: '8f3a', job_status: 'running' },
  system: { model: 'Pro2', nozzies_num: 2, machine_name: 'Werkstatt-Pro2', firmware_version: '1.9.0' },
};
const log = [];            // every request: method + path (with query)
let loginError = false, expired = false;
/** Response in the Raise3D format. @param {http.ServerResponse} res @param {any} data @returns {void} */
const ok200 = (res, data) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ status: 1, data })); };
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  log.push(`${req.method} ${req.url}`);
  if (req.method !== 'GET') { res.statusCode = 405; return res.end('{}'); }
  if (u.pathname === '/v1/login') {
    const sign = u.searchParams.get('sign'), time = u.searchParams.get('timestamp');
    const expected = crypto.createHash('md5').update(crypto.createHash('sha1').update(`password=${PASSWORD}&timestamp=${time}`).digest('hex')).digest('hex');
    if (loginError || sign !== expected) {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ status: 0, error: { code: 1, msg: 'sign error' } }));
    }
    return ok200(res, { token: state.token });
  }
  if (u.searchParams.get('token') !== state.token || expired) { res.statusCode = 401; return res.end('{}'); }
  switch (u.pathname) {
    case '/v1/printer/runningstatus': return ok200(res, { running_status: state.running });
    case '/v1/printer/basic': return ok200(res, { ...state.bed, fan_cur_speed: 100 });
    case '/v1/printer/nozzle1': return ok200(res, state.left);
    case '/v1/printer/nozzle2': return ok200(res, state.right);
    case '/v1/printer/system': return ok200(res, state.system);
    case '/v1/job/currentjob': return ok200(res, state.job);
    default: res.statusCode = 404; return res.end('{}');
  }
}).listen(0, '127.0.0.1');
await new Promise((done) => { srv.once('listening', done); });

let rep = null, toggle = true, code = PASSWORD;
const mute = { error: Function.prototype, log: Function.prototype };
/** Address of the fake. @returns {string} */
function ip() { return `127.0.0.1:${srv.address().port}`; }
/** Settings of the fake printer. @returns {{ ip: string, code: string, enabled: boolean }} */
function settings() { return { ip: ip(), code, enabled: true }; }
/** Settings with the correct password. @returns {{ ip: string, code: string, enabled: boolean }} */
function richtig() { return { ip: ip(), code: PASSWORD, enabled: true }; }
/** Remember a message. @param {any} r @returns {void} */
function remember(r) { rep = r; }
/** Feature switch: only "raise3d", per test state. @param {string} k @returns {boolean} */
function switchedOn(k) { return k === 'raise3d' && toggle; }
/** Feature always on. @returns {boolean} */
function immerAn() { return true; }
const r3 = createRaise3D({ getConfig: settings, onReport: remember, feat: switchedOn, log: mute });
const belongs = [];
const logout = lists(keyHttp(baseUrl(ip(), PRINTER_TYPES.raise3d.port)), (source, data) => belongs.push({ origin: source, data: data }));
r3.start();
await waitUntil(() => rep && rep.print.gcode_state === 'RUNNING', 5000);
let p = rep.print, s = summarize(rep);

ok(r3.live().status === 'connected', 'connected');
ok(p.gcode_state === 'RUNNING' && p.mc_percent === 43, `druckt, 43 % (${p.gcode_state} ${p.mc_percent})`);
ok(p.mc_remaining_time === 40, `Restzeit 40 min (${p.mc_remaining_time})`);
ok(p.layer_num === 85 && p.total_layer_num === 200, 'Schicht 85 von 200');
ok(p.subtask_name === 'Zahnrad-Satz' && /Zahnrad-Satz\.gcode$/.test(p.gcode_file), `Datei „${p.subtask_name}“`);
ok(p.task_id === 'r8f3a', 'Auftragsnummer');
ok(s.nozzles.length === 2, 'zwei Düsen');
const links = s.nozzles.find((z) => z.id === 1), right = s.nozzles.find((z) => z.id === 0);
ok(links.temp.cur === 214 || links.temp.cur === 215, `Düse links Ist ${links.temp && links.temp.cur}`);
ok(links.temp.tgt === 215 && right.temp.cur === 187 && right.temp.tgt === null, 'Düse links Soll 215, Düse rechts 187 ohne Soll');
ok(s.bed && s.bed.cur === 59.6 && s.bed.tgt === 60, `Bett ${s.bed && s.bed.cur}/${s.bed && s.bed.tgt}`);
ok(Math.round(s.print.nozzle_temp) === 215, 'Gesamtstand: Düsentemperatur der linken Düse');

// Read-only: GET on known paths only, the password never goes over the wire
const ALLOWED = ['/v1/login', '/v1/printer/runningstatus', '/v1/printer/basic', '/v1/printer/nozzle1', '/v1/printer/nozzle2', '/v1/printer/system', '/v1/job/currentjob'];
ok(log.length > 0 && log.every((z) => z.startsWith('GET ') && ALLOWED.includes(z.split(' ')[1].split('?')[0])), 'nur GET auf lesende Pfade der Liste');
ok(log.every((z) => !z.includes(PASSWORD)), 'Passwort steht in keiner Anfrage (nur die Signatur)');
ok(log.filter((z) => z.includes('/v1/login')).length === 1, 'einmal angemeldet, Token weiterverwendet');
ok(log.filter((z) => z.includes('/v1/printer/system')).length === 1, 'Systeminfo nur einmal');

// Diagnostic listener: receives the responses, but paths without token
ok(belongs.some((g) => g.origin === '/v1/job/currentjob' && g.data && g.data.file_name), 'Mithörer bekommt die Auftragsantwort');
ok(belongs.every((g) => !String(g.origin).includes('token') && !JSON.stringify(g.data).includes(state.token)), 'Mithörer sieht weder Token noch Signatur');
ok(belongs.every((g) => !String(g.origin).includes('/v1/login')), 'Anmeldung wird nicht aufgezeichnet');
logout();

// Idle and error each with a fresh connection (the running one would hold on to the end of the print)
/** Start a fresh connection and wait for the first report. @param {(r: any) => boolean} condition @returns {Promise<{ r: any, awaitReport: () => any }>} */
async function fresh(condition) {
  let last = null;
  /** Remember the last message. @param {any} x @returns {void} */
  function lokal(x) { last = x; }
  const r = createRaise3D({ getConfig: richtig, onReport: lokal, feat: immerAn, log: mute });
  r.start();
  await waitUntil(() => last && condition(last), 5000);
  r.stop();
  return { r, awaitReport: () => last };
}
state.running = 'idle'; state.job = null;
const empty = (await fresh((x) => x.print.gcode_state === 'IDLE')).awaitReport();
ok(empty.print.gcode_state === 'IDLE' && empty.print.mc_percent === null && empty.print.subtask_name === '', 'bereit: kein Fortschritt, keine Datei');
state.running = 'error';
const broken = (await fresh((x) => x._error)).awaitReport();
ok(/Fehler/.test(broken._error || '') && broken.print.gcode_state === 'IDLE', 'Fehlerzustand gemeldet, Zustand bereit');
state.running = 'completed';
state.job = { file_name: 'Fertig.gcode', print_progress: 100, printed_layer: 50, total_layer: 50, printed_time: 600, total_time: 600, remaining_time: 0, job_id: 3 };
const finished = (await fresh((x) => x.print.gcode_state === 'FINISH')).awaitReport();
ok(finished.print.gcode_state === 'FINISH' && finished.print.mc_percent === 100 && finished.print.mc_remaining_time === null, 'fertig: 100 %, keine Restzeit');

// expired token: new login, query works
const before = log.filter((z) => z.includes('/v1/login')).length;
state.token = 'tok-2'; state.running = 'running';
state.job = { file_name: 'Halter.gcode', print_progress: 10, printed_layer: 5, total_layer: 50, printed_time: 60, total_time: 600, remaining_time: 540, job_id: 9 };
await waitUntil(() => rep && rep.print.subtask_name === 'Halter', 9000);
ok(rep.print.subtask_name === 'Halter' && log.filter((z) => z.includes('/v1/login')).length > before, 'Token abgelaufen → neu angemeldet, Stand wieder da');

// wrong password: rejected, no constant retrying
code = 'wrong';
r3.restart();
await waitUntil(() => r3.live().status === 'rejected', 5000);
const toLogin = log.length;
ok(r3.live().status === 'rejected' && /Zugriffspasswort/.test(r3.live().error || ''), `falsches Passwort → rejected (${r3.live().error})`);
ok(!JSON.stringify(r3.live()).includes('wrong') && !JSON.stringify(r3.live()).includes(PASSWORD), 'Passwort steht nicht im Live-Stand');
await new Promise((t) => setTimeout(t, 400)); // a retry right away would be on the wire within this time
ok(log.length === toLogin, 'nach Ablehnung keine weiteren Versuche sofort');
r3.stop();

// feature off: stays off, queries nothing
toggle = false; code = PASSWORD;
const logLenBefore = log.length;
r3.restart();
await new Promise((t) => setTimeout(t, 300)); // switched on it would ask at once
ok(r3.live().status === 'off' && log.length === logLenBefore, 'Funktion „raise3d“ aus → Anbindung aus, keine Anfrage');
r3.stop();

// no file, no camera image
await r3.fetchFile({ name: 'x' }).then(() => ok(false, 'fetchFile müsste ablehnen'), () => ok(true, 'Druckdatei wird nicht geholt'));
await r3.snapshot().then(() => ok(false, 'snapshot müsste ablehnen'), () => ok(true, 'kein Kamerabild über diese Anbindung'));

// a single-nozzle printer (nozzies_num 1): query the left nozzle only
state.system = { nozzies_num: 1 }; toggle = true;
log.length = 0; rep = null;
const r1 = createRaise3D({ getConfig: richtig, onReport: remember, feat: immerAn, log: mute });
r1.start();
await waitUntil(() => rep && rep.print.gcode_state === 'RUNNING', 5000);
ok(!log.some((z) => z.includes('nozzle2')) && summarize(rep).nozzles.length === 1, 'eine Düse: nozzle2 wird nicht abgefragt');
r1.stop();

srv.close();
