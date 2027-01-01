// World of tests/spool-slot-booking-test.mjs: the real app on its own process and a Bambu stand-in (tests/fake-bambu.mjs) with an AMS. The
// stand-in pushes the state the test sets; the app reads it through its real adapter, books the print and finishes it.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, waitUntil, TESTS } from './helpers.mjs';
import { pathToFileURL } from 'node:url';
import { fakeBambu } from './fake-bambu.mjs';
import { zipFiles } from '../layerholm/lib/util/zip.js';

const SERIAL = '01S00A000000001', CODE = 'c0ffee12', PUSH_MS = 120, WAIT_MS = 30000;
/** The app matches the reported AMS units with its own at most once a minute (lib/inventory/ams-detection.js): a second unit can take that long */
const UNITS_WAIT_MS = 90000;
export const RED = '#FF0000', BLACK = '#000000';
export const LOGIN = { name: 'chef', password: 'slot-booking-123' };

/** Print file with the given filaments. @param {string} name @param {Array<{ g: number, color?: string }>} filaments */
function project(name, filaments) {
  const rows = filaments.map((f, i) => `<filament id="${i + 1}" type="PLA" color="${f.color || RED}" used_g="${f.g}"/>`).join('');
  const slice = `<config><plate><metadata key="index" value="1"/><metadata key="prediction" value="1800"/>${rows}</plate></config>`;
  return { name: `${name}.gcode.3mf`, data: zipFiles([['Metadata/slice_info.config', slice]]) };
}

/**
 * What the printer says: AMS units with four slots, the slot it prints from, progress and state.
 * @param {any} s state of the stand-in
 * @returns {object}
 */
function report(s) {
  /** One slot as the printer reports it. */
  const tray = (/** @type {any} */ t, /** @type {number} */ i) => (t ? { id: String(i), tray_type: 'PLA', tray_color: `${t.slice(1)}FF` } : { id: String(i) });
  const units = s.units.map((trays, u) => ({ id: String(u), tray: trays.map(tray) }));
  const h2 = s.nozzles && { extruder: { state: s.active << 4, info: s.nozzles.map((global, id) => ({ id, snow: ((global >> 2) << 8) | (global & 3) })) } };
  return { command: 'push_status', gcode_state: s.state, mc_percent: s.percent, task_id: String(s.task), subtask_name: s.name,
    gcode_file: `${s.name}.gcode.3mf`, stg_cur: s.stage, ams: { ams: units, tray_now: String(s.tray) },
    mapping: s.mapping || [],
    vt_tray: { id: '254', tray_type: 'PLA', tray_color: 'FF0000FF' }, ...(h2 ? { device: h2 } : {}), ...s.extra };
}

/** The app with one Bambu printer and its stand-in. @param {{ args?: string[], env?: Record<string, string> }} [more] for the app server @returns {Promise<any>} */
export async function slotWorld({ args = [], env: more = {} } = {}) {
  const card = [], fake = await fakeBambu({ serial: SERIAL, code: CODE, folders: { '/cache': card, '/': [], '/model': [] } });
  const printer = { state: 'IDLE', percent: 0, task: 0, name: '', tray: 255, stage: 0, units: [[null, null, null, null]], nozzles: null, active: 0 };
  const timer = setInterval(() => { if (!printer.silent) fake.report(report(printer)); }, PUSH_MS);
  const env = { LH_FAST_K: '5', LH_FAST_PORTS: Object.entries(fake.ports).map(([a, b]) => `${a}:${b}`).join(','), ...more };
  const world = { fake, card, printer, timer, app: null };
  world.app = await startServer({ keepData: true, env, args: ['--import', pathToFileURL(path.join(TESTS, 'fast-clock.mjs')).href, ...args] });
  world.call = client(world.app.H);
  await must(world, 'POST', 'auth/setup', LOGIN);
  await must(world, 'PUT', 'settings', { auto_book: 1 });
  world.pid = (await must(world, 'POST', 'printers', { name: 'P', active: true })).id;
  await must(world, 'PUT', 'printer/config', { id: world.pid, iface: 'bambu', enabled: true, fetch: true, ip: '127.0.0.1', serial: SERIAL, code: CODE, model: 'P1S' });
  return world;
}
/** Request that must succeed. @param {any} w @param {string} method @param {string} route @param {any} [body] */
export async function must(w, method, route, body) {
  const answer = await w.call(method, route, body);
  if (answer.status >= 400) throw new Error(`${method} ${route}: ${answer.status} ${JSON.stringify(answer.body)}`);
  return answer.body;
}
/** Rows of the app's database. @param {any} w @param {string} sql @param {...any} args @returns {any[]} */
export function rows(w, sql, ...args) {
  const db = new DatabaseSync(path.join(w.app.data, 'layerholm.db'), { readOnly: true });
  try { return db.prepare(sql).all(...args); } finally { db.close(); }
}
/** The AMS units of the app (set up by the app from the reports), in the order of the printer. */
async function units(w, count) {
  /** AMS units the app has for this printer. */
  const own = () => rows(w, "SELECT id FROM ams_units WHERE printer_id = ? AND type <> 'Extern' ORDER BY sort, id", w.pid);
  if (!await waitUntil(() => own().length >= count, UNITS_WAIT_MS)) throw new Error(`AMS units not set up: ${JSON.stringify(own())}`);
  return own();
}
/**
 * Spools into the slots: a list per unit of { slot, rest, color, extra } (rest null = unknown).
 * @param {any} w
 * @param {Array<Array<{ rest?: number|null, color?: string, extra?: object }|null>>} layout
 * @returns {Promise<number[]>} spool numbers in the order of the layout
 */
