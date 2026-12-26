// Diagnosis recording (lib/core/diagnosis.js) with printer stubs: Bambu (MQTT unencrypted via BAMBU_PLAIN), Klipper/Moonraker
// and OctoPrint (HTTP), Creality (WebSocket on port 9999, if free). Checked: data from the stub arrives, secrets are
// replaced, during the recording no command goes to the stubs, only one recording per printer, cancel,
// "not connected" → message, function off → 404, workshop/view only → 403. All values are made up.
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { OLD_DIAG_SECONDS, OLD_DIAG_ANSWER_FIELDS } from './legacy/german-data-slice2.mjs';
import { ok, skip, startServer, client, setFeatures, waitUntil } from './helpers.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SERIES = '01P00A391800123';
const CODE = 'a1b2c3d4';
const OCTO_KEY = 'ERFUNDENER-OCTO-KEY-4711';
const PRUSA_KEY = 'ERFUNDENER-PRUSA-KEY-0815';
const PW = crypto.randomBytes(9).toString('hex');
const SECONDS = 5;

// ---------- Bambu: small MQTT server ----------
const bambu = { publishes: [], clients: new Set() };
/** MQTT length field. */
const varLen = (n) => { const out = []; do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; out.push(d); } while (n); return Buffer.from(out); };
/** Read and answer packets from the client; returns the rest. */
function bambuPackages(buf, s) {
  while (buf.length >= 2) {
    let mul = 1, len = 0, i = 1, b;
    do { b = buf[i++]; len += (b & 127) * mul; mul *= 128; } while ((b & 128) && i < buf.length);
    if (buf.length < i + len) break;
    const type = buf[0] >> 4, body = buf.subarray(i, i + len);
    if (type === 1) s.write(Buffer.from([0x20, 2, 0, 0]));
    else if (type === 8) s.write(Buffer.from([0x90, 3, body[0], body[1], 0]));
    else if (type === 3) bambu.publishes.push({ t: Date.now(), topic: body.subarray(2, 2 + body.readUInt16BE(0)).toString() });
    else if (type === 12) s.write(Buffer.from([0xd0, 0]));
    buf = buf.subarray(i + len);
  }
  return buf;
}
const bambuSrv = net.createServer((s) => {
  let buf = Buffer.alloc(0);
  bambu.clients.add(s);
  s.on('data', (d) => { buf = bambuPackages(Buffer.concat([buf, d]), s); });
  s.on('close', () => bambu.clients.delete(s)); s.on('error', () => {});
});
await new Promise((r) => bambuSrv.listen(0, '127.0.0.1', r));
const bambuMessage = () => ({ print: { sn: SERIES, gcode_state: 'RUNNING', mc_percent: 33, nozzle_temper: 218.4, bed_temper: 60, wifi_signal: '-50dBm',
  subtask_name: 'Geschenk Oma Erna', gcode_file: '/cache/Geschenk Oma Erna.gcode.3mf', net: { info: [{ ip: 16777343, mask: 16777215 }] },
  ipcam: { rtsp_url: `rtsps://bblp:${CODE}@127.0.0.1:322/streaming/live/1` }, ssid: 'FritzBox-Mustermann', user_id: '98765432',
  info: { module: [{ name: 'ota', sw_ver: '01.08.02.00', sn: SERIES }] },
  ams: { ams: [{ id: '0', humidity: '4', tray: [{ id: '0', tray_type: 'PLA', tray_color: 'FF0000FF' }] }], tray_now: '0' } } });
/** Send a message to all connected clients (like device/<sn>/report). */
function bambuSend() {
  const t = Buffer.from(`device/${SERIES}/report`), p = Buffer.from(JSON.stringify(bambuMessage()));
  const body = Buffer.concat([Buffer.from([t.length >> 8, t.length & 255]), t, p]);
  for (const s of bambu.clients) s.write(Buffer.concat([Buffer.from([0x30]), varLen(body.length), body]));
}
const bambuTick = setInterval(bambuSend, 500);

