// Screenshots for the guides (booklets/images/desk-*.jpg and mob-*.jpg), only with invented sample data.
//
// What happens:
//   1. A separate Layerholm starts on 127.0.0.1 (free port, empty data folder in temp, without Telegram bot), plus a real guest gateway
//      (own process, own data folder in temp). Guests exist only there: they are invited via the app and redeem the link.
//   2. A test admin with a random password is created, the sample data (lib/core/demo.js) is loaded and extended by
//      more invented entries (print wishes from guests, purchase receipt, repair, accessories, hotends ...).
//   3. Two Bambu printers are attached to an MQTT dummy (unencrypted via BAMBU_PLAIN, as in tests/h2c-hotends-test.mjs):
//      an H2C with two AMS 2 Pro, an AMS HT and a filament switch (printing right now) and a P1S with AMS (finished).
//      No real printer, no network service: everything stays on this machine.
//   4. Chrome (headless) opens every page in the "light" appearance as PC (1440 × 900), phone (390 × 844) or tablet
//      (1180 × 820) and saves it sharp (deviceScaleFactor 2) as JPEG under booklets/images/ (desk-*, mob-*, tab-*). Settings and
//      dialogs on the PC are saved as a readable excerpt. The Telegram images (tg-one/tg-two) are a light
//      replica with invented messages (no real chat).
//   5. Afterwards server, gateway, dummy and Chrome are ended and the temp folders are deleted.
//
// Usage:  node tools/guide-images.mjs            (all images of the setup and manual booklets)
//          node tools/guide-images.mjs --showcase   (sharp images vdesk-/vmob-* for the booklet "Layerholm presented")
//          node tools/guide-images.mjs stock ams    (only images whose name contains one of the words)
//          node tools/guide-images.mjs start-       (only the images of the quick start booklet, tools/guide-images-quickstart.mjs)
//          node tools/guide-images.mjs --check      (no images: seeds the same data, opens every shot and reports old addresses, values and
//                                                    missing buttons; exit code 1 on a problem. Run by tests/guide-images-test.mjs)
//          --full   (do not shrink images to a maximum width: PC 1700, tablet 1400, phone 780 px; the default is to shrink)
// Environment: CHROME=<path to Chrome/Chromium>; without it tools/find-chrome.mjs searches itself (Windows, macOS, Linux)
import { spawn } from 'node:child_process';
import { abortInstall, treeKill, treeSpawn } from './process-tree.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { run, start as startGuestGateway } from '../tests/gateway-helpers.mjs';
import { chromePath } from './find-chrome.mjs';
import { featureShots, seedFeatureData } from './guide-images-features.mjs';
import { databaseProblems, seedProblems, shotProblems } from './guide-images-check.mjs';
import { newerShots, seedNewerData, seedSmallStock } from './guide-images-newer.mjs';
import { quickstartImages } from './guide-images-quickstart.mjs';
import { scale } from './guide-images-size.mjs';
import { DRAWN, laterFeatures, seedSteps, stepShots } from './guide-images-steps.mjs';
import { normalizeArgs, envValue } from './legacy-flags.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'layerholm');
const OUT = envValue('IMAGES_OUT') || path.join(ROOT, 'booklets', 'images');
const CHROME = chromePath(); // ends with a message (exit code 2) if there is no Chrome
// --showcase: only the sharp images for the booklet "Layerholm presented" (vdesk-/vmob-*); without it: only the others
const ARGS = normalizeArgs(process.argv.slice(2));
const ONLY_V = ARGS.includes('--showcase');
// --full: do not shrink images (otherwise a maximum width applies per device, tools/guide-images-size.mjs)
const FULL = ARGS.includes('--full');
// --check: no image files; every address and value is checked against the running server and the source
const CHECK = ARGS.includes('--check');
const FILTER = ARGS.filter((a) => !['--showcase', '--full', '--check'].includes(a));
/** What did not work (old address, missing button, refused request): listed at the end, the exit code is 1. */
const PROBLEMS = [];
/** Report a problem and go on, so that one run shows all of them. @param {string} text @returns {void} */
const problem = (text) => { PROBLEMS.push(text); console.warn(`  ! ${text}`); };
/** Requests of this script to the gateway (for the route check). */
const GATEWAY_CALLS = [];
// JPEG quality of the setup/manual images; the manual must stay below 16,000,000 bytes
const QUALITY = 68;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// All images sharp: deviceScaleFactor 2, embedded unchanged in the PDF (Chrome takes over the JPEG data without recompressing)
// Narrow PC window: the text stays readable at the image width of the manual
const DESK = { width: 1100, height: 850, scale: 2, mobile: false };
const MOB = { width: 390, height: 844, scale: 2, mobile: true };
const TAB = { width: 1180, height: 820, scale: 2, mobile: true, tablet: true }; // tablet landscape (only for single images)
// For the booklet "Layerholm presented": sharp (deviceScaleFactor 2, half the pixel size in the PDF) and exactly in the format of the frames
const VDEV = {
  vdesk: { width: 1440, height: 900, scale: 2, mobile: false },
  vmob: { width: 390, height: 844, scale: 2, mobile: true },
};

// ====================================================================================================================
// MQTT dummy for Bambu printers: answers CONNECT/SUBSCRIBE/PING and sends each subscribed serial number its state
// ====================================================================================================================
const SERIES_H2C = '0AA00A000000001', SERIES_P1S = '01P00A000000002'; // made up
const packTemp = (cur, tgt) => (tgt << 16) | cur;
// Compartments: [material, kind, color code, remaining %, manufacturer, color name]; seedLater() puts the same spools into the compartment in the app
const tray = (id, [type, name, color, remain, , , k = 0.02]) => ({ id: String(id), tray_type: type, tray_sub_brands: name, tray_color: `${color}FF`,
  remain, nozzle_temp_min: type === 'PETG' ? '230' : '190', nozzle_temp_max: type === 'PETG' ? '260' : '230', k, n: 1, tray_uuid: '0'.repeat(32) });
const COMPARTMENTS = {
  h2c: { 0: [['PLA', 'PLA Basic', '000000', 62, 'Bambu Lab', 'Schwarz'], ['PLA', 'PLA Basic', 'FFFFFF', 88, 'Bambu Lab', 'Weiß'],
    ['PLA', 'PLA Matte', '9B9EA0', 35, 'Bambu Lab', 'Ash Grey'], ['PLA', 'PLA Silk', 'D4AF37', 71, 'SUNLU', 'Gold']],
  1: [['PETG', 'PETG HF', '1F4FA3', 54, 'Bambu Lab', 'Blau'], ['PETG', 'PETG HF', 'FA6831', 91, 'Bambu Lab', 'Orange'],
    ['PLA', 'PLA Basic', 'C8102E', 23, 'Bambu Lab', 'Rot'], ['PLA', 'PLA Basic', 'F9A800', 100, 'Bambu Lab', 'Gelb']],
  128: [['ASA', 'ASA', '1D1D24', 77, 'Polymaker', 'Galaxy Black', 0.03]] },
  p1s: { 0: [['PLA', 'PolyTerra PLA', '2F5D3A', 44, 'Polymaker', 'Forest Green'], ['PETG', 'PETG', '8A8D8F', 67, 'SUNLU', 'Grau'],
    ['PLA', 'PLA+', 'F9A800', 12, 'Filament Unger', 'Signalgelb']] },
};
const trays = (list) => list.map((t, i) => tray(i, t));
const HOTENDS = [[0, 0.4, 'HS01'], [1, 0.4, 'HH01'], [16, 0.4, 'HS01'], [18, 0.4, 'HH01'], [19, 0.6, 'HS01'], [20, 0.2, 'HS00']];
const hotendSn = (id) => `BEISPIEL${String(id).padStart(4, '0')}`;
const startedAt = Date.now();
/** State of the H2C: printing, right PLA from AMS 1 compartment 2, left PETG from AMS 2 compartment 1. */
function reportH2C() {
  const pct = Math.min(99, 46 + Math.floor((Date.now() - startedAt) / 600000));
  return { print: {
    gcode_state: 'RUNNING', mc_percent: pct, mc_remaining_time: 83, layer_num: 112, total_layer_num: 240, subtask_name: 'Vogelhaus mit Dach',
    gcode_file: 'Vogelhaus mit Dach.3mf', print_error: 0, hms: [],
    ams: { ams_exist_bits: '3', tray_now: '1', ams: [
      { id: '0', info: '2003', humidity: '4', humidity_raw: '17', temp: '27.5', dry_time: 0, tray: trays(COMPARTMENTS.h2c[0]) },
      { id: '1', info: '2103', humidity: '5', humidity_raw: '12', temp: '29.0', dry_time: 0, tray: trays(COMPARTMENTS.h2c[1]) },
      { id: '128', info: '2003', humidity: '5', humidity_raw: '9', temp: '55.0', dry_time: 95, tray: trays(COMPARTMENTS.h2c[128]) },
    ] },
    vir_slot: [],
    device: {
      extruder: { state: 0x10, info: [{ id: 0, snow: (0 << 8) | 1, temp: packTemp(218, 220) }, { id: 1, snow: (1 << 8) | 0, temp: packTemp(249, 250) }] },
      nozzle: { exist: HOTENDS.reduce((m, [id]) => m + 2 ** id, 0), src_id: 255, tar_id: 255,
        info: HOTENDS.map(([id, diameter, type]) => ({ id, diameter, type, sn: hotendSn(id), wear: 0, p_t: id < 2 ? 1843200 + id * 360000 : 72000, tm: 350 })) },
      bed: { info: { temp: packTemp(65, 65) } }, ctc: { info: { temp: 38 } },
      fila_switch: { info: 1, out: [0, 1] },
    },
  } };
}
/** State of the P1S: print finished, AMS with four spools. */
function reportP1S() {
  return { print: {
    gcode_state: 'FINISH', mc_percent: 100, mc_remaining_time: 0, layer_num: 180, total_layer_num: 180, subtask_name: 'Kabelclips 10er',
    gcode_file: 'Kabelclips 10er.3mf', print_error: 0, hms: [], nozzle_temper: 34, nozzle_target_temper: 0, bed_temper: 41, bed_target_temper: 0,
    nozzle_diameter: '0.4', chamber_temper: 26,
    ams: { ams_exist_bits: '1', tray_now: '255', ams: [{ id: '0', humidity: '3', humidity_raw: '22', temp: '24.0',
      tray: [...trays(COMPARTMENTS.p1s[0]), { id: '3', tray_type: '', tray_color: '00000000', remain: -1 }] }] },
    vt_tray: { id: '254', tray_type: 'TPU', tray_sub_brands: 'TPU 95A', tray_color: '101010FF', remain: -1 },
  } };
}
const REPORTS = { [SERIES_H2C]: reportH2C, [SERIES_P1S]: reportP1S };
/**
 * Remaining length of an MQTT packet in the variable encoding (7 bits per byte, top bit = one more follows).
 * @param {number} n length
 * @returns {Buffer}
 */
