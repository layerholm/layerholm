// Random printer states against the switch-off rules (printer-idle.js). The expected decision comes from the generated facts
// about the printer, not from the app: by itself it may only cut the power when the printer is surely idle and cold.
// Repeat a failure with LH_SEED=<seed> LH_RUNS=1. Nothing leaves the machine: the readings are made here.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createPrinterIdle } from '../../layerholm/lib/printers/printer-idle.js';
import { createPoller } from '../../layerholm/lib/printers/adapters/common.js';
import { createMoonraker } from '../../layerholm/lib/printers/adapters/moonraker.js';
import { summarize } from '../../layerholm/lib/printers/printer-state.js';
import { rng, firstSeed, runs } from './random.helpers.mjs';

const STATES = ['IDLE', 'FINISH', 'FAILED', 'RUNNING', 'PAUSE', 'PREPARE', 'SLICING', 'UNKNOWN_STATE', ''];
const SURE_IDLE = new Set(['IDLE', 'FINISH', 'FAILED']);
const ACTIVE = new Set(['PREPARE', 'RUNNING', 'PAUSE', 'SLICING']);
const HOT = 50;
const COOL = [21, 25, 49, 50];
const WARM = [51, 60, 90, 220];
const MINUTE = 60000;
/** A console that says nothing. */
const hush = Object.fromEntries(['log', 'warn', 'error'].map((level) => [level, () => null]));

/** One temperature pair; mostly cold, so that switching off really happens often. @param {any} r @returns {{ cur: number|null, tgt: number|null }} */
function heater(r) {
  const cur = r.chance(0.04) ? null : r.pick(r.chance(0.93) ? COOL : WARM);
  // without a current value the app keeps no target of the first nozzle and the bed: by itself it stays off, by hand it asks back
  return { cur, tgt: cur === null ? 0 : r.pick(r.chance(0.95) ? [0, 0, 49, 50] : WARM) };
}
/** Facts about one printer. @param {any} r @returns {any} */
function facts(r) {
  const iface = r.pick(['bambu', 'bambu', 'moonraker', 'octoprint', 'prusalink', 'raise3d', 'creality']);
  const count = r.pick([1, 1, 1, 2, 3]);
  return {
    iface, state: r.pick(r.chance(0.75) ? [...SURE_IDLE] : STATES), nozzles: Array.from({ length: iface === 'bambu' ? Math.min(count, 2) : count }, () => heater(r)),
    bed: r.chance(0.03) ? null : heater(r), chamber: r.chance(0.3) ? heater(r) : null, partial: iface === 'prusalink',
    drying: r.chance(0.05), connected: r.chance(0.95), age: r.pick([0, 1, 4, 4, 0, 1, 6, 60]) * MINUTE, packed: r.chance(0.5),
    outlet: r.pick([{ w: 5, on: true }, { w: 5, on: true }, { w: null, on: true }, { w: 300, on: true }, { w: 1, on: true }, { w: 5, on: false }, null]),
    idleMin: r.pick([1, 59, 61, 200]), autoOff: r.chance(0.9),
  };
}

/** Is anything hot that the printer reports? @param {any} f @returns {boolean} */
const anyHot = (f) => [...f.nozzles, ...(f.bed ? [f.bed] : []), ...(f.chamber && f.chamber.cur !== null ? [f.chamber] : [])]
  .some((h) => Math.max(h.cur ?? 0, h.tgt ?? 0) > HOT);
/** Nobody may cut the power, whatever the person says. @param {any} f @returns {boolean} */
const forbidden = (f) => ACTIVE.has(f.state) || anyHot(f) || f.drying;
/** Does the app know everything it needs to say "cold and idle"? @param {any} f @returns {boolean} */
const complete = (f) => f.connected && f.age < 5 * MINUTE && SURE_IDLE.has(f.state) && !f.partial && !!f.bed && f.bed.cur !== null && f.nozzles.every((n) => n.cur !== null);