export async function load(w, layout) {
  w.printer.units = layout.map((slots) => [0, 1, 2, 3].map((i) => (slots[i] ? slots[i].color || RED : null)));
  const own = await units(w, layout.length);
  const ids = [];
  for (const [u, slots] of layout.entries()) {
    for (const [i, spec] of slots.entries()) if (spec) ids.push(await add(w, own[u].id, i + 1, spec));
  }
  w.printer.spools = [...ids];
  return ids;
}
/** A spool, put into a slot. @param {any} w @param {number} unit @param {number} slot @param {{ rest?: number|null, color?: string, extra?: object }} spec */
export async function add(w, unit, slot, { rest = 1000, color = RED, extra = {} }) {
  const id = await create(w, { rest, color, extra });
  if (unit) await must(w, 'POST', 'ams/load', { unit_id: unit, slot, spool_id: id });
  return id;
}
/** A spool that is not in any slot. @param {any} w @param {{ rest?: number|null, color?: string, extra?: object }} spec @returns {Promise<number>} */
export async function create(w, { rest = 1000, color = RED, extra = {} }) {
  const body = { manufacturer: 'Acme', material: 'PLA', color: color === RED ? 'Rot' : 'Schwarz', color_hex: color, weight_g: 1000, price: 20,
    status: 'opened', ...(rest === null ? {} : { remaining_g: rest }), ...extra };
  return (await must(w, 'POST', 'spools', body)).id;
}
/** Spools done with: out of the way for the next scenario. @param {any} w @param {number[]} ids */
export async function clear(w, ids) {
  for (const id of ids) await must(w, 'PUT', `spools/${id}`, { status: 'empty', _empty_ask: 1 });
}
/** Remainder of each spool. @param {any} w @param {number[]} ids @returns {Array<number|null>} */
export const rest = (w, ids) => ids.map((id) => rows(w, 'SELECT remaining_g AS g FROM spools WHERE id = ?', id)[0].g);
/** The job that runs now. @param {any} w */
export const job = (w) => rows(w, 'SELECT * FROM printer_jobs WHERE name = ? ORDER BY id DESC', w.printer.name)[0];

/**
 * Start a print and wait until the app has booked it.
 * @param {any} w
 * @param {{ name: string, file: Array<{ g: number, color?: string }>, tray?: number, nozzles?: number[], mapping?: number[] }} spec mapping = slots chosen when sending
 */