const varLen = (n) => { const out = []; do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; out.push(d); } while (n); return Buffer.from(out); };
const mqttClients = new Map(); // socket → serial number
/**
 * Read the length of an MQTT packet from byte 1.
 * @param {Buffer} buf
 * @returns {{ len: number, i: number }} remaining length and start of the content
 */
function mqttLength(buf) {
  let mul = 1, len = 0, i = 1, b;
  do { b = buf[i++]; len += (b & 127) * mul; mul *= 128; } while ((b & 128) && i < buf.length);
  return { len, i };
}
/**
 * Answer one packet of the printer dummy: CONNECT → CONNACK, SUBSCRIBE → SUBACK (and remember the serial number), PING → PONG.
 * @param {number} type packet type
 * @param {Buffer} body content
 * @param {net.Socket} s
 * @returns {void}
 */
function mqttAnswer(type, body, s) {
  if (type === 1) s.write(Buffer.from([0x20, 2, 0, 0]));
  if (type === 12) s.write(Buffer.from([0xd0, 0]));
  if (type !== 8) return;
  const tl = body.readUInt16BE(2), topic = body.subarray(4, 4 + tl).toString();
  const m = /^device\/([^/]+)\/report$/.exec(topic);
  if (m) mqttClients.set(s, m[1]);
  s.write(Buffer.from([0x90, 3, body[0], body[1], 0]));
}
/**
 * Answer all complete packets in the buffer; the incomplete rest stays for the next data.
 * @param {Buffer} buf
 * @param {net.Socket} s
 * @returns {Buffer} rest
 */
function mqttPackets(buf, s) {
  while (buf.length >= 2) {
    const { len, i } = mqttLength(buf);
    if (buf.length < i + len) break;
    mqttAnswer(buf[0] >> 4, buf.subarray(i, i + len), s);
    buf = buf.subarray(i + len);
  }
  return buf;
}
const mqtt = net.createServer((s) => {
  let buf = Buffer.alloc(0);
  s.on('data', (d) => { buf = mqttPackets(Buffer.concat([buf, d]), s); });
  s.on('close', () => mqttClients.delete(s)); s.on('error', () => {}); // dummy: a broken connection is no error
});
/**
 * Send the current report of their printer to all connected clients (every second).
 * @returns {void}
 */
function mqttSend() {
  for (const [s, serial] of mqttClients) {
    const rep = REPORTS[serial]; if (!rep) continue;
    const t = Buffer.from(`device/${serial}/report`), p = Buffer.from(JSON.stringify(rep()));
    const body = Buffer.concat([Buffer.from([t.length >> 8, t.length & 255]), t, p]);
    s.write(Buffer.concat([Buffer.from([0x30]), varLen(body.length), body]));
  }
}

// ====================================================================================================================
// Start Layerholm and fill it with sample data
// ====================================================================================================================
/**
 * Find a free port on 127.0.0.1.
 * @returns {Promise<number>}
 */
const freePort = () => new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-images-'));
/** Longest wait for the browser to quit */
const QUIT_WAIT_MS = 3000;
const DATA = path.join(TMP, 'data'), PROFILE = path.join(TMP, 'chrome');
fs.mkdirSync(DATA); fs.mkdirSync(PROFILE);
let srv = null, chrome = null, ticker = null, gateway = null;
const PW = crypto.randomBytes(12).toString('hex');
let H = '';
const jar = {};
/** Sessions of the guests in the gateway (name in lower case → cookie). */
const GJAR = {};
/** Password of the invented guests (only this throw-away gateway). */
const GUEST_PW = 'Lila-Pinguin-Tanzt-77!';
/**
 * Call the Layerholm API (one session per account in the cookie jar); errors are only reported so that the images are made anyway.
 * @param {string} m method
 * @param {string} p path below /api/
 * @param {any} [body]
 * @param {string} [who] account in the cookie jar
 * @returns {Promise<any>} answer (JSON or text)
 */
async function api(m, p, body, who = 'a') {
  const headers = { 'content-type': 'application/json', cookie: jar[who] || '', origin: H };
  const r = await fetch(`${H}/api/${p}`, { method: m, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0];
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  if (r.status >= 400) problem(`${m} ${p}: ${r.status} ${typeof j === 'string' ? j.slice(0, 160) : JSON.stringify(j).slice(0, 160)}`);
  return j;
}
/**
 * Send a file to the app as the admin (the raw upload of the queue).
 * @param {string} p path below /api/
 * @param {Buffer} body file content
 * @returns {Promise<any>} answer
 */
async function upload(p, body) {
  const headers = { 'content-type': 'application/octet-stream', cookie: jar.a || '', origin: H };
  const r = await fetch(`${H}/api/${p}`, { method: 'POST', headers, body: new Uint8Array(body) });
  const answer = await r.json();
  if (r.status >= HTTP_ERROR) problem(`POST ${p}: ${r.status} ${JSON.stringify(answer).slice(0, MESSAGE_CHARS)}`);
  return answer;
}
/**
 * Start the printer dummy and Layerholm (with a network lock and its own data folder) and wait until it answers.
 * @returns {Promise<void>}
 */
async function startApp() {
  await new Promise((r) => mqtt.listen(0, '127.0.0.1', r));
  ticker = setInterval(mqttSend, 1000);
  const gatewayData = path.join(TMP, 'gateway');
  fs.mkdirSync(gatewayData);
  run(gatewayData, {}, '--create-key');
  gateway = await startGuestGateway(gatewayData);
  if (!gateway.running) throw new Error(`Gateway does not start:\n${gateway.log().slice(-LOG_REST)}`);
  const port = await freePort();
  H = `http://127.0.0.1:${port}`;
  // Network lock and HMS dummy as in the tests: really no network service
  const lock = `--import=${pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'network-block.mjs')).href}`;
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', lock, 'server.js'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: DATA, NO_BOT: '1', BAMBU_PLAIN: String(mqtt.address().port), LAYERHOLM_SETUP_CODE: '0',
      LAYERHOLM_HMS_URL: 'http://127.0.0.1:9/hms-off', GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: path.join(TMP, 'gateway', 'sync-key.json'),
      GATEWAY_INTERVAL_MS: GATEWAY_TICK } });
  let log = ''; srv.stdout.on('data', (d) => { log += d; }); srv.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 80; i++) { try { await fetch(`${H}/api/auth/state`); return; } catch { await sleep(250); } }
  throw new Error(`Server does not start:\n${log.slice(-2000)}`);
}

const FEATURES_ON = ['nfc', 'humidity', 'library', 'timelapse', 'extra_camera', 'what_costs', 'expense_share', 'progress', 'wishes',
  'customers', 'invoicing', 'yearly_list', 'per_person', 'tablet', 'shipments', 'guest_link', 'guest_gateway', 'product_stock', 'job_slip'];
const day = (back) => new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
/**
 * Create sample data: base data, accounts, printers on the dummy, wishes, hotends, accessories, repair.
 * @returns {Promise<{ h2c: any, p1s: any }>} the two printers
 */
async function seed() {
  await seedBasics();
  const printer = await seedPrinter();
  await seedWishes();
  await seedWorkshop(printer.p1s);
  return printer;
}
/**
 * Account Alex, sample data, the sales usage kind with all features shown; accounts workshop and view only (guests come via the gateway).
 * @returns {Promise<void>}
 */
async function seedBasics() {
  await api('POST', 'auth/setup', { name: 'Alex', password: PW });
  // The pictures make their own invoices, finished parts and queue: the sample data leaves these features alone while they are off
  await api('PUT', 'settings', { ui: { features: { invoicing: false, product_stock: false, queue: false, printer_timeline: false } } });
  await api('POST', 'demo/seed', {});
  await sampleDevicesRelease();
  await api('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true });
  const st = await api('GET', 'settings');
  const features = { ...((st.ui || {}).features || {}) };
  for (const f of FEATURES_ON) features[f] = true;
  features.queue = true; // on by default, switched off above only for the sample data
  await api('PUT', 'settings', { ui: { ...(st.ui || {}), features }, biz_name: 'Werkstatt Muster (Beispiel)', biz_phone: '01234 567890',
    color_alarms: [{ material: 'PLA', color: 'Schwarz', min: 200, unit: 'g' }] });
  // Accounts: workshop, view only (all invented)
  await api('POST', 'users', { name: 'Sam', password: PW, role: 'workshop' });
  await api('POST', 'users', { name: 'Familie', password: PW, role: 'view' });
}
/**
 * The sample printers become ordinary ones, so that the dummy can drive one of them; their sample unit and print job go.
 * @returns {Promise<void>}
 */
async function sampleDevicesRelease() {
  for (const unit of (await api('GET', 'ams_units')) || []) {
    for (let slot = 1; slot <= unit.slots; slot++) await api('POST', 'ams/unload', { unit_id: unit.id, slot });
    await api('DELETE', `ams_units/${unit.id}`);
  }
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(DATA, 'layerholm.db'));
  db.exec("DELETE FROM printer_jobs; DELETE FROM trash; DELETE FROM demo_rows WHERE tbl IN ('printers', 'ams_units', 'printer_jobs')");
  db.close();
}
/**
 * Two printers on the dummy: the existing (empty) one becomes the H2C, plus a P1S.
 * @returns {Promise<{ h2c: any, p1s: any }>}
 */
