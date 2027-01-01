// Images of the quick start booklet (booklets/images/mob-start-*.jpg), called by tools/guide-images.mjs.
// They show the first half hour of a new user, so they need their own empty Layerholm: setup code, first account, wizard, printer,
// first spool, AMS slot, first print. The printer is the stand-in of the tests (tests/fake-bambu.mjs, TLS like a real one), no real
// printer and no network service. The script clicks every step the booklet describes, so a renamed button shows up as a problem
// (also with --check).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fakeBambu } from '../tests/fake-bambu.mjs';
import { zipBuild } from '../tests/zip-build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Phone size of the images; the height is chosen so that three images fit side by side on an A4 page */
const PHONE = { width: 390, height: 640, scale: 2, mobile: true };
const SERIAL = '01P00A000000002', ACCESS_CODE = '12345678', JOB = 'Handyhalter';
/** Invented password of the throw-away installation */
const PASSWORD = 'sample-access-1';
const JPEG_QUALITY = 77;
/** Waits in ms: after a click, after a page change, for the printer, between two reports of the stand-in, for the start of the app */
const CLICK_MS = 1500, PAGE_MS = 2500, PRINTER_MS = 8000, REPORT_MS = 1000, START_MS = 250, START_TRIES = 120;
/** Removing the data folder: the server may still hold the database for a moment */
const RM_TRIES = 8, RM_PAUSE_MS = 300;
/** AMS slot numbers of the stand-in */
const SLOTS = ['0', '1', '2', '3'];
/** Filament left in slot 1 (%, the new spool of step 3 is full), idle temperature of nozzle and bed, length of a tray id */
const REMAIN = 100, IDLE_TEMP = 25, UUID_LENGTH = 32;
/** Longest wait for a button or field: tries and pause */
const FIND_TRIES = 40, FIND_PAUSE_MS = 250;

/** The sliced file on the printer: one black PLA filament, 18.4 g, 42 minutes. */
const SLICE = '<?xml version="1.0" encoding="UTF-8"?><config><plate><metadata key="index" value="1"/><metadata key="prediction" value="2520"/>'
  + '<metadata key="weight" value="18.40"/><filament id="1" type="PLA" color="#000000" used_m="6.10" used_g="18.40" used_for_object="true" directly_used="true"/>'
  + '</plate></config>';

/** What the stand-in reports about its print; changed by the steps below. */
const PRINT = { gcode_state: 'IDLE', mc_percent: 0, mc_remaining_time: 0, layer_num: 0, total_layer_num: 0, subtask_name: '', gcode_file: '' };
const RUNNING = { gcode_state: 'RUNNING', mc_percent: 5, mc_remaining_time: 42, layer_num: 3, total_layer_num: 120, subtask_name: JOB,
  gcode_file: `${JOB}.gcode.3mf` };
const DONE = { gcode_state: 'FINISH', mc_percent: 100, mc_remaining_time: 0, layer_num: 120 };

/** One full AMS slot (black PLA), three empty ones. @returns {object[]} */
const trays = () => SLOTS.map((id) => (id !== '0' ? { id, tray_type: '', tray_color: '00000000', remain: -1 }
  : { id: '0', tray_type: 'PLA', tray_sub_brands: 'PLA Basic', tray_color: '000000FF', remain: REMAIN, nozzle_temp_min: '190', nozzle_temp_max: '230',
    tray_uuid: '0'.repeat(UUID_LENGTH) }));

/** Report of a P1S with one AMS. @returns {object} */
const report = () => ({ ...PRINT, print_error: 0, hms: [], nozzle_temper: IDLE_TEMP, bed_temper: IDLE_TEMP, nozzle_diameter: '0.4',
  ams: { ams_exist_bits: '1', tray_now: PRINT.gcode_state === 'RUNNING' ? '0' : '255', ams: [{ id: '0', humidity: '3', temp: '24.0', tray: trays() }] } });

/** Code for the app process: send the fixed printer ports to the stand-in. @param {Record<number, number>} ports @returns {string} */
const redirect = (ports) => 'data:text/javascript,import tls from "node:tls";import {syncBuiltinESMExports} from "node:module";const c=tls.connect;'
  + `const to=${JSON.stringify(ports)};tls.connect=function(o,...r){return c.call(tls,to[o?.port]?{...o,port:to[o.port]}:o,...r)};syncBuiltinESMExports();`;

/** A free port on 127.0.0.1. @returns {Promise<number>} */
const freePort = () => new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = /** @type {net.AddressInfo} */ (s.address()); s.close(() => resolve(port)); });
});

