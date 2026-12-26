// Switching the printer off only when every heater is known and cold (all nozzles, bed, chamber, heater_generic), the heating
// warning with the same heaters, and what a finished job keeps. Real connections read stand-in answers; nothing leaves the machine.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { idleOf } from './idle.helpers.mjs';
import { unknownStateReason } from '../../layerholm/lib/printers/printer-idle.js';
import { isHeating } from '../../layerholm/lib/printers/heat-watch.js';
import { createMoonraker } from '../../layerholm/lib/printers/adapters/moonraker.js';
import { createOctoPrint } from '../../layerholm/lib/printers/adapters/octoprint.js';
import { createPrusaLink } from '../../layerholm/lib/printers/adapters/prusalink.js';
import { createPoller } from '../../layerholm/lib/printers/adapters/common.js';

const real = globalThis.fetch;
test.after(() => { globalThis.fetch = real; });
/** A console that says nothing. */
const hush = Object.fromEntries(['log', 'warn', 'error'].map((level) => [level, () => null]));

/** Run a connection until it has left "connecting" and give what the app shows. */
async function liveFrom(create, answers) {
  /** Answer from the table, 404 otherwise. */
  globalThis.fetch = async (url) => {
    const { pathname } = new URL(String(url));
    return pathname in answers ? Response.json(answers[pathname]) : new Response('', { status: 404 });
  };
  const connection = create({ getConfig: () => ({ enabled: true, ip: '192.0.2.7', code: 'key-123', login: '' }), log: hush });
  connection.start();
  for (let i = 0; i < 300 && connection.live().status === 'connecting'; i += 1) await new Promise((resolve) => setImmediate(resolve));
  const live = connection.live();
  connection.stop();
  assert.equal(live.status, 'connected', String(live.error));
  return live;
}

const COLD = { temperature: 25, target: 0 };
/** Klipper with these heaters. */
const klipper = (heaters) => liveFrom(createMoonraker, {
  '/printer/objects/list': { result: { objects: ['print_stats', 'extruder', 'heater_bed', ...Object.keys(heaters)] } },
  '/printer/objects/query': { result: { status: { print_stats: { state: 'standby' }, extruder: COLD, heater_bed: COLD, ...heaters } } },
});
/** OctoPrint with these temperatures. */
const octo = (temperature) => liveFrom(createOctoPrint, {
  '/api/job': { state: 'Operational', job: { file: {} }, progress: {} },
  '/api/printer': { temperature, state: { text: 'Operational', flags: {} } },
});

/** One run of the idle timer. */
async function tick(live) {
  mock.timers.enable({ apis: ['setInterval'] });
  let run;
  try {
    run = idleOf(live);
    mock.timers.tick(60000);
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  } finally { mock.timers.reset(); }
  return run;
}

/** Neither by itself nor by hand, also not with "anyway". */
async function refusedHot(live, words) {
  const { api, off } = idleOf(live);
  assert.match(String(api.offBlocked(1)), words);
  await assert.rejects(api.switchPrinter(false, 1), words);
  await assert.rejects(api.switchPrinter(false, 1, true), words);
  assert.deepEqual(off, []);
  assert.deepEqual((await tick(live)).off, []);
}

test('cold printer with every heater reported: switched off by itself and by hand', async () => {
  const live = await klipper({ extruder1: COLD, 'heater_generic chamber_heater': COLD });
  const { api, off } = idleOf(live);
  await api.switchPrinter(false, 1);
  assert.deepEqual(off, [false]);
  assert.deepEqual((await tick(live)).off, [false]);
});

test('Klipper: a hot second nozzle, bed or heater_generic keeps the power on', async () => {
  await refusedHot(await klipper({ extruder1: { temperature: 215, target: 0 } }), /Düse 2 noch 215 °C/);
  await refusedHot(await klipper({ extruder2: { temperature: 30, target: 240 } }), /Düse 3 heizt/);
  await refusedHot(await klipper({ heater_bed: { temperature: 90, target: 0 } }), /Bett noch 90 °C/);
  await refusedHot(await klipper({ 'heater_generic chamber_heater': { temperature: 60, target: 60 } }), /Bauraum noch 60 °C/);
  await refusedHot(await klipper({ 'heater_generic second_bed': { temperature: 80, target: 0 } }), /second_bed noch 80 °C/);
});