async function seedPrinter() {
  const present = (await api('GET', 'printers')) || [];
  const h2c = present[0] ? (await api('PUT', `printers/${present[0].id}`, { name: 'H2C Werkbank' }), { ...present[0], name: 'H2C Werkbank' })
    : await api('POST', 'printers', { name: 'H2C Werkbank' });
  await api('PUT', 'printer/config', { id: h2c.id, enabled: true, iface: 'bambu', ip: '127.0.0.1', serial: SERIES_H2C, code: 'example', model: 'H2C' });
  const p1s = await api('POST', 'printers', { name: 'P1S Keller' });
  await api('PUT', 'printer/config', { id: p1s.id, enabled: true, iface: 'bambu', ip: '127.0.0.1', serial: SERIES_P1S, code: 'example', model: 'P1S' });
  return { h2c, p1s };
}
/** Longest wait, tick and pause while waiting for the gateway (ms) */
const WAIT_MS = 20000, WAIT_TICK_MS = 250, SYNC_PAUSE_MS = 2500, GATEWAY_TICK = '300';
/** Lengths and limits: message text, rest of the log, first error status, preamble of the invitation path */
const MESSAGE_CHARS = 160, LOG_REST = 2000, HTTP_ERROR = 400, INVITATION_PREAMBLE = '/e/'.length;
/**
 * Wait until the condition holds (asks every `tick` ms); false after the time is up.
 * @param {() => Promise<any>|any} f
 * @param {number} [ms]
 * @param {number} [tick]
 * @returns {Promise<boolean>}
 */
async function until(f, ms = WAIT_MS, tick = WAIT_TICK_MS) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(tick)) if (await Promise.resolve().then(f).then(Boolean, () => false)) return true;
  return false;
}
/**
 * Request to the guest gateway (JSON), with the cookie of the guest if given.
 * @param {string} m method
 * @param {string} p path (starts with /api/)
 * @param {any} [body]
 * @param {string} [guest] name of the guest (lower case) for the cookie
 * @returns {Promise<{ status: number, data: any, cookie: string }>}
 */