/** Start the app on an empty data folder. @param {string} data @param {number} port @param {Record<number, number>} ports printer ports */
function serverStart(data, port, ports) {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, NO_BOT: '1', LAYERHOLM_HMS_URL: 'http://127.0.0.1:9/hms-off' };
  delete env.LAYERHOLM_SETUP_CODE;
  delete env.BAMBU_PLAIN;
  const lock = `--import=${pathToFileURL(path.join(ROOT, 'tests', 'network-block.mjs')).href}`;
  return spawn(process.execPath, ['--disable-warning=ExperimentalWarning', lock, `--import=${redirect(ports)}`, 'server.js'],
    { cwd: path.join(ROOT, 'layerholm'), stdio: 'ignore', env });
}

/**
 * Start the empty app (setup code on, network locked) and the printer stand-in.
 * @param {any} tools functions of guide-images.mjs
 * @returns {Promise<{ url: string, data: string, stop: () => Promise<void>, report: () => void }>}
 */
async function appStart(tools) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-images-start-'));
  const printer = await fakeBambu({ serial: SERIAL, code: ACCESS_CODE, folders: { '/': [{ name: `${JOB}.gcode.3mf`,
    data: zipBuild([['Metadata/slice_info.config', SLICE]]) }] } });
  const ticker = setInterval(() => printer.report(report()), REPORT_MS);
  const port = await freePort();
  const server = serverStart(data, port, printer.ports);
  /** End server and stand-in and remove the data folder. */
  const stop = async () => {
    clearInterval(ticker);
    server.kill();
    await printer.stop();
    await tools.sleep(CLICK_MS);
    fs.rmSync(data, { recursive: true, force: true, maxRetries: RM_TRIES, retryDelay: RM_PAUSE_MS });
  };
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < START_TRIES; i++) {
    try { await fetch(`${url}/api/auth/state`); return { url, data, stop, report: () => printer.report(report()) }; } catch { await tools.sleep(START_MS); }
  }
  await stop();
  throw new Error('quick start images: the server does not start');
}

/** Script in the page: the first visible element of the selector whose text is (or contains) the text; null after the time is up. */
const FIND = `const find = async (selector, text) => {
  for (let i = 0; i < ${FIND_TRIES}; i++) {
    const scope = document.querySelector('#modal[open]') || document;
    const all = [...scope.querySelectorAll(selector)].filter((e) => e.getClientRects().length);
    const hit = all.find((e) => e.innerText.trim() === text) || all.find((e) => e.innerText.includes(text));
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, ${FIND_PAUSE_MS}));
  }
  return null;
};`;

/** The steps of one tab: click, type, take an image. @param {any} tools @param {any} tab @param {string} url */
function steps(tools, tab, url) {
  /** Run a script in the page. */
  const run = (js) => tools.evaluate(tab.s, js);
  /** Open a path of the app. */
  const open = async (p) => { await tab.s('Page.navigate', { url: url + p }); await tools.sleep(PAGE_MS); };
  /** Click the button, link or entry with this text. */
  const click = async (text, ms = CLICK_MS, selector = 'button, a, summary, label, [role=tab]') => {
    if (!await run(`${FIND} const e = await find(${JSON.stringify(selector)}, ${JSON.stringify(text)}); if (e) e.click(); return !!e;`)) {
      tools.problem(`quick start: not found: "${text}"`);
    }
    await tools.sleep(ms);
  };
  /** Set the value of a field (CSS selector). */
  const type = async (selector, value) => {
    if (!await run(`const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return false; e.value = ${JSON.stringify(value)};
      e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true;`)) {
      tools.problem(`quick start: no field ${selector}`);
    }
  };
  return { run, open, click, type, image: imager(tools, tab, run) };
}

