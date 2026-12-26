// World of the tests with a Creality K2 and CFS: a Moonraker stand-in with a "box" object, the real adapter and server.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ok, startServer, client, waitUntil, setFeatures, TESTS } from './helpers.mjs';
import { LOGIN, must, rows, create, rest, job, start, history, clear } from './spool-slot-world.mjs';

const RED = '#FF0000';
const PRINT_STATE = { IDLE: 'standby', RUNNING: 'printing', PAUSE: 'paused', FINISH: 'complete' };
export const printer = { state: 'IDLE', percent: 0, task: 0, name: '', tray: 255, grams: [100] };

/** The box object of one connected CFS with four red PLA slots. */
function box() {
  /** The same value for each of the four slots. */
  const four = (/** @type {string} */ v) => [v, v, v, v];
  return { T1: { state: 'connect', filament: printer.tray === 255 ? 'None' : 'ABCD'[printer.tray], type: 'CFS', color_value: four('0ff0000'),
    material_type: four('001001'), vender: four('unknown'), remain_len: four('0') } };
}
/** What Moonraker answers to the object query. */
function status() {
  const file = printer.state === 'IDLE' ? '' : `${printer.name}.gcode`;
  return { print_stats: { filename: file, state: PRINT_STATE[printer.state], total_duration: 100, print_duration: 90, info: {} },
    virtual_sdcard: { progress: printer.percent / 100 }, display_status: { progress: printer.percent / 100 }, box: box() };
}
/** Answers of the Moonraker stand-in by path. */
const routes = {
  '/printer/objects/list': () => ({ objects: ['print_stats', 'virtual_sdcard', 'display_status', 'extruder', 'heater_bed', 'box'] }),
  '/printer/objects/query': () => ({ status: status() }),
  '/server/history/list': () => ({ jobs: [{ job_id: printer.task, filename: `${printer.name}.gcode` }] }),
  '/server/files/metadata': () => ({ estimated_time: 3600, filament_used_g: printer.grams, default_filament_colour: printer.grams.map(() => RED) }),
};
const mock = http.createServer((req, res) => {
  const answer = routes[req.url.split('?')[0]];
  res.writeHead(answer ? 200 : 404, { 'content-type': 'application/json' });
  res.end(JSON.stringify(answer ? { result: answer() } : {}));
});
await new Promise((done) => mock.listen(0, '127.0.0.1', () => done(null)));

/** Preloads of the app. @param {string[]} files */
const preload = (files) => files.flatMap((f) => ['--import', pathToFileURL(path.join(TESTS, f)).href]);
const env = { LH_FAST_K: '5', ...(process.env.LH_CFS_KILL_AT ? { LH_KILL_AT: process.env.LH_CFS_KILL_AT } : {}) };
const args = preload(env.LH_KILL_AT ? ['fast-clock.mjs', 'kill-at.mjs'] : ['fast-clock.mjs']);
export const w = { printer, card: [], app: await startServer({ keepData: true, env, args }) };
w.call = client(w.app.H);
await must(w, 'POST', 'auth/setup', LOGIN);
await must(w, 'PUT', 'settings', { auto_book: 1 });
await setFeatures(w.call, { multi_slot: true });
w.pid = (await must(w, 'POST', 'printers', { name: 'K2', active: true })).id;
await must(w, 'PUT', 'printer/config', { id: w.pid, iface: 'moonraker', enabled: true, fetch: false, ip: `127.0.0.1:${mock.address().port}`, model: 'K2PLUS' });
/** The CFS unit the app created from the reports. */
export const unit = () => rows(w, "SELECT id FROM ams_units WHERE printer_id = ? AND type = 'CFS'", w.pid)[0]?.id;
ok(await waitUntil(() => unit(), 30000), 'CFS ist angelegt');

/** A spool into a CFS slot. @param {number} slot @param {number} grams remainder */
export async function load(slot, grams) {
  const id = await create(w, { rest: grams });
  await must(w, 'POST', 'ams/load', { unit_id: unit(), slot, spool_id: id });
  return id;
}
/** Start a print from slot A. @param {number[]} grams per colour */
export async function begin(grams) {
  printer.grams = grams;
  await start(w, { name: `cfs-${printer.task + 1}`, file: [], tray: 0 });
}
/** Compare the remainders, then clear the stock. @param {string} title @param {number[]} ids @param {number[]} want */
export async function left(title, ids, want) {
  const got = rest(w, ids);
  ok(JSON.stringify(got) === JSON.stringify(want), `${title}: Rest ${JSON.stringify(got)}, erwartet ${JSON.stringify(want)}; ${history(w).join(' | ')}`);
  await clear(w, rows(w, "SELECT id FROM spools WHERE status <> 'empty'").map((s) => s.id));
}

/** Stop app and stand-in. */
export async function close() {
  await w.app.stop();
  mock.close();
  fs.rmSync(w.app.data, { recursive: true, force: true, maxRetries: 5 });
}