test('Klipper: a heater without a value leaves the state unknown, by hand the app asks back', async () => {
  const live = await klipper({ 'heater_generic dryer': {} });
  assert.match(String(unknownStateReason(live)), /nicht vollständig/);
  assert.deepEqual((await tick(live)).off, []);
  const { api, off } = idleOf(live);
  await assert.rejects(api.switchPrinter(false, 1), (e) => e.confirm === true && /Trotzdem ausschalten\?/.test(e.message));
  assert.deepEqual(off, []);
  await api.switchPrinter(false, 1, true);
  assert.deepEqual(off, [false]);
});

test('OctoPrint: the second tool and the bed count', async () => {
  const cold = { actual: 25, target: 0 };
  await refusedHot(await octo({ tool0: cold, tool1: { actual: 190, target: 0 }, bed: cold }), /Düse 2 noch 190 °C/);
  await refusedHot(await octo({ tool0: cold, bed: { actual: 70, target: 0 } }), /Bett noch 70 °C/);
  const unknown = await octo({ tool0: cold });
  assert.match(String(unknownStateReason(unknown)), /nicht vollständig/);
});

test('PrusaLink reports one nozzle temperature only: never switched off by itself, by hand after the question', async () => {
  const live = await liveFrom(createPrusaLink, { '/api/v1/status': { printer: { state: 'IDLE', temp_nozzle: 25, target_nozzle: 0, temp_bed: 25, target_bed: 0 } } });
  assert.match(String(unknownStateReason(live)), /nur eine Düsentemperatur/);
  assert.deepEqual((await tick(live)).off, []);
  const { api, off } = idleOf(live);
  await assert.rejects(api.switchPrinter(false, 1), (e) => e.confirm === true);
  await api.switchPrinter(false, 1, true);
  assert.deepEqual(off, [false]);
});

test('printer not reachable: says so, asks by hand, never switches by itself', async () => {
  const live = { status: 'error', nozzles: [], bed: null, chamber: null, print: null, ams: [] };
  const { api, off } = idleOf(live);
  await assert.rejects(api.switchPrinter(false, 1), /nicht erreichbar/);
  assert.deepEqual((await tick(live)).off, []);
  assert.deepEqual(off, []);
});

test('the heating warning sees the further heaters too', async () => {
  assert.equal(isHeating(await klipper({ extruder1: { temperature: 30, target: 220 } })), true);
  assert.equal(isHeating(await klipper({ 'heater_generic chamber_heater': { temperature: 25, target: 60 } })), true);
  assert.equal(isHeating(await klipper({ extruder1: COLD })), false);
});

/** What the app shows after the connection has delivered these states one after the other. */
async function after(states) {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let next = 0;
  const poller = createPoller({ iface: 'prusalink', getConfig: () => ({ enabled: true }), configured: () => true, intervalMs: 1000,
    poll: async () => ({ ...states[Math.min(next++, states.length - 1)] }) });
  /** Let the pending promises run. */
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve)); };
  try {
    poller.start();
    await settle();
    for (let i = 1; i < states.length; i++) { mock.timers.tick(1000); await settle(); }
    return { raw: poller.raw().print, live: poller.live() };
  } finally { poller.stop(); mock.timers.reset(); }
}
/** A job that is printing. */
const RUNNING = { state: 'RUNNING', percent: 42, file: 'a.gcode', remaining_min: 30 };

test('a job that ends without progress keeps the last percentage', async () => {
  const stopped = await after([RUNNING, { state: 'FAILED', percent: null }]);
  assert.equal(stopped.raw.mc_percent, 42);
  const gap = await after([RUNNING, { state: 'RUNNING', percent: null, file: 'a.gcode' }, { state: 'IDLE', percent: null }]);
  assert.equal(gap.raw.mc_percent, 42, 'a query without progress does not reset it to 0');
});

test('a progress that was never reported stays unknown, not 0', async () => {
  const unknown = await after([{ state: 'RUNNING', percent: null, file: 'b.gcode' }]);
  assert.equal(unknown.raw.mc_percent, null);
});

test('after an abort no remaining time is shown', async () => {
  const stopped = await after([RUNNING, { state: 'FAILED', percent: null, remaining_min: 30 }]);
  assert.equal(stopped.live.print.remaining_min, null);
  assert.equal((await after([RUNNING])).live.print.remaining_min, 30);
});