// ---------- Klipper/Moonraker and OctoPrint: HTTP stubs that remember every request ----------
const moonLog = [], octoLog = [], prusaLog = [];
const moonSrv = http.createServer((req, res) => {
  moonLog.push({ t: Date.now(), m: req.method, u: req.url });
  res.setHeader('content-type', 'application/json');
  if (req.url.startsWith('/printer/objects/list')) return res.end(JSON.stringify({ result: { objects: ['print_stats', 'virtual_sdcard', 'extruder', 'heater_bed'] } }));
  if (req.url.startsWith('/server/webcams/list')) {
    return res.end(JSON.stringify({ result: { webcams: [{ name: 'Kamera', enabled: true, service: 'webrtc-camerastreamer', snapshot_url: '/webcam/?action=snapshot' }] } }));
  }
  if (req.url.startsWith('/printer/objects/query')) return res.end(JSON.stringify({ result: { status: { print_stats: { state: 'printing', filename: 'Kunden/Lukas Halter.gcode',
    print_duration: 100, total_duration: 120, info: {} }, virtual_sdcard: { progress: 0.5, file_path: '/home/pi/printer_data/gcodes/Kunden/Lukas Halter.gcode' },
  extruder: { temperature: 215, target: 215 }, heater_bed: { temperature: 60, target: 60 } } } }));
  if (req.url.startsWith('/server/files/metadata')) return res.end(JSON.stringify({ result: { filename: 'Kunden/Lukas Halter.gcode', estimated_time: 3600,
    thumbnails: [{ relative_path: 'Kunden/.thumbs/Lukas Halter-300x300.png' }], filament_type: 'PETG' } }));
  if (req.url.startsWith('/server/history')) return res.end(JSON.stringify({ result: { jobs: [{ job_id: 7, filename: 'Kunden/Lukas Halter.gcode', user: 'lukas' }] } }));
  return res.end(JSON.stringify({ result: {} }));
});
const octoSrv = http.createServer((req, res) => {
  octoLog.push({ t: Date.now(), m: req.method, u: req.url });
  res.setHeader('content-type', 'application/json');
  if (req.headers['x-api-key'] !== OCTO_KEY) { res.statusCode = 403; return res.end('{}'); }
  if (req.url.startsWith('/api/job')) return res.end(JSON.stringify({ state: 'Printing', job: { user: 'paula', file: { name: 'Paulas Becher.gcode', display: 'Paulas Becher.gcode',
    path: 'Paulas Becher.gcode', origin: 'local' } }, progress: { completion: 12.5, printTime: 60, printTimeLeft: 600 } }));
  if (req.url.startsWith('/api/printer')) return res.end(JSON.stringify({ state: { text: 'Printing', flags: { printing: true } },
    temperature: { tool0: { actual: 205.1, target: 205 }, bed: { actual: 55, target: 55 } } }));
  return res.end('{}');
});
const prusaSrv = http.createServer((req, res) => {
  prusaLog.push({ t: Date.now(), m: req.method, u: req.url });
  res.setHeader('content-type', 'application/json');
  if (req.headers['x-api-key'] !== PRUSA_KEY) { res.statusCode = 401; return res.end('{}'); }
  if (req.url.startsWith('/api/v1/job')) return res.end(JSON.stringify({ id: 5, state: 'PRINTING', progress: 30, time_remaining: 900, time_printing: 300,
    file: { name: 'Gerds Halter.gcode', display_name: 'Gerds Halter.gcode', path: '/usb/Gerds Halter.gcode' } }));
  if (req.url.startsWith('/api/v1/status')) return res.end(JSON.stringify({ printer: { state: 'PRINTING', temp_nozzle: 210.2, target_nozzle: 210, temp_bed: 60, target_bed: 60 },
    job: { id: 5, progress: 30 } }));
  return res.end('{}');
});
await new Promise((r) => moonSrv.listen(0, '127.0.0.1', r));
await new Promise((r) => octoSrv.listen(0, '127.0.0.1', r));
await new Promise((r) => prusaSrv.listen(0, '127.0.0.1', r));