export async function start(w, { name, file, tray = 255, nozzles = null, mapping = null }) {
  w.card.push(project(name, file));
  Object.assign(w.printer, { state: 'RUNNING', percent: 0, task: w.printer.task + 1, name, tray, stage: 0, nozzles, active: 0, mapping });
  if (!await waitUntil(() => job(w)?.print_id, WAIT_MS)) throw new Error(`${name} not booked: ${JSON.stringify(job(w))}`);
  if (tray !== 255 || nozzles) await seen(w);
}
/** Wait until the app has noted the slot the printer names. @param {any} w */
export async function seen(w) {
  const p = w.printer, global = p.nozzles ? p.nozzles[p.active] : p.tray;
  const external = global === 254;
  const key = `${p.nozzles ? p.active : 0}:${external ? 254 : global >> 2}:${external ? 1 : (global & 3) + 1}`;
  /** Is the slot the latest entry of the history? */
  const noted = () => JSON.parse(job(w)?.tray_log || '[]').findLast((e) => String(e[1]).includes(':'))?.[1] === key;
  if (!await waitUntil(noted, WAIT_MS)) throw new Error(`slot ${key} not noted: ${job(w)?.tray_log}`);
}
/** Wait until the app has noted the spool that is now in the slot it prints from. @param {any} w @param {number} spool */
export async function noted(w, spool) {
  if (!await waitUntil(() => JSON.parse(job(w).tray_log || '[]').some((e) => e[2] === spool), WAIT_MS)) throw new Error(`spool ${spool} not noted: ${job(w).tray_log}`);
}
/** Nothing is heard from the printer for this long (the app cannot know what happened meanwhile). @param {any} w @param {number} ms */
export async function silence(w, ms) {
  w.printer.silent = true;
  await new Promise((resolve) => setTimeout(resolve, ms));
  w.printer.silent = false;
}
/** The printer stops reporting the print until the app gives up on its end, then goes on with it. @param {any} w */
export async function lose(w) {
  w.printer.state = 'IDLE';
  if (!await waitUntil(() => job(w).state === 'UNKNOWN', 2 * WAIT_MS)) throw new Error(`job not closed: ${JSON.stringify(job(w))}`);
}
/** A spool on the external holder. @param {any} w @param {number} rest @returns {Promise<number>} */
export async function holder(w, rest) {
  /** The holder, once the app has made it. */
  const own = () => rows(w, "SELECT id FROM ams_units WHERE printer_id = ? AND type = 'Extern'", w.pid);
  if (!await waitUntil(() => own().length, WAIT_MS)) throw new Error('no external holder');
  return add(w, own()[0].id, 1, { rest });
}
/** Printing on at this progress, from this slot. @param {any} w @param {number} percent @param {object} [change] */
export async function go(w, percent, change = {}) {
  Object.assign(w.printer, { percent, state: 'RUNNING', stage: 0, ...change });
  await seen(w);
  if (!await waitUntil(() => Math.abs(job(w).percent - percent) < 1, WAIT_MS)) throw new Error(`progress ${percent} not noted`);
}
/** The printer pauses. @param {any} w @param {number} stage print stage (6 = filament ran out) */
export async function pause(w, stage) {
  Object.assign(w.printer, { state: 'PAUSE', stage });
  if (!await waitUntil(() => job(w).state === 'PAUSE', WAIT_MS)) throw new Error('pause not noted');
}
/** The print ends; waits until the app has finished its booking. @param {any} w @param {'FINISH'|'FAILED'} [state] */
export async function finish(w, state = 'FINISH') {
  Object.assign(w.printer, { state, percent: state === 'FINISH' ? 100 : w.printer.percent, stage: 0 });
  /** Has the app booked the end? */
  const done = () => job(w).ended_at && rows(w, 'SELECT review FROM prints WHERE id = ?', job(w).print_id)[0].review !== 2;
  if (!await waitUntil(done, WAIT_MS)) throw new Error(`end not booked: ${JSON.stringify(job(w))}`);
  Object.assign(w.printer, { state: 'IDLE', tray: 255, nozzles: null });
}
/** Positions of the print of the current job: [spool, grams]. @param {any} w */
export const items = (w) => rows(w, 'SELECT spool_id, grams FROM print_items WHERE print_id = ? ORDER BY spool_id', job(w).print_id).map((i) => [i.spool_id, i.grams]);
/** Lines of the history of the current job. @param {any} w @returns {string[]} */
export const history = (w) => rows(w, 'SELECT title, text FROM job_events WHERE job_id = ?', job(w).id).map((e) => `${e.title}: ${e.text}`);
/** Restart the app hard. @param {any} w */
export async function restart(w) {
  w.app.srv.kill('SIGKILL');
  w.app = await w.app.restartServer();
  w.call = client(w.app.H);
  await must(w, 'POST', 'auth/login', LOGIN);
}
/** Stop app and stand-in. @param {any} w */
export async function close(w) {
  clearInterval(w.timer);
  await w.fake.stop();
  await w.app.stop();
  fs.rmSync(w.app.data, { recursive: true, force: true, maxRetries: 5 });
}