async function gatewayApi(m, p, body, guest = '') {
  const headers = { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(guest && GJAR[guest] ? { cookie: GJAR[guest] } : {}) };
  GATEWAY_CALLS.push(p);
  const r = await fetch(`${gateway.G}${p}`, { method: m, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  const data = t.startsWith('{') ? JSON.parse(t) : {};
  if (r.status >= HTTP_ERROR) problem(`Gateway ${m} ${p}: ${r.status} ${t.slice(0, MESSAGE_CHARS)}`);
  return { status: r.status, data: data, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
/**
 * Invite a guest via the app (permanent) and redeem the invitation in the gateway; the cookie ends up in GJAR.
 * @param {string} name
 * @returns {Promise<void>}
 */
async function guestInvite(name) {
  const e = await api('POST', 'gateway/guests', { name, permanent: true });
  if (!e || !e.path) throw new Error(`Invitation for ${name} failed`);
  const r = await gatewayApi('POST', `/api/public/invitation/${e.path.slice(INVITATION_PREAMBLE)}`, { password: GUEST_PW });
  if (!r.cookie) throw new Error(`${name} could not redeem the invitation`);
  GJAR[name.toLowerCase()] = r.cookie;
}
/**
 * Make a wish of a guest in the gateway and wait until it stands in the app.
 * @param {string} guest name in lower case
 * @param {Record<string, any>} fields fields of the gateway form
 * @returns {Promise<{ ref: string, id: number|null }>} number in the gateway, number in the app
 */
async function guestWish(guest, fields) {
  const r = await gatewayApi('POST', '/api/wishes', fields, guest);
  let id = null;
  await until(async () => { id = ((await api('GET', 'wishes')).items || []).find((w) => w.title === fields.title)?.id ?? null; return id; });
  return { ref: r.data.ref, id };
}
/**
 * Print wishes of the guests (via the gateway) with a message history (question, answer, scheduled).
 * @returns {Promise<void>}
 */
async function seedWishes() {
  if (!(await until(async () => (await api('GET', 'gateway/status')).connected === true))) problem('Gateway not connected');
  await api('PUT', 'settings', { gateway_guest_address: 'https://gast.example.de' }); // sample address for the guest sign-in page
  await guestInvite('Anna');
  await guestInvite('Ben');
  const offer = (await gatewayApi('GET', '/api/wishes/options', undefined, 'anna')).data.materials || [];
  /** Offer a material only if the gateway has it on offer. @param {string} m @returns {string|undefined} */
  const choice = (m) => (offer.includes(m) ? m : undefined);
  const w1 = await guestWish('anna', { title: 'Vogelhaus für den Balkon', link: 'https://makerworld.example/models/vogelhaus', purpose: 'outdoor',
    material: choice('ASA') || choice('PETG') || choice('PLA'), note: 'Gern in Dunkelgrau, etwa 20 cm hoch.' });
  const w2 = await guestWish('ben', { title: 'Halter für die Kaffeekapseln', purpose: 'decor', material: choice('PLA'), note: 'Passt das an die Küchenwand?' });
  const w3 = await guestWish('anna', { title: 'Namensschilder für den Verein', purpose: 'advice', note: '12 Stück, Farbe egal.' });
  if (w2.id) {
    await api('POST', `wishes/${w2.id}/question`, { text: 'Wie breit ist der Platz an der Wand?' });
    // The question must reach the gateway first before the guest may answer
    await sleep(SYNC_PAUSE_MS);
    await gatewayApi('POST', `/api/wishes/${w2.ref}/message`, { text: 'Etwa 30 cm breit.' }, 'ben');
  }
  if (w1.id) await api('POST', `wishes/${w1.id}/plan`);
  if (w3.id) await api('POST', `wishes/${w3.id}/question`, { text: 'Gern! Welche Schrift soll drauf – schlicht oder verspielt?' });
  await sleep(SYNC_PAUSE_MS); // let the states be carried into the gateway
}
/**
 * Hotends with an invented serial number (the app assigns them to the H2C as soon as it reports them), accessories with stock, repair with a ticket.
 * @param {any} p1s printer P1S
 * @returns {Promise<void>}
 */
async function seedWorkshop(p1s) {
  await seedSmallStock(api);
  const hotend = { manufacturer: 'Bambu Lab', shop: 'Bambu Store', purchase_date: day(90) };
  await api('POST', 'hotends', { ...hotend, name: 'Hotend 0,4 mm Standard', price: 29.99, size: 0.4, status: 'stock', serial: hotendSn(0) });
  await api('POST', 'hotends', { ...hotend, name: 'Hotend 0,4 mm gehärtet High Flow', price: 29.99, size: 0.4, status: 'stock', serial: hotendSn(1) });
  await api('POST', 'hotends', { ...hotend, name: 'Hotend 0,6 mm', price: 32.99, size: 0.6, status: 'stock', serial: hotendSn(19) });
  await api('POST', 'hotends', { ...hotend, name: 'Hotend 0,4 mm (P1S)', price: 29.99, size: 0.4, status: 'installed', printer_id: p1s.id });
  await api('POST', 'accessories', { description: 'Düsennadeln (Beispiel)', category: 'Zubehör', price: '9,99', date: day(40), pack_qty: 10, location: 'Werkzeugkiste' });
  await api('POST', 'accessories', { description: 'PTFE-Schlauch 1 m (Beispiel)', category: 'Ersatzteile', price: '12,90', date: day(25), pack_qty: 2,
    location: 'Werkzeugkiste' });
  await api('POST', 'accessories', { description: 'Klebestift (Beispiel)', category: 'Verbrauchsmaterial', price: '6,49', date: day(12), pack_qty: 3,
    location: 'Regal (Beispiel)' });
  const rep = await api('POST', 'repairs', { device_kind: 'printer', device_id: p1s.id, title: 'Hotend-Lüfter laut', description: 'Rattert beim Aufheizen.',
    warranty: 'yes' });
  if (rep && rep.id) await api('PUT', `repairs/${rep.id}`, { ticket_no: 'BEISPIEL-123456', ticket_url: 'https://support.example/ticket/123456', note: 'Ersatzlüfter angefragt' });
}
/**
 * After the dummy has connected: purchase receipt, spools in the AMS compartments, inflow, maintenance, projects with invoices, print file, spool for the spool card.
 * @param {any} I IDs from seed() (h2c, p1s); gets spool added
 * @returns {Promise<void>}
 */
async function seedLater(I) {
  await seedPurchaseReceipt(I);
  const units = (await api('GET', 'ams')) || [];
  for (const [key, pr] of [['h2c', I.h2c], ['p1s', I.p1s]]) await seedSpools(units, key, pr);
  await seedInflow();
  I.sample = await seedSampleSpool();
  await seedMaintenance(I);
  await seedProjects();
  await seedPrintFile();
  I.project = await seedProducts();
  const spools = await api('GET', 'spools');
  const spool = (spools || []).find((s) => /Schwarz/.test(s.color) && /PLA Basic/.test(s.material)) || (spools || [])[0];
  I.spool = spool ? spool.id : 1;
}
/**
 * Purchase receipt for the H2C with the supplied AMS.
 * @param {any} I IDs
 * @returns {Promise<void>}
 */
async function seedPurchaseReceipt(I) {
  const list = (await api('GET', 'purchase-receipts')).items || [];
  const ams = list.filter((g) => g.kind === 'ams' && (g.printer_id === I.h2c.id || !g.printer_id));
  const g = [{ kind: 'printer', id: I.h2c.id, amount: '1899,00' }];
  if (ams[0]) g.push({ kind: 'ams', id: ams[0].id, included: true });
  await api('POST', 'purchase-receipts/receipt', { purchase_date: day(120), receipt_no: 'BEISPIEL-2026-0815', shop: 'Beispiel-Shop', warranty_months: 24,
    total: '1899,00', devices: g });
}
/**
 * Create spools matching the reported compartments of a printer and insert them (otherwise the AMS view reports deviations).
 * @param {any[]} units AMS units
 * @param {string} key h2c or p1s (key in COMPARTMENTS)
 * @param {any} pr printer
 * @returns {Promise<void>}
 */
async function seedSpools(units, key, pr) {
  const own = units.filter((u) => u.printer_id === pr.id);
  const std = own.filter((u) => !/HT|extern/i.test(`${u.type} ${u.name}`)), ht = own.filter((u) => /HT/i.test(u.type || ''));
  const assignment = [[std[0], COMPARTMENTS[key][0]], [std[1], COMPARTMENTS[key][1]], [ht[0], COMPARTMENTS[key][128]]];
  for (const [u, list] of assignment) if (u && list) await seedCompartments(u, list);
}
/**
 * Fill the compartments of an AMS unit with new sample spools.
 * @param {any} u AMS unit
 * @param {any[]} list compartments [id, material, color code, remaining %, manufacturer, color name]
 * @returns {Promise<void>}
 */
async function seedCompartments(u, list) {
  for (let i = 0; i < list.length; i++) {
    const [, name, color, remain, manufacturer, colorName] = list[i];
    const sp = await api('POST', 'spools', { manufacturer, material: name, color: colorName, color_hex: `#${color}`, price: 21.99, weight_g: 1000,
      purchase_date: day(60 - i * 7), shop: 'Bambu Store', status: 'opened', notes: 'Beispiel' });
    if (!sp || !sp.id) continue;
    await api('POST', 'ams/load', { unit_id: u.id, slot: i + 1, spool_id: sp.id });
    await api('PUT', `spools/${sp.id}`, { remaining_g: remain * 10 });
  }
}
/**
 * Inflow: one order on the way, arrival expected the day before yesterday.
 * @returns {Promise<void>}
 */
async function seedInflow() {
  const item = { kind: 'spool', weight_g: 1000, price_mode: 'unit', location: '' };
  const inc = await api('POST', 'incoming', { draft: { date: day(2), shop: 'Beispiel-Shop', order_no: 'B-2026-1234', shipping: '4,90', items: [
    { ...item, manufacturer: 'Polymaker', material: 'PolyTerra PLA', color: 'Charcoal Black', qty: 3, price: '19,99' },
    { ...item, manufacturer: 'SUNLU', material: 'PETG', color: 'Transparent', qty: 2, price: '15,99' }] } });
  if (!inc || !inc.id) return;
  const raw = ((await api('GET', 'incoming')) || []).find((x) => x.id === inc.id);
  await api('PUT', `incoming/${inc.id}`, { draft: raw && raw.draft, expected: day(-2) });
}
const SAMPLE_EMPTY_SPOOL = { manufacturer: 'Bambu Lab', name: 'Mehrweg-Spule', size_g: 1000, count: 2 };
const SAMPLE_SPOOL = { manufacturer: 'Filament Unger', material: 'PLA', color: 'Probe Türkis', color_hex: '#2bb3a3', price: 3.5, weight_g: 50,
  shop: 'Beispiel-Shop', status: 'opened', notes: 'Beispiel' };
const SAMPLE_AGE_DAYS = 5;
/**
 * A 50 g sample roll that is already opened and still unanswered: its card asks whether it sits on an empty spool.
 * @returns {Promise<number>} roll id
 */
async function seedSampleSpool() {
  // one empty spool in stock, so the question offers a choice
  await api('POST', 'emptyspools', SAMPLE_EMPTY_SPOOL);
  const sample = await api('POST', 'spools', { ...SAMPLE_SPOOL, purchase_date: day(SAMPLE_AGE_DAYS) });
  return sample && sample.id ? sample.id : 1;
}
/**
 * Maintenance: suggestions per printer, one task last done 20 days ago.
 * @param {any} I IDs
 * @returns {Promise<void>}
 */
async function seedMaintenance(I) {
  for (const pr of [I.h2c, I.p1s]) await api('POST', 'maintenance/suggest', { printer_id: pr.id });
  const t = await api('POST', 'maintenance', { printer_id: I.h2c.id, title: 'Bauplatte gründlich reinigen', every_days: 14 });
  if (t && t.id) await api('POST', `maintenance/${t.id}/done`, { date: day(20), note: 'Mit Spülmittel gewaschen' });
}
/**
 * Projects with prints; for projects with a customer an invoice, the first one paid.
 * @returns {Promise<void>}
 */
async function seedProjects() {
  const projects = (await api('GET', 'projects')) || [];
  const prints = ((await api('GET', 'prints')) || []).filter((p) => !p.project_id);
  projects.forEach((pj, i) => prints.filter((_, k) => k % projects.length === i).slice(0, 4).forEach((d) => api('PUT', `prints/${d.id}`, { project_id: pj.id })));
  await sleep(1500);
  let nr = 0;
  for (const pj of projects.filter((p) => p.customer_id)) {
    await api('PUT', `projects/${pj.id}`, { name: pj.name, customer_id: pj.customer_id, price_agreed: [48, 120, 36][nr] || 60 });
    const inv = await api('POST', `invoices/project/${pj.id}`, { service_date: day(10 + nr * 5) });
    if (inv && inv.id && nr === 0) await api('POST', `invoices/${inv.id}/payment`, { amount: 48, date: day(3), method: 'Überweisung' });
    nr++;
  }
}
/** Finished products: [name, [[color name, color, minimum stock, pieces counted, cost per piece]]] */
const SAMPLE_PRODUCTS = [['Kabelclips 10er', [['Schwarz', '#000000', 5, 24, 0.42], ['Weiß', '#FFFFFF', 5, 3, 0.45]]], ['Vogelhaus', [['Natur', '#D4A373', 1, 2, 6.8]]]];
/** Pieces reserved for the project; how many days ago the stock was counted and the order came in */
const SAMPLE_RESERVED = 4, SAMPLE_COUNTED = 20, SAMPLE_ORDERED = 2;
/**
 * Finished products with opening stock and cost per piece, one reservation for a project (job slip of the same project).
 * @returns {Promise<number>} id of that project
 */
async function seedProducts() {
  const project = ((await api('GET', 'projects')) || []).find((pj) => pj.customer_id);
  for (const [name, variants] of SAMPLE_PRODUCTS) {
    const made = await api('POST', 'products', { name, variants: variants.map(([color, hex, min]) => ({ name: color, color_hex: hex, min_stock: min })) });
    const product = ((await api('GET', 'products')).products || []).find((p) => p.id === made?.id || p.name === name);
    for (const [i, [, , , qty, cost]] of variants.entries()) {
      await api('POST', `products/${product.id}/moves`, { variant_id: product.variants[i].id, kind: 'opening', qty, unit_cost: cost, date: day(SAMPLE_COUNTED) });
    }
    if (project && name === 'Kabelclips 10er') {
      await api('POST', `products/${product.id}/moves`, { variant_id: product.variants[0].id, kind: 'reserved', qty: SAMPLE_RESERVED,
        project_id: project.id, date: day(SAMPLE_ORDERED) });
    }
  }
  return project?.id || 0;
}
/**
 * Tab "Capture" (From the printer): the dummy delivers no print file (no FTPS). So that the image shows an understandable reason,
 * the job of the H2C gets an invented slicer file whose second filament matches no spool → "no matching spool".
 * @returns {Promise<void>}
 */
async function seedPrintFile() {
  const folder = path.join(DATA, 'printfiles', 'Drucke');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'Vogelhaus mit Dach.gcode'), ['; filament used [g] = 96,41', '; filament_type = PLA;PA-CF',
    '; filament_vendor = Bambu Lab;Extrudr', '; filament_colour = #000000;#7CFC00', '; estimated printing time (normal mode) = 4h 12m 0s', 'G28', '']
    .join(String.fromCharCode(10)));
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(DATA, 'layerholm.db'));
  db.prepare("UPDATE printer_jobs SET file_name = 'Vogelhaus mit Dach.gcode', file_error = NULL WHERE name LIKE 'Vogelhaus%'").run();
  db.close();
}

// ====================================================================================================================
// Chrome via the DevTools protocol (without extra packages)
// ====================================================================================================================
let ws = null, seq = 0;
const pending = new Map();
/**
 * Send a command to Chrome (DevTools protocol) and wait for the answer.
 * @param {string} method
 * @param {Record<string, any>} [params]
 * @param {string} [sessionId] tab session
 * @returns {Promise<any>}
 */
function cdp(method, params = {}, sessionId) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }));
}
/**
 * Start Chrome without a window with its own profile and connect via WebSocket.
 * @returns {Promise<void>}
 */