// ---------- Creality: WebSocket server on port 9999 (fixed in the integration) ----------
const creality = { sockets: new Set(), receivedBuffers: [] };
/** Text frame from the server (without mask). */
const wsFrame = (text) => { const p = Buffer.from(text); const head = p.length < 126 ? Buffer.from([0x81, p.length]) : Buffer.from([0x81, 126, p.length >> 8, p.length & 255]);
  return Buffer.concat([head, p]); };
const crealitySrv = http.createServer();
crealitySrv.on('upgrade', (req, sock) => {
  const accept = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  creality.sockets.add(sock);
  sock.on('data', () => creality.receivedBuffers.push(Date.now()));
  sock.on('close', () => creality.sockets.delete(sock)); sock.on('error', () => {});
});
const crealityMessage = JSON.stringify({ state: 1, printProgress: 42, printLeftTime: 1800, printJobTime: 600, printFileName: '/usr/data/printer_data/gcodes/Anna Vase.gcode',
  printStartTime: 1700000000, nozzleTemp: '219.8', targetNozzleTemp: 220, bedTemp0: '60.1', targetBedTemp0: 60, hostname: 'annas-k2', model: 'F012',
  modelVersion: 'K2 Plus V1.1.2.10', mac: 'aa:bb:cc:dd:ee:02', boxsInfo: { materialBoxs: [{ type: 0, materials: [{ type: 'PLA', color: '#0FF0000', name: 'Hyper PLA' }] }] } });
let crealityTick = null;
// listen at once instead of asking first: between a free-port probe and listen() another run could take the port and the listen would hang
const crealityFree = await new Promise((r) => { crealitySrv.once('error', () => r(false)); crealitySrv.listen(9999, '127.0.0.1', () => r(true)); });
if (crealityFree) {
  crealityTick = setInterval(() => { for (const s of creality.sockets) s.write(wsFrame(crealityMessage)); }, 700);
}

const S = await startServer({ env: { BAMBU_PLAIN: String(bambuSrv.address().port), LAYERHOLM_DIAGNOSIS_SHORT: '1' } });
const api = client(S.H);
/** Set the feature switches (like 'Einstellungen › Funktionen'). */
async function toggle(f) {
  return (await setFeatures(api, f)).status;
}
/** Create and connect printers. */
async function printer(name, cfg) {
  const p = (await api('POST', 'printers', { name })).body;
  const r = await api('PUT', 'printer/config', { id: p.id, enabled: true, ...cfg });
  if (r.status !== 200) throw new Error(`${name}: ${r.status} ${JSON.stringify(r.body)}`);
  return p.id;
}
/** Wait until all named printers are connected. */
async function connected(ids) {
  return waitUntil(async () => {
    const list = (await api('GET', 'printer/list')).body;
    return ids.every((id) => (list.find((x) => x.id === id) || {}).connected);
  }, 20000, 250);
}

