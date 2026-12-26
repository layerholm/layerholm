// A printer that reports only the target of a nozzle or the bed, no current value: the app keeps the target. Nothing invents an
// actual temperature; by hand the printer stays on while the target is above 50 °C, by itself it is never switched off.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { idleOf } from './idle.helpers.mjs';
import { heatersOf, hotHeater } from '../../layerholm/lib/printers/heaters.js';
import { isHeating } from '../../layerholm/lib/printers/heat-watch.js';
import { summarize } from '../../layerholm/lib/printers/printer-state.js';
import { createMoonraker } from '../../layerholm/lib/printers/adapters/moonraker.js';
import { createOctoPrint } from '../../layerholm/lib/printers/adapters/octoprint.js';
import { createPrusaLink } from '../../layerholm/lib/printers/adapters/prusalink.js';
import { createCreality } from '../../layerholm/lib/printers/adapters/creality.js';
import { raise3dState } from '../../layerholm/lib/printers/adapters/raise3d.js';
import { createPoller } from '../../layerholm/lib/printers/adapters/common.js';
import { createBotWorkshopCommands } from '../../layerholm/lib/bot/bot-workshop.js';
import { source } from './browser-source.mjs';

const real = globalThis.fetch;
test.after(() => { globalThis.fetch = real; });
/** A console that says nothing. */
const hush = Object.fromEntries(['log', 'warn', 'error'].map((level) => [level, () => null]));
/** Let the pending promises run. */
const settle = async () => { for (let i = 0; i < 40; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
/** Start a connection, wait until it has left "connecting" and give what the app shows. */
async function firstLive(connection) {
  connection.start();
  for (let i = 0; i < 300 && connection.live().status === 'connecting'; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  const live = connection.live();
  connection.stop();
  assert.equal(live.status, 'connected', String(live.error));
  return live;
}
/** A connection over HTTP with these answers by path. */
function overHttp(create, answers) {
  /** Answer by path. */
  globalThis.fetch = async (url) => {
    const { pathname } = new URL(String(url));
    return pathname in answers ? Response.json(answers[pathname]) : new Response('', { status: 404 });
  };
  return firstLive(create({ getConfig: () => ({ enabled: true, ip: '192.0.2.7', code: 'key-123', login: '' }), log: hush }));
}
/** A printer that delivers one state (Raise3D: its own conversion). */
async function fromState(state) {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const poller = createPoller({ iface: 'raise3d', getConfig: () => ({ enabled: true }), configured: () => true, poll: async () => state });
  try { poller.start(); await settle(); return poller.live(); } finally { poller.stop(); mock.timers.reset(); }
}
/** Creality answers over a WebSocket with these fields. */
function creality(fields) {
  class Fake {
    readyState = 1;
    /** Open and send the fields once. */
    constructor() {
      queueMicrotask(() => { this.onopen?.(); this.onmessage?.({ data: JSON.stringify(fields) }); });
    }
    /** Nothing to send. */
    send() {}
    /** Nothing to close. */
    close() {}
  }
  return firstLive(createCreality({ getConfig: () => ({ enabled: true, ip: '192.0.2.7' }), log: hush, WebSocketImpl: Fake }));
}

/** Moonraker whose nozzle and bed name only targets, plus further objects. */
const KLIPPER = (objects) => overHttp(createMoonraker, {
  '/printer/objects/list': { result: { objects: ['print_stats', 'extruder', 'heater_bed', ...Object.keys(objects)] } },
  '/printer/objects/query': { result: { status: { print_stats: { state: 'standby' }, extruder: { target: 220 }, heater_bed: { target: 70 }, ...objects } } },
});
/** Every interface with a nozzle and a bed that only name their target (220 and 70 °C). */
const TARGET_ONLY = {
  Moonraker: () => KLIPPER({}),
  OctoPrint: () => overHttp(createOctoPrint, { '/api/job': { state: 'Operational', job: { file: {} }, progress: {} },
    '/api/printer': { temperature: { tool0: { target: 220 }, bed: { target: 70 } }, state: { flags: {} } } }),
  PrusaLink: () => overHttp(createPrusaLink, { '/api/v1/status': { printer: { state: 'IDLE', target_nozzle: 220, target_bed: 70 } } }),
  Creality: () => creality({ state: 0, targetNozzleTemp: 220, targetBedTemp0: 70 }),
  Raise3D: () => fromState(raise3dState({ run: { running_status: 'idle' }, bed: { heatbed_tar_temp: 70 }, temps: [{ id: 1, cur: null, tgt: 220 }], job: null })),
  'Raise3D, two nozzles': () => fromState(raise3dState({ run: { running_status: 'idle' }, bed: { heatbed_tar_temp: 70 },
    temps: [{ id: 1, cur: null, tgt: 220 }, { id: 0, cur: 25, tgt: 0 }], job: null })),
  Bambu: async () => ({ status: 'connected', last_msg_at: new Date().toISOString(),
    ...summarize({ print: { gcode_state: 'IDLE', nozzle_target_temper: 220, bed_target_temper: 70 } }) }),
};

for (const [name, read] of Object.entries(TARGET_ONLY)) {
  test(`${name}: only a target → kept, no actual value invented, the printer stays on`, async () => {
    const live = await read();
    const heaters = heatersOf(live);
    const nozzle = heaters.find((h) => h.tgt === 220), bed = heaters.find((h) => h.label === 'Bett');
    assert.ok(nozzle && nozzle.cur === null, `nozzle target kept without a value: ${JSON.stringify(heaters)}`);
    assert.deepEqual([bed.cur, bed.tgt], [null, 70]);
    assert.equal(hotHeater(live).tgt, 220);
    assert.equal(isHeating(live), false, 'nothing is known to be below its target');
    const { api, off } = idleOf(live);
    await assert.rejects(api.switchPrinter(false, 1), /heizt gerade auf 220 °C/);
    await assert.rejects(api.switchPrinter(false, 1, true), /heizt gerade auf 220 °C/);
    assert.ok(api.offBlocked(1));
    assert.deepEqual(off, []);
  });
}

test('the further heaters of Klipper and OctoPrint keep their target too', async () => {
  const klipper = await KLIPPER({ extruder1: { target: 230 } });
  assert.equal(heatersOf(klipper).find((h) => h.label === 'Düse 2').tgt, 230);
  const octo = await overHttp(createOctoPrint, { '/api/job': { state: 'Operational', job: { file: {} }, progress: {} },
    '/api/printer': { temperature: { tool0: { actual: 25, target: 0 }, tool1: { target: 230 }, bed: { actual: 25, target: 0 } }, state: { flags: {} } } });
  assert.equal(heatersOf(octo).find((h) => h.label === 'Düse 2').tgt, 230);
});

test('a target at or below 50 °C without a value only leaves the state unknown', async () => {
  const live = await overHttp(createPrusaLink, { '/api/v1/status': { printer: { state: 'IDLE', target_nozzle: 0, target_bed: 40 } } });
  const { api, off } = idleOf(live);
  await assert.rejects(api.switchPrinter(false, 1), (e) => e.confirm === true);
  await api.switchPrinter(false, 1, true);
  assert.deepEqual(off, [false]);
});

test('bot and printer page show the target and no actual temperature', async () => {
  const live = { ...await TARGET_ONLY.Moonraker(), enabled: true };
  const text = createBotWorkshopCommands({ data: { live: () => live } }).cmdPrinter();
  assert.match(text, /Düse : –\/220 °C/);
  assert.match(text, /Bett: –\/70 °C/);
  const line = source('printer.js').split('\n').find((l) => l.startsWith('const printerTmpTxt'));
  const show = vm.runInNewContext(`${line}; printerTmpTxt`);
  assert.equal(show(live.bed), '–<small>/70 °C</small>');
  assert.equal(show({ cur: null, tgt: 0 }), '–');
  assert.equal(show({ cur: 25.4, tgt: 0 }), '25<small> °C</small>');
});