async function startChrome() {
  abortInstall(); // Ctrl+C or a failure ends the browser too
  chrome = treeSpawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--hide-scrollbars', '--lang=de-DE', '--force-color-profile=srgb', 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(PROFILE, 'DevToolsActivePort');
  for (let i = 0; i < 80 && !fs.existsSync(portFile); i++) await sleep(250);
  const [port, wsPath] = fs.readFileSync(portFile, 'utf8').split(/\r?\n/);
  ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  /**
   * Deliver the answer to the waiting command (events without an id are not needed).
   * @param {MessageEvent} ev
   * @returns {void}
   */
  ws.onmessage = (ev) => {
    const m = JSON.parse(String(ev.data));
    if (!m.id || !pending.has(m.id)) return;
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) p.reject(new Error(`${p.method}: ${m.error.message}`)); else p.resolve(m.result);
  };
}
/** Preset of the browser storage before the first script; errors (storage blocked) do not disturb the image. */
const STORAGE_SCRIPT = (store) => `try { const v = ${JSON.stringify(store)}; for (const k in v) localStorage.setItem(k, v[k]);
  sessionStorage.setItem('deviceViewLater','1'); } catch (e) { console.warn('storage', e); }`;
/**
 * New tab for a device: size, light theme, device choice and sign-in before the first script.
 * @param {any} dev device (width, height, scale, mobile, tablet)
 * @param {string|null} [who] account in the cookie jar (null = not signed in)
 * @param {Record<string, string>} [extraStorage] more localStorage values
 * @param {boolean} [gatewayPage] page of the guest gateway: cookie of the guest (GJAR) instead of the app account
 * @param {string} [origin] address the cookie belongs to
 * @returns {Promise<{ s: (m: string, p?: any) => Promise<any>, targetId: string, close: () => Promise<any> }>}
 */
async function newPage(dev, who = 'a', extraStorage = {}, gatewayPage = false, origin = H) {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, p) => cdp(m, p, sessionId);
  await s('Page.enable'); await s('Runtime.enable'); await s('Network.enable');
  await s('Emulation.setDeviceMetricsOverride', { width: dev.width, height: dev.height, deviceScaleFactor: dev.scale, mobile: dev.mobile });
  if (dev.mobile) await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  const device = dev.tablet ? 'tablet' : dev.mobile ? 'phone' : 'pc';
  const store = { uiPref: JSON.stringify({ theme: 'light' }), deviceView: device, seenChangelog: JSON.stringify(NEWEST), ...extraStorage };
  await s('Page.addScriptToEvaluateOnNewDocument', { source: STORAGE_SCRIPT(store) });
  if (CHECK) await s('Page.addScriptToEvaluateOnNewDocument', { source: ACTIVITY_SCRIPT });
  const cookie = who && (gatewayPage ? GJAR : jar)[who];
  if (cookie) {
    const i = cookie.indexOf('=');
    await s('Network.setCookie', { name: cookie.slice(0, i), value: cookie.slice(i + 1), url: gatewayPage ? gateway.G : origin });
  }
  return { s, targetId, close: () => cdp('Target.closeTarget', { targetId }) };
}
/**
 * Run a script in the tab (as an async function, may use await and return); errors in the script are only reported.
 * @param {(m: string, p?: any) => Promise<any>} s commands to the tab
 * @param {string} expr body
 * @returns {Promise<any>} return value of the script
 */