try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  if (crealityFree) await toggle({ creality: true });
  const ids = {
    bambu: await printer('Bambu-Attrappe', { iface: 'bambu', ip: '127.0.0.1', serial: SERIES, code: CODE, model: 'P1S' }),
    moonraker: await printer('Klipper-Attrappe', { iface: 'moonraker', ip: `127.0.0.1:${moonSrv.address().port}`, model: 'VORON' }),
    octoprint: await printer('OctoPrint-Attrappe', { iface: 'octoprint', ip: `127.0.0.1:${octoSrv.address().port}`, code: OCTO_KEY, model: 'ENDER' }),
    prusalink: await printer('PrusaLink-Attrappe', { iface: 'prusalink', ip: `127.0.0.1:${prusaSrv.address().port}`, code: PRUSA_KEY, model: 'MK4' }),
  };
  if (crealityFree) ids.creality = await printer('Creality-Attrappe', { iface: 'creality', ip: '127.0.0.1', model: 'K1' });
  else skip('Creality: Port 9999 ist belegt – ohne Creality-Attrappe');
  ok(await connected(Object.values(ids)), `alle Attrappen verbunden (${Object.keys(ids).join(', ')})`);

  // ---- start recording (all at once), a second one per printer is rejected ----
  const t0 = Date.now();
  for (const [type, id] of Object.entries(ids)) {
    const r = await api('POST', `diagnosis/${id}/start`, { seconds: SECONDS });
    ok(r.status === 200 && r.body.state === 'running' && r.body.rest_s > 0, `${type}: Aufzeichnung gestartet (${r.status} ${JSON.stringify(r.body)})`);
  }
  const duplicate = await api('POST', `diagnosis/${ids.bambu}/start`, { seconds: SECONDS });
  ok(duplicate.status === 409, `zweite Aufzeichnung für denselben Drucker → 409 (${duplicate.status})`);
  const wrong = await api('POST', `diagnosis/${ids.bambu}/start`, { seconds: 90 });
  ok(wrong.status === 400 && /60, 120 oder 300/.test(wrong.body.error || ''), `Dauer außerhalb von 60/120/300 → 400 (${wrong.status} ${JSON.stringify(wrong.body)})`);
  const run = (await api('GET', `diagnosis/${ids.bambu}`)).body;
  ok(run.state === 'running' && /^layerholm-diagnosis-bambu-p1s-\d{4}-\d{2}-\d{2}\.json$/.test(run.file_name), `Stand während der Aufzeichnung: ${JSON.stringify(run)}`);
  ok((await api('GET', `diagnosis/${ids.bambu}/file`)).status === 404, 'Datei erst nach dem Ende');
  // until all recordings are finished (instead of a fixed duration + 1.5 s)
  /** All recordings finished? */
  const done = async () => { for (const id of Object.values(ids)) if ((await api('GET', `diagnosis/${id}`)).body.state !== 'done') return false; return true; };
  await waitUntil(done, SECONDS * 1000 + 5000, 100);
  const t1 = Date.now();

  // ---- Check files ----
  const files = {};
  for (const [type, id] of Object.entries(ids)) {
    const st = (await api('GET', `diagnosis/${id}`)).body;
    const d = (await api('GET', `diagnosis/${id}/file`)).body;
    files[type] = d;
    ok(st.state === 'done' && d.format === 'layerholm-diagnosis' && d.printer.type === type && d.entries.length > 0,
      `${type}: fertig, ${d.entries && d.entries.length} Meldungen, Typ ${d.printer && d.printer.type}`);
    const txt = JSON.stringify(d);
    const secret = [SERIES, CODE, OCTO_KEY, PRUSA_KEY, '127.0.0.1', '16777343', 'Oma Erna', 'Lukas', 'lukas', 'Paula', 'paula', 'Gerds Halter', 'Gerd', 'Anna Vase',
      'annas-k2', 'FritzBox', '98765432', 'aa:bb:cc', 'Mustermann'].filter((g) => txt.includes(g));
    ok(!secret.length, `${type}: keine Geheimnisse/Namen in der Datei${secret.length ? ` – GEFUNDEN: ${secret.join(', ')}` : ''}`);
    ok(d.app_values.length >= 2 && d.adapter_settings.iface === type && /^((http:\/\/)?(IP_\d+)(:\d+)?)$/.test(d.adapter_settings.address),
      `${type}: Kopf mit Adapter-Einstellungen (${d.adapter_settings.address}) und ${d.app_values.length}× App-Werten`);
  }
  const b = files.bambu;
  const bm = b.entries.find((e) => e.data && e.data.print && e.data.print.mc_percent === 33);
  ok(bm && bm.source === 'device/SERIENNUMMER_1/report' && bm.data.print.sn === 'SERIENNUMMER_1' && bm.data.print.gcode_file === '/cache/DRUCKDATEI_1.gcode.3mf'
    && bm.data.print.ssid === 'WLAN_1' && bm.data.print.ipcam.rtsp_url.includes('ZUGANGSCODE_1@IP_'), `Bambu-Meldung angekommen und ersetzt: ${JSON.stringify(bm && bm.data.print.ipcam)}`);
  ok(b.printer.firmware_reported['print.info.module[].sw_ver'] === '01.08.02.00' && b.adapter_settings.access_code_set && b.adapter_settings.serial_number ===
    'SERIENNUMMER_1', `Bambu-Kopf: Firmware ${JSON.stringify(b.printer.firmware_reported)}, Seriennummer ${b.adapter_settings.serial_number}`);
  ok(b.app_values.some((w) => w.values.print && w.values.print.percent === 33), 'Bambu: von der App gelesene Werte zum Vergleich (Fortschritt 33 %)');
  const mm = files.moonraker.entries.find((e) => e.source.startsWith('/printer/objects/query'));
  ok(mm && mm.data.result.status.extruder.temperature === 215 && mm.data.result.status.print_stats.filename === 'ORDNER_1/DRUCKDATEI_1.gcode',
    `Moonraker-Antwort angekommen: ${JSON.stringify(mm && mm.data.result.status.print_stats)}`);
  // Camera: the camera list and the result of the check (kind and status code, without address) are included
  const wc = files.moonraker.entries.find((e) => e.source === '/server/webcams/list');
  const cc = files.moonraker.entries.find((e) => e.source === 'camera/check');
  ok(wc && wc.data.result.webcams[0].service === 'webrtc-camerastreamer', `Moonraker: Kameraliste in der Aufzeichnung (${JSON.stringify(wc && wc.data).slice(0, 100)})`);
  ok(cc && ['mjpeg', 'webrtc', 'none'].includes(cc.data.kind) && 'status' in cc.data && !JSON.stringify(cc).includes('IP_'),
    `Moonraker: Kameraprüfung in der Aufzeichnung (${JSON.stringify(cc && cc.data)})`);
  const lp = files.moonraker.entries.find((e) => e.source === 'camera/live-probe');
  ok(lp && lp.data.not_checked === true && Array.isArray(lp.data.marks) && Array.isArray(lp.data.scripts) && !JSON.stringify(lp).includes('127.0.0.1'),
    `Moonraker: Probe von Port 8000 in der Aufzeichnung (Attrappe am eigenen Rechner: nicht geprüft) ${JSON.stringify(lp && lp.data)}`);
  const om = files.octoprint.entries.find((e) => e.source === '/api/job');
  ok(om && om.data.progress.completion === 12.5 && om.data.job.user === 'BENUTZER_1' && om.data.job.file.name === 'DRUCKDATEI_1.gcode',
    `OctoPrint-Antwort angekommen: ${JSON.stringify(om && om.data.job)}`);
  const pm = files.prusalink.entries.find((e) => e.source === '/api/v1/status');
  ok(pm && pm.data.printer.temp_nozzle === 210.2 && pm.data.job.progress === 30, `PrusaLink-Antwort angekommen: ${JSON.stringify(pm && pm.data.printer)}`);
  if (files.creality) {
    const clp = files.creality.entries.find((e) => e.source === 'camera/live-probe');
    ok(clp && clp.data.not_checked === true, `Creality: Probe von Port 8000 in der Aufzeichnung (${JSON.stringify(clp && clp.data)})`);
    const cm = files.creality.entries.find((e) => e.source === 'websocket' && e.data && e.data.nozzleTemp === '219.8');
    ok(cm && cm.data.printFileName === '/usr/data/printer_data/gcodes/DRUCKDATEI_1.gcode' && cm.data.hostname === 'GERAETENAME_1' && cm.data.mac === 'MAC_1'
      && cm.data.boxsInfo.materialBoxs[0].materials[0].type === 'PLA', `Creality-Meldung angekommen: ${JSON.stringify(cm && { f: cm.data.printFileName, h: cm.data.hostname })}`);
    ok(files.creality.printer.model_reported.model === 'F012' && files.creality.printer.firmware_reported.modelVersion === 'K2 Plus V1.1.2.10',
      `Creality: Modell/Firmware gemeldet ${JSON.stringify(files.creality.printer)}`);
  }

  // ---- listen only: no commands to the stubs during the recording ----
  const imWindow = (x) => x.t >= t0 && x.t <= t1;
  ok(!bambu.publishes.filter(imWindow).length,
    `Bambu: kein PUBLISH an den Drucker während der Aufzeichnung (insgesamt ${bambu.publishes.length}: ${bambu.publishes.map((p) => p.topic)})`);
  const moonPaths = new Set(['/printer/objects/list', '/printer/objects/query', '/server/files/metadata', '/server/history/list', '/server/webcams/list']);
  const moonForeign = moonLog.filter(imWindow).filter((x) => x.m !== 'GET' || !moonPaths.has(x.u.split('?')[0]));
  const moonSeen = moonLog.filter(imWindow).length, moonText = moonForeign.length ? ` FREMD: ${JSON.stringify(moonForeign)}` : '';
  ok(moonSeen > 0 && !moonForeign.length, `Moonraker: nur die üblichen Abfragen (${moonSeen})${moonText}`);
  const octoForeign = octoLog.filter(imWindow).filter((x) => x.m !== 'GET' || !['/api/job', '/api/printer'].includes(x.u.split('?')[0]));
  ok(!octoForeign.length, `OctoPrint: nur die üblichen Abfragen${octoForeign.length ? ` FREMD: ${JSON.stringify(octoForeign)}` : ''}`);
  const prusaForeign = prusaLog.filter(imWindow).filter((x) => x.m !== 'GET' || !['/api/v1/status', '/api/v1/job'].includes(x.u.split('?')[0]));
  ok(prusaLog.filter(imWindow).length > 0 && !prusaForeign.length, `PrusaLink: nur die üblichen Abfragen${prusaForeign.length ? ` FREMD: ${JSON.stringify(prusaForeign)}` : ''}`);
  if (crealityFree) ok(!creality.receivedBuffers.filter((t) => t >= t0 && t <= t1).length, 'Creality: nichts an den Drucker gesendet während der Aufzeichnung');

  // ---- cancel ----
  ok((await api('POST', `diagnosis/${ids.moonraker}/start`, { seconds: SECONDS })).status === 200, 'neue Aufzeichnung ersetzt die fertige');
  const ab = await api('POST', `diagnosis/${ids.moonraker}/cancel`, {});
  ok(ab.status === 200 && (await api('GET', `diagnosis/${ids.moonraker}`)).body.state === 'none' && (await api('GET', `diagnosis/${ids.moonraker}/file`)).status === 404,
    'Abbrechen: keine Aufzeichnung, keine Datei');

  // ---- old request name `sekunden` (table lib/http/field-aliases.tsv, block B1): acts like `seconds`, is counted, response only with new names ----
  const OLD_USE = 'Feld POST diagnosis/*/start: sekunden';
  /** Number of uses of the old name on the status page. */
  async function used() {
    return (await api('GET', 'status')).body.legacy_use.api_paths.find((p) => p.old === OLD_USE)?.count ?? 0;
  }
  const use0 = await used();
  const viaOld = await api('POST', `diagnosis/${ids.moonraker}/start`, { [OLD_DIAG_SECONDS]: 6 });
  ok(viaOld.status === 200 && viaOld.body.seconds === 6 && viaOld.body.state === 'running',
    `altes Feld (sekunden) wirkt wie seconds (${viaOld.status} ${JSON.stringify(viaOld.body)})`);
  ok(!OLD_DIAG_ANSWER_FIELDS.some((k) => k in viaOld.body), 'Antwort trägt keinen alten Feldnamen');
  ok(await used() === use0 + 1, `Status › Alte Namen zählt den alten Namen (${await used()})`);
  await api('POST', `diagnosis/${ids.moonraker}/cancel`, {});
  const both = await api('POST', `diagnosis/${ids.moonraker}/start`, { [OLD_DIAG_SECONDS]: 9, seconds: 7 });
  ok(both.status === 200 && both.body.seconds === 7, `alt und neu zugleich: neu gilt (${JSON.stringify(both.body)})`);
  await api('POST', `diagnosis/${ids.moonraker}/cancel`, {});
  const direct = await api('POST', `diagnosis/${ids.moonraker}/start`, { seconds: 8 });
  ok(direct.status === 200 && direct.body.seconds === 8 && await used() === use0 + 2, 'Gegenprobe: neues Feld allein geht und zählt nicht (2 Nutzungen des alten Namens bisher)');
  await api('POST', `diagnosis/${ids.moonraker}/cancel`, {});

  // ---- not connected → message instead of recording ----
  const tot = await printer('Drucker aus', { iface: 'moonraker', ip: '127.0.0.1:9', model: 'VORON' });
  const nv = await api('POST', `diagnosis/${tot}/start`, {});
  ok(nv.status === 409 && /nicht verbunden/.test(nv.body.error || ''), `nicht verbunden → 409 mit Meldung: ${nv.body.error}`);
  ok((await api('GET', 'diagnosis/999')).body.state === 'none' && (await api('POST', 'diagnosis/999/start', {})).status === 404, 'unbekannter Drucker → 404');

  // ---- Permissions: workshop and view only → 403 ----
  await api('POST', 'users', { name: 'shop', password: PW, role: 'workshop' });
  await api('POST', 'users', { name: 'looker', password: PW, role: 'view' });
  await api('POST', 'auth/login', { name: 'shop', password: PW }, 'w');
  await api('POST', 'auth/login', { name: 'looker', password: PW }, 'v');
  for (const [who, spool] of [['w', 'Werkstatt'], ['v', 'Nur ansehen']]) {
    const g = await api('GET', `diagnosis/${ids.bambu}`, undefined, who);
    const p = await api('POST', `diagnosis/${ids.bambu}/start`, {}, who);
    const f = await api('GET', `diagnosis/${ids.bambu}/file`, undefined, who);
    const o = await api('POST', `diagnosis/${ids.bambu}/start`, { [OLD_DIAG_SECONDS]: 6 }, who);
    ok(g.status === 403 && p.status === 403 && f.status === 403 && o.status === 403, `${spool}: 403 (${g.status}/${p.status}/${f.status}/${o.status})`);
    ok(await used() === use0 + 2, `${spool}: abgewiesene Anfrage mit altem Feld wird nicht gezählt`);
  }

  // ---- feature off → 404 ----
  ok(await toggle({ diagnostics: false }) === 200, 'Funktion „diagnose“ ausgeschaltet');
  const out = [await api('GET', `diagnosis/${ids.bambu}`), await api('POST', `diagnosis/${ids.bambu}/start`, {}), await api('GET', `diagnosis/${ids.bambu}/file`)];
  ok(out.every((r) => r.status === 404), `Funktion aus → 404 (${out.map((r) => r.status)})`);
  ok((await api('GET', `diagnosis/${ids.bambu}`, undefined, 'w')).status === 403, 'Funktion aus, Werkstatt: weiter 403 (Rechte vor Sperre)');
  await toggle({ diagnostics: true });
  ok((await api('GET', `diagnosis/${ids.bambu}`)).status === 200, 'Funktion wieder an → 200');
} catch (e) {
  ok(false, `Ausnahme: ${e.stack || e}`);
} finally {
  clearInterval(bambuTick); if (crealityTick) clearInterval(crealityTick);
  S.stop();
  for (const s of [...bambu.clients, ...creality.sockets]) s.destroy();
  bambuSrv.close(); moonSrv.close(); octoSrv.close(); prusaSrv.close(); if (crealityFree) crealitySrv.close();
  if (process.exitCode) console.log(S.log().split('\n').filter((l) => /Fehler|Error|error/.test(l)).slice(-20).join('\n'));
}