/** Bambu's packed temperature. @param {{ cur: number|null, tgt: number|null }} h @returns {number|undefined} */
const packed = (h) => (h.cur === null ? undefined : (h.tgt ?? 0) * 65536 + h.cur);
/** Bambu message of these facts. @param {any} f @returns {any} */
function bambuRaw(f) {
  const print = { gcode_state: f.state || undefined, device: {} };
  if (f.nozzles.length > 1 || f.packed) print.device.extruder = { info: f.nozzles.map((n, id) => ({ id, temp: packed(n) })) };
  else Object.assign(print, { nozzle_temper: f.nozzles[0].cur, nozzle_target_temper: f.nozzles[0].tgt });
  if (f.bed && f.packed) print.device.bed = { info: { temp: packed(f.bed) } };
  else if (f.bed) Object.assign(print, { bed_temper: f.bed.cur, bed_target_temper: f.bed.tgt });
  if (f.chamber && f.chamber.cur !== null) Object.assign(print, f.packed ? { device: { ...print.device, ctc: { info: { temp: packed(f.chamber) } } } }
    : { chamber_temper: f.chamber.cur });
  if (f.chamber && !f.packed) f.chamber = { cur: f.chamber.cur, tgt: null }; // the old field carries no target
  return { print };
}
/** State as the adapter of an HTTP connection delivers it. @param {any} f @returns {any} */
function polled(f) {
  f.state = f.state || 'IDLE'; // an HTTP adapter always names a state
  const [first, ...more] = f.nozzles;
  const heaters = more.map((n, i) => ({ name: `Düse ${i + 2}`, ...n }));
  if (f.chamber) heaters.push({ name: 'Bauraum', ...f.chamber });
  if (f.chamber && f.chamber.cur === null) f.nozzles.push({ cur: null, tgt: f.chamber.tgt }); // a configured chamber heater without value counts
  return { state: f.state, nozzle: first, bed: f.bed, heaters, partial: f.partial, done: true, fresh_idle: true };
}
/** What the app's connection shows for these facts. @param {any} f @returns {Promise<any>} */
async function liveOf(f) {
  if (f.iface === 'bambu') return { ...summarize(bambuRaw(f)), status: 'connected' };
  const connection = createPoller({ iface: f.iface, getConfig: () => ({ enabled: true, ip: '192.0.2.7', code: 'k', login: 'a:b' }), configured: () => true,
    poll: async () => polled(f), log: hush });
  connection.start();
  for (let i = 0; i < 100 && connection.live().status === 'connecting'; i += 1) await new Promise((resolve) => setImmediate(resolve));
  const live = connection.live();
  connection.stop();
  assert.equal(live.status, 'connected', String(live.error));
  return live;
}

/** The app's HTTP error. */
class Refusal extends Error {
  /** As the app throws it. @param {number} status @param {string} message */
  constructor(status, message) { super(message); this.status = status; }
}
/** Nothing to reset here. */
function nothing() {}

/** The idle module over one live state; one tick of its timer, then both buttons. @param {any} f @param {any} live @returns {Promise<any>} */
async function decide(f, live) {
  const off = [];
  const state = { idleSince: Date.now() - f.idleMin * MINUTE, idleNoted: false, autoOffDone: false };
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    const api = createPrinterIdle({ getSettings: () => ({ idle_off: f.autoOff ? 1 : 0, idle_min: 30, idle_off_min: 60 }), notify: () => true,
      HttpError: Refusal, ACTIVE,
      bambuLive: () => live, mainPrinterId: () => 1, roleOf: () => 'printer', printerIds: () => [1], prTag: () => '', fresh: () => f.outlet,
      keyOf: () => 'shelly#0', powerSwitch: async (key, on) => off.push(on) }, { printerState: () => state, resetIdle: nothing });
    mock.timers.tick(MINUTE);
    for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setImmediate(resolve));
    const auto = off.length;
    /** Did the hand button cut the power? */
    const byHand = (anyway) => api.switchPrinter(false, 1, anyway).then(() => true, () => false);
    return { auto, plain: await byHand(false), anyway: await byHand(true), blocked: api.offBlocked(1) };
  } finally { mock.timers.reset(); }
}

/** The live state with the age and connection of the facts. @param {any} f @param {any} live @returns {any} */
const aged = (f, live) => ({ ...live, status: f.connected ? 'connected' : 'error', since: new Date(Date.now() - f.age - 1000).toISOString(),
  last_msg_at: new Date(Date.now() - f.age).toISOString(), ams: f.drying ? [{ drying: true }] : [] });

/** The app logs every switching: not wanted here. */
console.log = () => {};
const say = process.stdout.write.bind(process.stdout);