/** Scroll the element to the top of the window and write the image. @param {any} tools @param {any} tab @param {(js: string) => any} run */
function imager(tools, tab, run) {
  return async (name, selector = '') => {
    if (selector) await run(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'start' });`);
    await tools.sleep(CLICK_MS);
    if (tools.check) return;
    const { data } = await tab.s('Page.captureScreenshot', { format: 'jpeg', quality: JPEG_QUALITY });
    fs.writeFileSync(path.join(tools.out, `mob-start-${name}.jpg`), Buffer.from(data, 'base64'));
    console.log(`  mob-start-${name}.jpg`);
  };
}

/** Setup code and first account. @param {ReturnType<typeof steps>} t @param {string} data data folder */
async function account(t, data) {
  await t.open('/');
  await t.type('#auth-setup-code', 'ABCD-EFGH-JKMN');
  await t.image('code');
  await t.type('#auth-setup-code', fs.readFileSync(path.join(data, 'setup-code.txt'), 'utf8').trim());
  await t.click('Weiter');
  await t.type('#auth-form [name=name]', 'Alex');
  await t.type('#auth-form [name=password]', PASSWORD);
  await t.type('#auth-form [name=password2]', PASSWORD);
  await t.image('account');
  await t.click('Konto anlegen', PRINTER_MS);
}

/** The five steps of the wizard. @param {ReturnType<typeof steps>} t */
async function assistant(t) {
  await t.click('Weiter', PAGE_MS);
  await t.image('assistant');
  await t.click('Von Hand eintragen');
  await t.click('Weiter', PAGE_MS);
  await t.click('Weiter');
  await t.click('Später entscheiden');
  await t.click('Los geht’s', PAGE_MS);
  await t.click('Nein'); // the question about the tour would push the pictured content off the phone screen
}

/** The printer card: example values for the image, then the stand-in. @param {ReturnType<typeof steps>} t */
async function printerCard(t) {
  const card = '#view form:has([name=ip])';
  for (const [name, value] of [['name', 'Mein P1S'], ['model', 'P1S'], ['ip', '192.168.1.50'], ['serial', SERIAL], ['code', ACCESS_CODE]]) {
    await t.type(`${card} [name=${name}]`, value);
  }
  // A touch ends the app's own jump back to the top of the card (jumpKeep). Then scroll so that IP address, serial number
  // and access code of the booklet text are visible.
  await t.run("window.dispatchEvent(new Event('pointerdown')); document.activeElement?.blur();");
  await t.image('printer', `${card} label:has([name=model])`);
  await t.type(`${card} [name=ip]`, '127.0.0.1');
  await t.click('Speichern & verbinden', PRINTER_MS);
}

/** First spool with a new storage location. @param {ReturnType<typeof steps>} t */
async function firstSpool(t) {
  await t.click('Erste Rolle anlegen →', PAGE_MS);
  await t.click('Erste Rolle anlegen');
  for (const [name, value] of [['manufacturer', 'Bambu Lab'], ['material', 'PLA Basic'], ['color', 'Schwarz'], ['color_hex', '#000000']]) {
    await t.type(`#modal [name=${name}]`, value);
  }
  await t.run('const l = document.querySelector("#modal [name=location]"); l.selectedIndex = 1; l.dispatchEvent(new Event("change", { bubbles: true }));');
  await t.run(`await new Promise((r) => setTimeout(r, ${CLICK_MS}));
    const i = [...document.querySelectorAll('#modal input[type=text]')].find((e) => e.getClientRects().length && !e.name && !e.closest('details'));
    i.value = 'Regal Keller'; i.dispatchEvent(new Event('input', { bubbles: true }));`);
  await t.image('spool', '#modal [name=manufacturer]');
  await t.click('Anlegen');
  await t.click('Speichern', PAGE_MS);
}

/** Put the spool into slot 1: a tap on the slot of the drawing, then on the spool. @param {ReturnType<typeof steps>} t */
async function slot(t) {
  await t.open('/#ams');
  await t.run(`document.querySelector('#view .lv-hit')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));`);
  await t.run(`await new Promise((r) => setTimeout(r, ${CLICK_MS}));`);
  await t.image('slot');
  await t.click('Bambu Lab PLA Basic Schwarz', PAGE_MS, '#modal button, #modal .item, #modal [data-id]');
  await t.image('ams');
}

/** The first print: the app books it at the start; then history and correction. @param {ReturnType<typeof steps>} t @param {() => void} send */
async function firstPrint(t, send) {
  Object.assign(PRINT, RUNNING);
  send();
  await t.run(`await new Promise((r) => setTimeout(r, ${PRINTER_MS}));`);
  await t.open('/#printer?t=printer');
  await t.image('print');
  Object.assign(PRINT, DONE);
  send();
  await t.run(`await new Promise((r) => setTimeout(r, ${PRINTER_MS}));`);
  await t.open('/#printer?t=history');
  await t.image('history');
  await t.click(JOB, PAGE_MS, '#view .item');
  await t.image('correct');
}

/** The tour, first step. @param {ReturnType<typeof steps>} t */
async function tour(t) {
  await t.open('/#stock');
  await t.run('tourStart();');
  await t.image('tour');
}

/**
 * Click through the first half hour on an empty installation and write the images of the quick start booklet.
 * @param {{ newPage: Function, evaluate: Function, sleep: Function, problem: (text: string) => void, out: string, check: boolean }} tools
 * @returns {Promise<void>}
 */
export async function quickstartImages(tools) {
  Object.assign(PRINT, { gcode_state: 'IDLE', mc_percent: 0 });
  const app = await appStart(tools);
  const tab = await tools.newPage(PHONE, null);
  try {
    await tab.s('Network.clearBrowserCookies');
    const t = steps(tools, tab, app.url);
    await account(t, app.data);
    await assistant(t);
    await printerCard(t);
    await firstSpool(t);
    await slot(t);
    await firstPrint(t, app.report);
    await tour(t);
  } finally {
    await tab.close();
    await app.stop();
  }
}