async function evaluate(s, expr) {
  const r = await s('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) problem(`Script: ${r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text}`);
  return r.result && r.result.value;
}
let NEWEST = '';

// ====================================================================================================================
// The images: name, path (hash or page of the guest gateway with gateway: true), devices, optional script after, wait time, height, account
// ====================================================================================================================
const both = ['desk', 'mob'];
/** PC images show only the page area (without menu and top bar), so that the text stays readable in the manual */
const PC_VIEW = { clipD: '#view', maxH: 700 };
/** Before scrolling to a text: wait (ms) and space left above it (px) */
const SCROLL_WAIT = 1200, ABOVE_MESSAGES = 300, ABOVE_CLIP = 90;
/** Script: click the first button/link/tab with this text. */
const click = (t) => `{ let el; for (let i = 0; i < ${FIND_TRIES} && !el; i++) {
    el = [...document.querySelectorAll('button, a, summary, [role=tab]'), ...document.querySelectorAll('label, .item, .card')]
      .filter((e) => e.offsetParent !== null).find((e) => e.textContent.replace(/\\s+/g, ' ').trim().includes(${JSON.stringify(t)}));
    if (!el) await new Promise((r) => setTimeout(r, ${FIND_PAUSE_MS})); }
  if (el) el.click(); else (window.__missing ||= []).push(${JSON.stringify(`click "${t}"`)}); }`;
/** Waiting for a button or field: tries and pause (10 s together) */
const FIND_TRIES = 40, FIND_PAUSE_MS = 250;
/** On the phone the buttons for the shopping list are folded. */
const UNFOLD_SHOP = "document.querySelector('.shop-add:not(.open) > .filt-btn')?.click();";
const pause = (ms) => `await new Promise((r) => setTimeout(r, ${ms}));`;
const scrollTo = (sel) => `{ const el = document.querySelector(${JSON.stringify(sel)}); if (el) el.scrollIntoView({ block: 'start' }); }`;
/** Script: scroll so that the element with this text sits this far below the top (page or open dialog). */
const scrollAt = (sel, text, top) => `{ const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)}));
  if (el) { el.style.scrollMarginTop = '${top}px'; el.scrollIntoView({ block: 'start' }); } else (window.__missing ||= []).push(${JSON.stringify(`scroll "${text}"`)}); }`;
/** Excerpt heights of the H2C images in CSS pixels: down to the nozzle changer, down to the spools of the AMS HT */
const H2C_PAGE_HEIGHT = 1100, H2C_AMS_HEIGHT = 780;
/** Script: unfold „Düsen und Druckplatte“ on the printer page, the manual shows the nozzle changer. */
const TOOLS_OPEN = `[...document.querySelectorAll('#view summary')].find((e) => e.textContent.includes('Düsen und Druckplatte'))?.click();`;
const H2C = () => `curPrinter`;
void H2C;
/** Fill a field in a dialog: label (start) → value. */
const fill = (pairs) => `{ const set = (i, v) => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true }));
    i.dispatchEvent(new Event('change', { bubbles: true })); };
  for (const [t, v] of ${JSON.stringify(pairs)}) { const l = [...document.querySelectorAll('#modal label')].find((x) => x.textContent.trim().startsWith(t));
    const n = l && l.nextElementSibling;
    const i = l && (l.querySelector('input, textarea') || (n && n.querySelector && n.querySelector('input')));
    if (i) set(i, v); else (window.__missing ||= []).push('field "' + t + '"'); } }`;
const AI_CLAUDE = `{ const r = document.querySelector('input[name=ai_provider][value=anthropic]'); if (r) r.click();
  else { const s = document.querySelector('select[name=ai_provider]');
  if (s) { s.value = 'anthropic'; s.dispatchEvent(new Event('change', { bubbles: true })); } } }`;
// ---------- Telegram chat, replicated (light design, invented messages; no real chat) ----------
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
/**
 * One chat message (with image, text and buttons) as HTML.
 * @param {{ mine?: boolean, image?: string, html?: string, t?: string, z: string, buttons?: string[] }} m
 * @returns {string}
 */
const tgMsg = (m) => `<div class="m ${m.mine ? 'mine' : 'bot'}">${m.image ? `<img src="${m.image}">` : ''}`
  + `<div class="t">${m.html || esc(m.t).replace(/\n/g, '<br>')}</div><div class="z">${m.z}</div></div>`
  + (m.buttons ? `<div class="kn">${m.buttons.map((k) => `<span>${esc(k)}</span>`).join('')}</div>` : '');
/**
 * Replicated Telegram chat (light design) as a whole page.
 * @param {any[]} list messages for tgMsg
 * @returns {string}
 */
function tgHtml(list) {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
  body { margin: 0; font: 15px/1.38 "Segoe UI", Roboto, Arial, sans-serif; background: #dce6d3; color: #111; }
  .header { background: #fff; padding: 10px 14px; display: flex; gap: 10px; align-items: center; border-bottom: 1px solid #d5dbd0; }
  .header .av { width: 38px; height: 38px; border-radius: 50%; background: #0f766e; color: #fff; display: grid; place-items: center; font-weight: 700; }
  .header b { display: block; } .header span { color: #7a868f; font-size: 13px; }
  .chat { padding: 10px 10px 16px; display: flex; flex-direction: column; gap: 6px; }
  .m { max-width: 86%; background: #fff; border-radius: 12px; padding: 7px 10px 5px; box-shadow: 0 1px 1px rgba(0,0,0,.12); }
  .m.mine { align-self: flex-end; background: #e2f7cc; }
  .m img { display: block; width: calc(100% + 20px); height: 190px; object-fit: cover; object-position: center 40%; margin: -7px -10px 6px;
    border-radius: 12px 12px 0 0; background: #fff; }
  .m .z { text-align: right; color: #8a9aa5; font-size: 11px; margin-top: 2px; }
  .kn { display: flex; gap: 5px; max-width: 86%; }
  .kn span { flex: 1; text-align: center; background: rgba(255,255,255,.75); border-radius: 8px; padding: 7px 4px; font-weight: 600; color: #2a7a9a;
    font-size: 14px; }
  .tag { text-align: center; } .tag span { background: rgba(0,0,0,.18); color: #fff; border-radius: 10px; padding: 2px 9px; font-size: 13px; }
  </style></head><body><div class="header"><div class="av">L</div><div><b>Layerholm-Bot</b><span>Bot · Beispiel</span></div></div>
  <div class="chat"><div class="tag"><span>Heute</span></div>${list.map(tgMsg).join('')}</div></body></html>`;
}
const motif = () => `file:///${path.join(OUT, 'print-motif.jpg').replace(/\\/g, '/')}`;
/**
 * First chat: print finished with image and rating, part can come off, next print fits.
 * @returns {any[]}
 */
const TG_ONE = () => [
  { image: motif(), html: '<b>✅ Druck fertig – bitte bewerten</b> · H2C Werkbank<br>Vogelhaus mit Dach<br>⏱ 4 h 12 min · ⚡ 0,62 kWh · Ø 148 W<br>'
    + '🧵 PLA Basic Schwarz: 96 g (Rest ca. 524 g)<br>🧵 PETG HF Blau: 41 g (Rest ca. 499 g)<br>💶 Kosten ca. 4,10 €', z: '16:29',
    buttons: ['✓ Gut', '~ Mängel', '✗ Fehldruck'] },
  { html: '🧊 <b>Teil kann runter</b> – H2C Werkbank<br>Das Bett hat 34 °C.', z: '16:41' },
  { html: '📋 <b>Nächster Druck passt</b> · H2C Werkbank<br>Kabelclips 10er – alle Farben sind geladen.', z: '16:42', buttons: ['Warteschlange öffnen'] },
];
/**
 * Second chat: pause because of filament, questions to the bot, wish price reached.
 * @returns {any[]}
 */
const TG_TWO = () => [
  { html: '⏸ <b>Pause – P1S Keller</b><br>Filament zu Ende (AMS A · Fach 3, PLA+ Signalgelb).<br>Neue Rolle einlegen und am Drucker fortsetzen.', z: '14:05' },
  { mine: true, t: '/drucker', z: '14:07' },
  { html: '🖨 <b>H2C Werkbank</b> – druckt 46 % · noch 1 h 23 min (fertig ~16:29)<br>🖨 <b>P1S Keller</b> – Pause (Filament zu Ende)', z: '14:07' },
  { mine: true, t: 'petg blau', z: '14:08' },
  { html: '🧵 Bambu Lab PETG HF Blau – AMS 2 Pro B · Fach 1 (H2C Werkbank), Rest ca. 540 g', z: '14:08' },
  { mine: true, t: 'Wie viel PLA habe ich insgesamt noch?', z: '14:09' },
  { html: '🤖 Du hast 11 Rollen PLA mit zusammen etwa 7,4 kg, davon 6 im AMS. Am wenigsten ist bei PLA Basic Rot übrig (ca. 230 g).', z: '14:09' },
  { html: '💡 <b>Wunschpreis erreicht</b><br>Polymaker PolyTerra PLA Charcoal Black für 17,49 € (Wunsch 17,50 €) bei Beispiel-Shop', z: '15:30', buttons: ['Zum Shop'] },
];
/** "Costs for a friend": open it and enter name, grams and print time. */
const WHAT_COSTS_JS = click('Kosten für einen Freund') + pause(1200) + `{ const f = [...document.querySelectorAll('#modal input')]
  .filter((i) => i.type !== 'file' && i.type !== 'checkbox');
  const set = (i, v) => { if (!i) return; i.value = v; i.dispatchEvent(new Event('input', { bubbles: true }));
    i.dispatchEvent(new Event('change', { bubbles: true })); };
  set(f[0], 'Vogelhaus mit Dach'); set(f[1], '145'); set(f[2], '4:10'); }`;
/** The window „Update verfügbar“ with invented release data (the app asks GitHub for it; here nothing is asked). */
const UPDATE_WINDOW_JS = `updShow({ available: true, show: true, tag: 'v2027.01.10', current: '2026-12-23', date: '2027-01-10',
  url: 'https://github.com/layerholm/layerholm/releases', printing: false, notes: ['**Proben** bis 50 g zählen jetzt mit',
  'Steckdosen ohne Strommessung kannst du schalten', 'Verkaufen erst einmal testen'], install: { kind: 'linux', mode: 'manual' } });`;
/** In the guest area, open all collapsed wish cards. */
const ALL_CARDS_OPEN = `for (const b of document.querySelectorAll('.gs-card-head[aria-expanded=false]')) {
  b.click(); await new Promise((r) => setTimeout(r, 400)); }`;
/** Wait time (ms) until the drawings of the page stand */
const MS_DRAWING = 4000;
/** Put the CFS drawings of the app (K2, K2 Plus, K2 Pro) side by side on the page, drawn by printerType() itself. */
const DRAWING_CFS_JS = `{ const box = document.createElement('div'); box.id = 'zeichnungen';
  box.style.cssText = 'display:flex;gap:18px;padding:18px;background:#fff;width:max-content;margin:0 auto';
  for (const m of ['K2', 'K2PLUS', 'K2PRO']) {
    const fig = document.createElement('figure'); fig.style.cssText = 'margin:0;width:250px;text-align:center;font:600 14px system-ui;color:#2a3135';
    fig.innerHTML = printerType({ model: m, plateCol: '#3d4249', nozzles: [{ id: 0, active: true }], trayOf: () => ({ color: '#2bb3a3' }), printing: false,
      amsTrays: [{ color: '#e2574c' }, { color: '#4c8fe2' }, { color: '#e2c44c' }, { color: '#c9ced3' }] }) + '<div>' + drawingModel(m).name + '</div>'; box.append(fig); }
  document.querySelector('#view').prepend(box); document.querySelector('header.topbar')?.style.setProperty('display', 'none'); }`;
// url may be a function (gets the IDs from seed()); store: more localStorage values; who: account (with gateway: true a guest of the gateway)
const SHOTS = [
  // whole screen (in the booklet inside the PC frame); by name instead of IP address, so that the passkey button is there as with HTTPS
  { n: 'login', url: '/', who: null, localName: true },
  { n: 'stock', url: '/#stock' },
  { n: 'overview', url: '/#glance' },
  { n: 'spool', url: (I) => `/#spool?id=${I.spool}`, keepModal: true, mh: 1100, clipD: '#modal' },
  { n: 'sample-reel', url: (I) => `/#spool?id=${I.sample}`, js: click('Auf Leerspule?'), keepModal: true, mh: 900, clipD: '#modal' },
  { n: 'more', url: '/#more', mh: 1300 },
  { n: 'printer-h2c', url: (I) => `/#printer?p=${I.h2c.id}`, h: 1400, mh: 1300, wait: 4000, jsD: TOOLS_OPEN, ...PC_VIEW, maxH: H2C_PAGE_HEIGHT },
  { n: 'print-motif', url: (I) => `/#printer?p=${I.h2c.id}`, dev: ['desk'], wait: 4000, clip: '#view svg.pr-svg', bare: true },
  // Drawings of the app (printer-drawings.js, ams-graphic.js): AMS graphic of the H2C and the CFS printers of Creality with four spools on top
  { n: 'drawing-ams', url: '/#ams', store: (I) => ({ curPrinter: String(I.h2c.id) }), dev: ['desk'], wait: MS_DRAWING, clip: '#view svg.lv-svg', bare: true },
  { n: 'drawing-cfs', url: '/#settings?g=printer', dev: ['desk'], wait: MS_DRAWING, clip: '#zeichnungen', bare: true, js: DRAWING_CFS_JS },
  { n: 'printer-p1s', url: (I) => `/#printer?p=${I.p1s.id}`, dev: ['mob'], mh: 1300, wait: 4000 },
  { n: 'ams-h2c', url: '/#ams', store: (I) => ({ curPrinter: String(I.h2c.id) }), dev: ['desk', 'mob'], h: 900, mh: 1300, wait: 4000, ...PC_VIEW, maxH: H2C_AMS_HEIGHT },
  { n: 'ams-p1s', url: '/#ams', store: (I) => ({ curPrinter: String(I.p1s.id) }), dev: ['mob'], mh: 1200, wait: 4000 },
  { n: 'new', url: '/#printer?t=record', dev: ['desk'], clipD: '#view', maxH: 420 },
  { n: 'history', url: '/#printer?t=history', ...PC_VIEW },
  { n: 'queue', url: '/#printer?t=queue', mh: 1300, ...PC_VIEW },
  { n: 'purchases', url: '/#purchase', ...PC_VIEW },
  { n: 'purchase-new', url: '/#purchase', js: UNFOLD_SHOP + click('Filament') + pause(1000)
    + fill([['Hersteller', 'Polymaker'], ['Material', 'PolyTerra PLA'], ['Farbe', 'Charcoal Black'],
    ['Link zum Shop', 'https://polymaker.example/polyterra-pla'], ['Wunschpreis', '17,50']]), keepModal: true, clipD: '#modal' },
  { n: 'color-alarm', url: '/#purchase', js: click('Farb-Alarm'), keepModal: true, clipD: '#modal', dev: ['desk'] },
  { n: 'incoming', url: '/#inflow', ...PC_VIEW },
  { n: 'inbox', url: '/#goods-receipt', dev: ['desk'], ...PC_VIEW },
  { n: 'archive', url: '/#archive', dev: ['desk'], ...PC_VIEW },
  { n: 'small-parts', url: '/#small-parts', ...PC_VIEW },
  { n: 'hotends', url: '/#nozzles', ...PC_VIEW },
  { n: 'accessories', url: '/#accessories', ...PC_VIEW },
  { n: 'wishes', url: '/#wishes', mh: 1300, ...PC_VIEW },
  { n: 'guests', url: '/#guests', h: 1450, mh: 1850, ...PC_VIEW },
  { n: 'guest', url: '/', gateway: true, who: 'anna', js: click('Namensschilder') + pause(SCROLL_WAIT) + scrollAt('#view h2, h2', 'Nachrichten', ABOVE_MESSAGES),
    dev: ['mob'], mh: 820 },
  { n: 'guest-new', url: '/', gateway: true, who: 'anna', js: click('Neu'), dev: ['mob'], mh: 1100 },
  { n: 'projects', url: '/#projects', dev: ['desk'], ...PC_VIEW },
  { n: 'products', url: '/#products', ...PC_VIEW },
  { n: 'slip', url: (I) => `/#slip?id=${I.project}`, ...PC_VIEW },
  { n: 'tour', url: '/#stock', js: 'tourStart();' + pause(SCROLL_WAIT), dev: ['desk'], keepModal: true },
  { n: 'what-costs', url: '/#glance', js: WHAT_COSTS_JS, keepModal: true, clipD: '#modal', mh: 1200 },
  { n: 'analysis', url: '/#analysis', dev: ['desk'], ...PC_VIEW },
  { n: 'costs', url: '/#costs', dev: ['desk'], ...PC_VIEW },
  { n: 'invoices', url: '/#invoices', dev: ['desk'], ...PC_VIEW },
  // Windows of newer functions, opened by the app's own functions (the sample data holds real invoices, so the test mode itself cannot be on)
  { n: 'test-mode', url: '/#invoices', dev: ['desk'], js: 'testModeAskStart();', keepModal: true, clipD: '#test-mode-start', mh: 1100 },
  { n: 'update', url: '/#stock', dev: ['desk'], js: UPDATE_WINDOW_JS, keepModal: true, clipD: '#modal' },
  { n: 'board', url: '/#board', dev: ['desk'], ...PC_VIEW },
  { n: 'calendar', url: '/#calendar', dev: ['desk'], ...PC_VIEW },
  { n: 'maintenance', url: '/#maintenance', ...PC_VIEW },
  { n: 'repairs', url: '/#repairs', ...PC_VIEW },
  { n: 'qr-codes', url: '/#stock', js: click('Werkzeuge') + pause(SCROLL_WAIT) + click('QR-Codes'), keepModal: true, clipD: '#modal', dev: ['desk'] },
  { n: 'qr-shelf', url: '/#stock', js: click('Werkzeuge') + pause(SCROLL_WAIT) + click('QR-Codes') + pause(1500) + click('Fächer') + pause(1200) + click('Filament-Regal')
    + pause(SCROLL_WAIT) + scrollAt('#modal label', 'Klemme', ABOVE_CLIP), keepModal: true, dev: ['mob'], mh: 940 },
  { n: 'set-other', url: '/#settings?g=others', mh: 1300, clipD: 'details[data-grp="others"]', h: 1400 },
  { n: 'set-features', url: '/#settings?g=features', dev: ['desk'], clipD: 'details[data-grp="features"]', h: 1400 },
  { n: 'set-printer', url: '/#settings?g=printer', mh: 1300, jsD: click('H2C Werkbank'), clipD: 'details[data-grp="printer"]', h: 1400 },
  { n: 'set-account', url: '/#settings?g=account', dev: ['desk'], clipD: 'details[data-grp="account"]', h: 1400 },
  { n: 'set-power', url: '/#settings?g=power', dev: ['desk'], clipD: 'details[data-grp="power"]', h: 1400 },
  { n: 'set-ai', url: '/#settings?g=ki', js: `${AI_CLAUDE}\n${scrollTo('details[data-grp="ki"]')}`, clipD: 'details[data-grp="ki"]', h: 1400 },
  { n: 'help', url: '/#help', ...PC_VIEW },
  { n: 'tablet', url: '/#tablet', dev: ['tab'], wait: 4000 },
  // ---- Booklet "Layerholm presented" (vdesk-*, vmob-*) ----
  { n: 'printer', url: (I) => `/#printer?p=${I.h2c.id}`, dev: ['vdesk', 'vmob'], wait: 4000 },
  { n: 'ams', url: '/#ams', store: (I) => ({ curPrinter: String(I.h2c.id) }), dev: ['vdesk'], wait: 4000 },
  { n: 'stock', url: '/#stock', dev: ['vdesk'] },
  { n: 'spool', url: (I) => `/#spool?id=${I.spool}`, keepModal: true, dev: ['vmob'] },
  { n: 'wishes', url: '/#wishes', dev: ['vdesk'] },
  { n: 'guest', url: '/', gateway: true, who: 'anna', js: ALL_CARDS_OPEN, dev: ['vmob'] },
  { n: 'queue', url: '/#printer?t=queue', dev: ['vdesk'] },
  { n: 'what-costs', url: '/#glance', js: WHAT_COSTS_JS, keepModal: true, dev: ['vmob'] },
  { n: 'analysis', url: '/#analysis', dev: ['vdesk'] },
  { n: 'style-light', url: '/#stock', dev: ['vmob'], store: { uiPref: JSON.stringify({"theme":"light"}) } },
  { n: 'style-dark', url: '/#stock', dev: ['vmob'], store: { uiPref: JSON.stringify({"theme":"dark"}) } },
  { n: 'style-glass', url: '/#stock', dev: ['vmob'], store: { uiPref: JSON.stringify({"theme":"light","style":"glass"}) } },
  { n: 'style-win', url: '/#stock', dev: ['vmob'], store: { uiPref: JSON.stringify({"theme":"light","style":"win"}) } },
  { n: 'style-workshop', url: '/#stock', dev: ['vmob'], store: { uiPref: JSON.stringify({"theme":"light","style":"workshop"}) } },
  { n: 'style-contrast', url: '/#stock', dev: ['vmob'], store: { uiPref: JSON.stringify({"theme":"light","style":"contrast"}) } },
  { n: 'style-night', url: '/#stock', dev: ['vmob'], store: { uiPref: JSON.stringify({"theme":"dark","style":"night"}) } },
  { n: 'style-mac', url: '/#stock', dev: ['vmob'], store: { uiPref: JSON.stringify({"theme":"light","style":"mac","accent":"own","accentOwn":"#d9480f"}) } },
  { n: 'tg-one', html: () => tgHtml(TG_ONE()), url: '', who: null, dev: ['mob'], mh: 740, bare: true },
  { n: 'tg-two', html: () => tgHtml(TG_TWO()), url: '', who: null, dev: ['mob'], mh: 740, bare: true },
];

/** Images of the chapters written as steps (tools/guide-images-steps.mjs); they run after the others, in this order. */
const STEP_SHOTS = stepShots({ api, click, pause, fill, dataDir: DATA });
/** Images of the newer functions (tools/guide-images-features.mjs); they run last, with data and switches of their own. */
const FEATURE_SHOTS = featureShots({ pause });
/** Images of the functions of 31.12. (tools/guide-images-newer.mjs): after all others, with their own data. */
const NEWER_SHOTS = newerShots({ pause, whatCosts: WHAT_COSTS_JS });

/**
 * Device for an image: PC, tablet, phone or a device of the booklet "presented"; height adjustable per image.
 * @param {any} shot image from SHOTS
 * @param {string} dk device key
 * @returns {{ dev: any, sharp: boolean }}
 */
function deviceFor(shot, dk) {
  const dev = { ...(VDEV[dk] || (dk === 'desk' ? DESK : dk === 'tab' ? TAB : MOB)) };
  const armed = !!VDEV[dk];
  if (shot.h && dk === 'desk' && !armed) dev.height = shot.h;
  if (shot.mh && dk === 'mob' && !armed) dev.height = shot.mh;
  return { dev, sharp: armed };
}
/** Longest wait for a page in --check (ms); what a script needs, it waits for itself */
const CHECK_PAGE_MS = 1200;
/** --check goes on as soon as no request is open and the page has not changed for this long (ms) */
const CHECK_QUIET_MS = 400;
/** Runs before the page scripts in --check: counts the open requests and notes the last change of the page. */
const ACTIVITY_SCRIPT = `(() => { const a = window.__activity = { busy: 0, changed: Date.now() }, f = window.fetch;
  window.fetch = function (...args) { a.busy += 1; return f.apply(this, args).finally(() => { a.busy -= 1; a.changed = Date.now(); }); };
  new MutationObserver(() => { a.changed = Date.now(); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); })()`;
/**
 * --check: wait until the page is quiet, at most CHECK_PAGE_MS (a page that keeps changing waits the whole time).
 * @param {(m: string, p?: any) => Promise<any>} s commands to the tab
 * @returns {Promise<void>}
 */
async function pageQuiet(s) {
  await until(() => evaluate(s, DRAWN), WAIT_MS, CHECK_TICK_MS);
  await until(() => evaluate(s, `const a = window.__activity; return document.readyState === 'complete' && !!a && a.busy === 0
    && Date.now() - a.changed >= ${CHECK_QUIET_MS};`), CHECK_PAGE_MS, CHECK_TICK_MS);
}
const CHECK_TICK_MS = 50; // how often pageQuiet() looks
/** Address of the app for this image: passkeys need a name instead of an IP address. @param {any} shot @returns {string} */
const originOf = (shot) => (shot.localName ? H.replace('127.0.0.1', 'localhost') : H);
/**
 * Open the page of the image: app path or generated HTML file; close an open dialog unless the image wants to show it.
 * @param {any} page tab from newPage
 * @param {any} shot image from SHOTS
 * @param {any} I IDs from seed()
 * @returns {Promise<void>}
 */
async function pageOpen(page, shot, I) {
  let target = (shot.gateway ? gateway.G : originOf(shot)) + (typeof shot.url === 'function' ? shot.url(I) : shot.url);
  if (shot.html) {
    const file = path.join(TMP, `${shot.n}.html`);
    fs.writeFileSync(file, shot.html());
    target = `file:///${file.replace(/\\/g, '/')}`;
  }
  if (shot.headers) await page.s('Network.setExtraHTTPHeaders', { headers: shot.headers });
  await page.s('Page.navigate', { url: target });
  if (CHECK) await pageQuiet(page.s); else await sleep(shot.wait || 2500);
  await evaluate(page.s, `const d = document.querySelector('#modal'); if (d && d.open && !${!!shot.keepModal}) d.close();`);
}
/**
 * Run the scripts of the image: js always, jsM only on the phone, jsD only on the PC.
 * @param {any} page tab from newPage
 * @param {any} shot image from SHOTS
 * @param {string} dk device key
 * @returns {Promise<void>}
 */
async function scriptsRun(page, shot, dk) {
  const later = shot.jsFrom && shot.jsFrom(globalThis.IDS);
  for (const js of [shot.js, later, dk === 'mob' && shot.jsM, dk === 'desk' && shot.jsD].filter(Boolean)) {
    await evaluate(page.s, js);
    await sleep(CHECK ? CHECK_PAUSE_MS : shot.after || 1500);
  }
  for (const what of await evaluate(page.s, 'return window.__missing || [];') || []) problem(`${dk}-${shot.n}: not found: ${what}`);
  const clip = dk.endsWith('desk') ? (shot.clipD || shot.clip) : (shot.clipM || shot.clip);
  const wide = `return (document.querySelector(${JSON.stringify(clip)})?.getBoundingClientRect().width || 0) >= ${CLIP_MIN_PX};`;
  if (clip && !await until(() => evaluate(page.s, wide))) problem(`${dk}-${shot.n}: nothing, or only an icon, matches ${clip}`);
  await evaluate(page.s, 'document.activeElement?.blur();'); // no focus ring around the button the script or the dialog chose
}
/** Narrowest excerpt (CSS px): below it the selector caught an icon instead of the drawing */
const CLIP_MIN_PX = 150;
/** Pause instead of the drawing times in --check (ms) */
const CHECK_PAUSE_MS = 300;
/**
 * Excerpt for a single element (clip, clipD on the PC, clipM on the phone); the file then has no desk-/mob- prefix; otherwise null.
 * @param {any} page tab from newPage
 * @param {any} shot image from SHOTS
 * @param {string} dk device key
 * @returns {Promise<{ x: number, y: number, width: number, height: number }|null>}
 */
async function excerpt(page, shot, dk) {
  const clipSel = dk === 'desk' ? (shot.clipD || shot.clip) : (shot.clipM || shot.clip);
  if (!clipSel) return null;
  // The page area starts below the sticky title bar: scrolled into view it would lie under the bar. So from the top of the page, bar included.
  return evaluate(page.s, `const e = document.querySelector(${JSON.stringify(clipSel)}); if (!e) return null; const area = e.id === 'view';
    if (area) scrollTo(0, 0); else e.scrollIntoView({ block: 'start' });
    const r = e.getBoundingClientRect(), pad = area ? 0 : 6; // around the page area sit the menu and the top bar
    const bar = area && document.querySelector('header.topbar')?.getBoundingClientRect(), top = bar && bar.height ? bar.top : r.top;
    return { x: r.x + scrollX - pad, y: top + scrollY - pad, width: r.width + 2 * pad, height: Math.min(r.bottom - top + 2 * pad, ${shot.maxH || 1150}) };`);
}
/**
 * Take one image and write it as JPEG into the image folder.
 * @param {any} shot image from SHOTS
 * @param {string} dk device key
 * @returns {Promise<void>}
 */
async function shoot(shot, dk) {
  const { dev, sharp: armed } = deviceFor(shot, dk);
  const I = globalThis.IDS;
  if (shot.before) await shot.before(I);
  const page = await newPage(dev, shot.who === undefined ? 'a' : shot.who, typeof shot.store === 'function' ? shot.store(I) : (shot.store || {}), !!shot.gateway,
    originOf(shot));
  try {
    await pageOpen(page, shot, I);
    await scriptsRun(page, shot, dk);
    if (CHECK) return;
    const rect = await excerpt(page, shot, dk);
    // Rendering always uses deviceScaleFactor 2. Excerpts and phone images stay in full resolution (2 pixels per
    // CSS pixel); whole PC/tablet pages are shrunk to 1.6; in the booklet about 120–180 mm wide, so still above
    // 300 dpi, but the manual stays below 15 MB. Quality 77: at double resolution no visible artifacts in the text.
    // Chrome embeds the JPEG data unchanged when printing to PDF (no second shrinking or compressing).
    const ms = scale(shot, { dk, dev, armed, rect, full: FULL });
    const pos = rect ? null : await evaluate(page.s, 'return { x: scrollX, y: scrollY };');
    const area = rect || { x: pos ? pos.x : 0, y: pos ? pos.y : 0, width: dev.width, height: dev.height };
    const { data } = await page.s('Page.captureScreenshot', { format: 'jpeg', quality: armed ? 88 : QUALITY, captureBeyondViewport: !!rect,
      clip: { ...area, scale: ms } });
    const file = path.join(OUT, shot.bare ? `${shot.n}.jpg` : `${dk}-${shot.n}.jpg`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    console.log(`  ${path.basename(file)}`);
  } finally { await page.close(); if (shot.after_shot) await shot.after_shot(I); }
}

/** --check: shots against the source, sample data against the server, words in the database. @param {any} ids @returns {Promise<void>} */
async function check(ids) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(DATA, 'layerholm.db'), { readOnly: true });
  const shots = shotProblems([...SHOTS, ...STEP_SHOTS, ...FEATURE_SHOTS, ...NEWER_SHOTS], { ...ids, features: { spool: 0 }, newer: { offer: {} } });
  for (const p of [...shots, ...databaseProblems(db), ...await seedProblems(api, GATEWAY_CALLS)]) problem(p);
  db.close();
}

/** Take the images of a list that match the filter. @param {any[]} shots @returns {Promise<void>} */
async function shootAll(shots) {
  const jobs = shots.filter((x) => !FILTER.length || FILTER.some((f) => x.n.includes(f)))
    .flatMap((shot) => (shot.dev || both).filter((k) => CHECK || ONLY_V === k.startsWith('v')).map((dk) => ({ shot, dk })));
  const open = [];
  for (const { shot, dk } of jobs) {
    const alone = !CHECK || !!shot.before || !!shot.after_shot || !!shot.alone;
    if (alone || open.length === CHECK_PAGES) await Promise.all(open.splice(0));
    const job = shootSafely(shot, dk);
    if (alone) await job; else open.push(job);
  }
  await Promise.all(open);
}
/** --check opens this many pages at once; an image that changes data (before, after_shot, alone) runs alone, and pictures are always taken one by one */
const CHECK_PAGES = 4;
/** One image; a failure is noted as a problem and the next image follows. @param {any} shot @param {string} dk @returns {Promise<void>} */
async function shootSafely(shot, dk) {
  try { await shoot(shot, dk); } catch (e) { problem(`${dk}-${shot.n}: ${e.message}`); }
}
/** Images of the step chapters with their own data on top (only if the filter asks for one). @param {any} ids @returns {Promise<void>} */
async function shootSteps(ids) {
  if (ONLY_V || (FILTER.length && ![...STEP_SHOTS, ...FEATURE_SHOTS, ...NEWER_SHOTS].some((shot) => FILTER.some((f) => shot.n.includes(f))))) return;
  ids.steps = await seedSteps(api, DATA);
  const invoicing = STEP_SHOTS.findIndex((shot) => shot.n === 'step-direct-issue') + 1;
  await shootAll(STEP_SHOTS.slice(0, invoicing));
  await laterFeatures(api);
  await shootAll(STEP_SHOTS.slice(invoicing));
  ids.features = await seedFeatureData({ api, upload, dataDir: DATA, reports: REPORTS, trays, fillCompartments: seedCompartments, pause: () => sleep(REPORT_PAUSE_MS) });
  await shootAll(FEATURE_SHOTS);
  ids.newer = await seedNewerData({ api, upload, wait: sleep, dataDir: DATA, reports: REPORTS, series: SERIES_NEWER, pause: () => sleep(REPORT_PAUSE_MS), origin: H,
    cookie: jar.a, problem });
  await shootAll(NEWER_SHOTS);
}
/** The third printer of the images of the newer functions: it prints the plate with the failed part */
const SERIES_NEWER = '03900A000000003';
/** Time for the reports of a new printer to arrive (ms) */
const REPORT_PAUSE_MS = 7000;

try {
  console.log('Starting Layerholm with sample data ...');
  await startApp();
  const ids = await seed();
  globalThis.IDS = ids;
  await api('POST', 'auth/login', { name: 'Alex', password: PW }, 'a');
  await api('POST', 'auth/login', { name: 'Sam', password: PW }, 'sam');
  const cl = await api('GET', 'changelog'); NEWEST = cl && cl.entries && cl.entries[0] ? cl.entries[0].title : '';
  await sleep(6000); // let the printer dummy connect, create the AMS
  await seedLater(ids);
  if (CHECK) await check(ids);
  await startChrome();
  await shootAll(SHOTS);
  await shootSteps(ids);
  if (CHECK) for (const p of await seedProblems(api, GATEWAY_CALLS)) if (!PROBLEMS.includes(p)) problem(p);
  // the quick start booklet shows an empty installation: its own app, clicked through step by step
  if (!ONLY_V && (!FILTER.length || FILTER.some((f) => 'start-'.includes(f)))) await quickstartImages({ newPage, evaluate, sleep, problem, out: OUT, check: CHECK });
} catch (e) {
  console.error(`Aborted: ${e && e.stack || e}`);
  process.exitCode = 1;
} finally {
  // Browser.close first: Edge hands over to a second process and the one we started ends, killing it would then reach nothing
  if (ws) await Promise.race([cdp('Browser.close'), sleep(QUIT_WAIT_MS)]).catch(() => { /* gone already: nothing to close */ });
  try { ws && ws.close(); } catch { /* ignore */ }
  if (chrome) treeKill(chrome); // the whole tree: on Windows the helper processes of the browser would stay
  if (srv) srv.kill();
  if (gateway) await gateway.stop();
  clearInterval(ticker);
  for (const s of mqttClients.keys()) s.destroy();
  mqtt.close();
  await sleep(1500);
  try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 }); } catch (e) { console.warn(`Temp folder stays: ${e.message}`); }
  console.log('Done: server, dummy and Chrome ended, temp folder deleted.');
  console.log(`${PROBLEMS.length} problem(s)${PROBLEMS.length ? `:\n  ${PROBLEMS.join('\n  ')}` : ''}`);
  if (PROBLEMS.length) process.exitCode = 1;
}