test('random printer states: the app only cuts the power of a surely idle, cold printer', async () => {
  const start = firstSeed(4200), count = runs(1500);
  const seen = { auto: 0, refused: 0 };
  for (let seed = start; seed < start + count; seed += 1) {
    const f = facts(rng(seed));
    const live = aged(f, await liveOf(f));
    const got = await decide(f, live);
    const outlet = !!f.outlet && f.outlet.on && (f.outlet.w === null || f.outlet.w >= 2);
    const mayAuto = f.autoOff && outlet && f.idleMin >= 60 && f.connected && complete(f) && !forbidden(f);
    const where = `seed ${seed}: ${JSON.stringify(f)}`;
    assert.equal(got.auto, mayAuto ? 1 : 0, `by itself ${where}`);
    assert.equal(got.anyway, !forbidden(f), `by hand with "anyway" ${where}`);
    assert.equal(got.plain, !forbidden(f) && complete(f), `by hand ${where}`);
    assert.equal(got.blocked === null, !forbidden(f) && complete(f), `reason ${where}`);
    seen.auto += got.auto;
    seen.refused += forbidden(f) ? 1 : 0;
  }
  say(`seeds ${start}..${start + count - 1}: ${seen.auto} switched off by itself, ${seen.refused} forbidden\n`);
  if (count > 500) assert.ok(seen.auto > count / 50, 'the sequence must reach switching off often enough to mean anything');
});

/** Recorded answers of a Creality K2 (tests/data), by name. */
const RECORDED = Object.entries(JSON.parse(fs.readFileSync(new URL('../data/k2-cfs-box.json', import.meta.url), 'utf8'))).filter(([, v]) => v && v.print_stats);
const KLIPPER = { standby: 'IDLE', complete: 'FINISH', cancelled: 'FAILED', error: 'FAILED', printing: 'RUNNING', paused: 'PAUSE' };

/** The recorded answer with another state and other temperatures. @param {any} r @param {any} status @returns {any} facts */
function change(r, status) {
  const word = r.pick(Object.keys(KLIPPER));
  const [nozzle, bed] = [heater(r), heater(r)];
  Object.assign(status.print_stats, { state: word });
  status.extruder = { temperature: nozzle.cur, target: nozzle.tgt };
  status.heater_bed = r.chance(0.05) ? {} : { temperature: bed.cur, target: bed.tgt };
  return { iface: 'moonraker', state: KLIPPER[word], nozzles: [nozzle], bed: status.heater_bed.temperature === undefined ? null : bed, chamber: null, partial: false,
    drying: false, connected: true, age: 0, outlet: { w: 5, on: true }, idleMin: 90, autoOff: true };
}
/** Live data of the app for this answer of the printer. @param {any} status @returns {Promise<any>} */
async function klipperLive(status) {
  const real = globalThis.fetch;
  /** The answers of the recorded printer. */
  globalThis.fetch = async (url) => {
    const { pathname } = new URL(String(url));
    if (pathname === '/printer/objects/list') return Response.json({ result: { objects: ['print_stats', 'virtual_sdcard', 'extruder', 'heater_bed'] } });
    return pathname === '/printer/objects/query' ? Response.json({ result: { status } }) : new Response('', { status: 404 });
  };
  try {
    const connection = createMoonraker({ getConfig: () => ({ enabled: true, ip: '192.0.2.7', code: '', login: '' }), log: hush });
    connection.start();
    for (let i = 0; i < 200 && connection.live().status === 'connecting'; i += 1) await new Promise((resolve) => setImmediate(resolve));
    const live = connection.live();
    connection.stop();
    return live;
  } finally { globalThis.fetch = real; }
}

test('recorded K2 answers, changed at random: the same rules', async () => {
  const start = firstSeed(7000), count = runs(150);
  for (let seed = start; seed < start + count; seed += 1) {
    const r = rng(seed), [name, answer] = r.pick(RECORDED);
    const status = structuredClone(answer);
    const f = change(r, status);
    const got = await decide(f, aged(f, await klipperLive(status)));
    const where = `seed ${seed} (${name}): ${JSON.stringify(f)}`;
    assert.equal(got.auto, complete(f) && !forbidden(f) ? 1 : 0, `by itself ${where}`);
    assert.equal(got.anyway, !forbidden(f), `by hand with "anyway" ${where}`);
  }
});
