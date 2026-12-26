// Sockets without power measurement: read as w = null and wh = null (never 0), switched, shown, and switched off by the idle
// timer only with a complete printer state. All sockets and Home Assistant are stand-ins on 127.0.0.1.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { haFake, shellyFake, tasmotaFake } from '../power-unmeasured-plugs.mjs';
import { createPowerSources, suggestHaOutlets } from '../../layerholm/lib/power/powersrc.js';
import { createPower } from '../../layerholm/lib/power/power.js';
import { createPrinterIdle, unknownStateReason } from '../../layerholm/lib/printers/printer-idle.js';
import { createPoller } from '../../layerholm/lib/printers/adapters/common.js';
import { createBotWorkshopCommands } from '../../layerholm/lib/bot/bot-workshop.js';

/** Power sources with the given settings. */
const sources = (extra = {}, measured = []) => createPowerSources({ getSettings: () => ({ ...extra }), getMeter: (key) => (measured.includes(key) ? 1 : null) });
/** Fresh states of the Home Assistant stand-in. */
const HA_STATES = () => ({
  'switch.plug': { state: 'off', attributes: { friendly_name: 'Stecker Werkstatt' } },
  'light.lamp': { state: 'on' },
  'input_boolean.helper': { state: 'off' },
  'switch.dead': { state: 'unavailable' },
  'switch.printer_plug': { state: 'on' },
  'sensor.printer_plug_power': { state: '120', attributes: { unit_of_measurement: 'W' } },
  'sensor.broken_power': { state: 'unavailable', attributes: { unit_of_measurement: 'W' } },
  'switch.broken': { state: 'on' },
});

test('Home Assistant: a switch alone is read without measurement and can be switched', async () => {
  const ha = await haFake(HA_STATES());
  const src = sources({ ha_url: ha.url, ha_token: 't' });
  try {
    for (const [entity, on] of [['switch.plug', false], ['light.lamp', true], ['input_boolean.helper', false]]) {
      assert.deepEqual(await src.read(`ha:${entity}`), [{ ch: 0, w: null, wh: null, on }]);
      await src.setSwitch(`ha:${entity}`, 0, !on);
      assert.equal((await src.read(`ha:${entity}`))[0].on, !on);
    }
    assert.ok(ha.calls.includes('light.turn_off light.lamp'));
    await assert.rejects(src.read('ha:switch.dead'), /nicht erreichbar/);
    await assert.rejects(src.read('ha:switch.gone'), /gibt es nicht/);
  } finally { ha.close(); }
});

test('Home Assistant: a power sensor that is unavailable stays an error and never becomes "not measured"', async () => {
  const ha = await haFake(HA_STATES());
  const src = sources({ ha_url: ha.url, ha_token: 't' });
  try {
    await assert.rejects(src.read('ha:sensor.broken_power|switch.broken'), /keine Leistung/);
    const [r] = await src.read('ha:sensor.printer_plug_power|switch.printer_plug');
    assert.equal(r.w, 120);
    assert.equal(typeof r.wh, 'number');
  } finally { ha.close(); }
});

test('selection from Home Assistant: switches without sensor in their own list, partners of a sensor not twice', () => {
  const states = Object.entries(HA_STATES()).map(([entity_id, s]) => ({ entity_id, attributes: {}, ...s }));
  const s = suggestHaOutlets(states);
  const names = s.plain.map((x) => x.entity);
  assert.ok(names.includes('switch.plug') && names.includes('light.lamp') && names.includes('input_boolean.helper'));
  assert.ok(!names.includes('switch.printer_plug'), 'partner of the power sensor is not offered twice');
  assert.equal(s.plain.find((x) => x.entity === 'switch.dead').on, null);
  assert.equal(s.plain.find((x) => x.entity === 'switch.plug').source, 'ha:switch.plug');
});

test('Shelly without meter: state and switching; a meter that vanishes is an error', async () => {
  const bare = await shellyFake({ meter: false });
  const full = await shellyFake({ meter: true });
  const src = sources({}, [`${full.address}#0`]);
  try {
    assert.deepEqual(await src.read(bare.address), [{ ch: 0, w: null, wh: null, on: false }]);
    await src.setSwitch(bare.address, 0, true);
    assert.equal((await src.read(bare.address))[0].on, true);
    assert.deepEqual(await src.read(full.address), [{ ch: 0, w: 42, wh: 1000, on: false }]);
    full.plug.meter = false;
    await assert.rejects(src.read(full.address), /früher Strom gemessen.*entferne den Eintrag/);
    bare.plug.garbled = true;
    await assert.rejects(src.read(bare.address), /Keine nutzbare Steckdose/);
  } finally { bare.close(); full.close(); }
});

test('Tasmota without meter: state and switching; a lost meter or a password answer is an error', async () => {
  const bare = await tasmotaFake({ meter: false });
  const full = await tasmotaFake({ meter: true });
  const src = sources({}, [`tasmota:${full.address}#0`]);
  try {
    const key = `tasmota:${bare.address}`;
    assert.deepEqual(await src.read(key), [{ ch: 0, w: null, wh: null, on: false }]);
    await src.setSwitch(key, 0, true);
    assert.equal((await src.read(key))[0].on, true);
    assert.deepEqual(await src.read(`tasmota:${full.address}`), [{ ch: 0, w: 42, wh: 1000, on: false }]);
    full.plug.meter = false;
    await assert.rejects(src.read(`tasmota:${full.address}`), /früher Strom gemessen.*entferne den Eintrag/);
    bare.plug.silent = true;
    await assert.rejects(src.read(key), /keine Messwerte/);
  } finally { bare.close(); full.close(); }
});

/** Live data as the printer connection really delivers it (poll result → raw state → summary). */
async function liveOf(given) {
  const state = { bed: { cur: 25, tgt: 0 }, ...given }; // every heater reported; a test leaves one out with null
  const poller = createPoller({ iface: 'moonraker', getConfig: () => ({ enabled: true }), configured: () => true, poll: async () => ({ ...state }), intervalMs: 60000 });
  poller.start();
  for (let i = 0; i < 50 && poller.live().status !== 'connected'; i++) await new Promise((r) => setImmediate(r));
  const live = poller.live();
  poller.stop();
  return live;
}

test('unknownStateReason: only a complete and current idle report counts as known', async () => {
  const idle = await liveOf({ state: 'IDLE', nozzle: { cur: 25, tgt: 0 } });
  assert.equal(unknownStateReason(idle), null);
  assert.ok(unknownStateReason(await liveOf({ state: 'IDLE' })), 'no nozzle temperature');
  assert.ok(unknownStateReason(await liveOf({ state: 'RUNNING', nozzle: { cur: 25 } })), 'a job');
  assert.ok(unknownStateReason({ ...idle, print: null }), 'no print state');
  assert.ok(unknownStateReason({ ...idle, last_msg_at: new Date(Date.now() - 6 * 60000).toISOString() }), 'old report');
  assert.ok(unknownStateReason({ ...idle, since: new Date(Date.now() + 60000).toISOString(), since_mono: idle.msg_mono + 60000 }),
    'no report since the reconnect');
});

test('Telegram printer status says "misst nicht" instead of 0 W', async () => {
  const power = { ok: true, w: null, on: true, today_wh: null };
  const live = { enabled: true, status: 'connected', ams: [], power, print: null, nozzles: [], bed: null, chamber: null, hms_info: [] };
  const text = await createBotWorkshopCommands({ data: { live: () => live } }).cmdPrinter();
  assert.match(text, /Drucker-Dose ist an \(misst nicht\)/);
  assert.doesNotMatch(text, /0 W/);
  const off = await createBotWorkshopCommands({ data: { live: () => ({ ...live, status: 'off', power: { ok: true, w: null, on: false } }) } }).cmdPrinter();
  assert.match(off, /Drucker-Dose ist aus \(misst nicht\)/);
});

/** Run the idle timer once over a socket that was read from a stand-in. @returns {Promise<{ off: string[], notes: any[] }>} */
async function idleRun(live, outlet) {
  mock.timers.enable({ apis: ['setInterval'] });
  const off = [], notes = [];
  const state = { idleSince: Date.now() - 120 * 60000, idleNoted: false, autoOffDone: false };
  try {
    createPrinterIdle({ getSettings: () => ({ idle_off: 1, idle_min: 30, idle_off_min: 60 }), notify: (...a) => notes.push(a), HttpError: Error,
      ACTIVE: new Set(['PREPARE', 'RUNNING', 'PAUSE', 'SLICING']), bambuLive: () => live, mainPrinterId: () => 1, roleOf: () => 'printer', printerIds: () => [1],
      prTag: () => '', fresh: () => outlet, keyOf: () => 'ha:switch.plug#0', powerSwitch: async (key, on) => off.push(`${key} ${on}`) },
    { printerState: () => state,
      /** Nothing to reset here. */
      resetIdle: () => {} });
    mock.timers.tick(60000);
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  } finally { mock.timers.reset(); }
  return { off, notes };
}

test('idle: socket without measurement is switched off only with a complete printer state', async () => {
  const ha = await haFake({ 'switch.plug': { state: 'on' } });
  const [read] = await sources({ ha_url: ha.url, ha_token: 't' }).read('ha:switch.plug').finally(ha.close);
  assert.equal(read.w, null);
  const complete = await liveOf({ state: 'FINISH', nozzle: { cur: 30, tgt: 0 } });
  const done = await idleRun(complete, read);
  assert.deepEqual(done.off, ['ha:switch.plug#0 false']);
  assert.match(done.notes[0][2].text, /misst nicht/);
  assert.doesNotMatch(done.notes[0][2].text, /0 W/);
  for (const [name, live] of [['running print', await liveOf({ state: 'RUNNING', nozzle: { cur: 30 } })], ['hot nozzle', await liveOf({ state: 'IDLE', nozzle: { cur: 180 } })],
    ['no nozzle temperature', await liveOf({ state: 'IDLE' })], ['disconnected', { ...complete, status: 'error' }],
    ['old report', { ...complete, last_msg_at: new Date(Date.now() - 3600000).toISOString() }], ['drying AMS', { ...complete, ams: [{ drying: true }] }]]) {
    assert.deepEqual((await idleRun(live, read)).off, [], name);
  }
  const unsure = await idleRun(await liveOf({ state: 'IDLE' }), read);
  assert.match(unsure.notes[0][2].text, /nicht vollständig/);
  assert.equal(unsure.notes[0][2].buttons.length, 1, 'by hand it stays possible, the app asks back');
  assert.match(unsure.notes[0][2].text, /nicht selbst aus/);
});

test('idle: a measuring socket needs the complete state too, and the power threshold still applies', async () => {
  const unsure = await liveOf({ state: 'IDLE' }); // no nozzle temperature
  assert.equal((await idleRun(unsure, { w: 50, on: true })).off.length, 0);
  const live = await liveOf({ state: 'IDLE', nozzle: { cur: 25, tgt: 0 } });
  assert.equal((await idleRun(live, { w: 50, on: true })).off.length, 1);
  assert.equal((await idleRun(live, { w: 1, on: true })).off.length, 0);
  const hot = await liveOf({ state: 'IDLE', nozzle: { cur: 180 } }); // a known hot nozzle blocks with and without measurement
  for (const outlet of [{ w: 50, on: true }, { w: null, on: true }]) {
    const run = await idleRun(hot, outlet);
    assert.deepEqual(run.off, []);
    assert.match(run.notes[0][2].text, /Düse noch 180 °C/);
  }
});

/** The power module over an in-memory database and the given sockets. */
function powerModule(settings, db = new DatabaseSync(':memory:')) {
  db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS power_meter (key TEXT PRIMARY KEY, wh REAL NOT NULL, ts INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS power_log (hour TEXT, key TEXT, role TEXT, wh REAL, printing_wh REAL, grid_wh REAL, PRIMARY KEY (hour, key));
    CREATE TABLE IF NOT EXISTS printers (id INTEGER PRIMARY KEY, name TEXT, active INTEGER, ip TEXT);
    CREATE TABLE IF NOT EXISTS printer_jobs (id INTEGER PRIMARY KEY, printer_id INTEGER, energy_start_wh REAL, energy_wh REAL, metered_wh REAL, grid_wh REAL, ended_at TEXT);
    CREATE TABLE IF NOT EXISTS prints (energy_wh REAL, cost_power REAL);
    INSERT OR IGNORE INTO printer_jobs (id, printer_id, energy_start_wh) VALUES (1, 1, 500), (2, 1, NULL);`);
  const answers = [];
  /** Given settings plus what the power routes have saved. */
  const stored = () => ({ ...settings, ...Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(r.value)])) });
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] }); // no regular poll in the test
  /** Row of a table by id. */
  const getRow = (t, id) => db.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(id);
  const power = createPower({ db, HttpError: Error, reply: (res, status, body) => (answers.push(body), true), transaction: (f) => f(), getRow,
    getSettings: stored, pv: { poll: async () => null, gridShare: () => null, coster: () => () => 0, enabled: () => false }, getAms: () => [{ id: 5, name: 'AMS 1' }],
    mainPrinterId: () => 1, roleOf: () => 'printer', pidOfRole: () => 1, runtimes: new Map(), allLastAms: () => [], amsToApp: () => new Map([[0, { id: 5 }]]),
    ACTIVE: new Set(), jobByKey: () => null, notify: async () => true, getAssist: () => null, readBody: async (req) => req.body });
  mock.timers.reset();
  return { db, power, answers };
}

test('power module: without measurement no job energy, no history, no watts, and no 0 kWh in the evaluation', async () => {
  const ha = await haFake({ 'switch.plug': { state: 'on' }, 'switch.ams': { state: 'off' } });
  const { db, power, answers } = powerModule({ ha_url: ha.url, ha_token: 't', power_strips: ['ha:switch.plug', 'ha:switch.ams'],
    power_map: { 'ha:switch.plug#0': 'printer', 'ha:switch.ams#0': 'ams:5' } });
  try {
    await power.closeJobEnergy(1);
    await power.closeJobEnergy(2);
    assert.equal(db.prepare('SELECT energy_wh FROM printer_jobs WHERE id = 1').get().energy_wh, null, 'the flat rate applies, not 0 Wh');
    const shown = power.powerPublic(1);
    assert.deepEqual([shown.ok, shown.w, shown.on, shown.error], [true, null, true, null]);
    assert.deepEqual(power.amsPower([{ id: 0 }], 1), {});
    power.dryStart({ id: 0 }, { id: 5 }, 1);
    assert.equal(power.dryEnd({ id: 0 }, 1), null);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM power_log').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM power_meter').get().n, 0);
    power.powerRoutes({ action: 'stats', method: 'GET', url: new URL('http://x/?days=7'), res: {} });
    assert.equal(answers[0].meters.length, 2);
    for (const meter of answers[0].meters) assert.deepEqual([meter.measured, meter.w, meter.wh], [false, null, null]);
    await power.powerSwitch('ha:switch.plug#0', false);
    assert.ok(ha.calls.includes('switch.turn_off switch.plug'));
  } finally { ha.close(); }
});

/** Send a request to the power routes and return the answer. */
async function powerCall({ power, answers }, method, action, body) {
  await power.powerRoutes({ action, method, req: { body, me: { name: 'test' } }, res: {}, url: new URL('http://x/api/power') });
  return answers.at(-1);
}

test('restart: a socket that measured before never turns into "no measurement" until it is removed and added again', async () => {
  const plug = await shellyFake({ meter: true });
  const settings = {};
  /** Save the outlet list through the route. */
  const save = (module, strips) => powerCall(module, 'PUT', 'config', { strips, map: {} });
  try {
    const first = powerModule(settings);
    assert.equal((await save(first, plug.address)).outlets[0].w, 42);
    plug.plug.meter = false;
    const restarted = powerModule(settings, first.db);
    const lost = await save(restarted, plug.address);
    assert.deepEqual(lost.outlets, []);
    assert.match(lost.errors[0].error, /früher Strom gemessen.*entferne den Eintrag/);
    await save(restarted, '');
    const again = await save(restarted, plug.address);
    assert.deepEqual([again.outlets[0].w, again.errors], [null, []]);
  } finally { plug.close(); }
});


test('power module: the meter of the socket started again during the print → the counted steps are the consumption', async () => {
  const plug = await shellyFake({ meter: true }); // shows 1000 Wh
  const { db, power } = powerModule({ power_strips: [plug.address], power_map: { [`${plug.address}#0`]: 'printer' } });
  try {
    db.exec('UPDATE printer_jobs SET energy_start_wh = 5000, metered_wh = 80 WHERE id = 1');
    await power.closeJobEnergy(1);
    assert.equal(db.prepare('SELECT energy_wh FROM printer_jobs WHERE id = 1').get().energy_wh, 80);
    db.exec('UPDATE printer_jobs SET energy_start_wh = 900, energy_wh = NULL WHERE id = 1');
    await power.closeJobEnergy(1);
    assert.equal(db.prepare('SELECT energy_wh FROM printer_jobs WHERE id = 1').get().energy_wh, 100, 'the meter difference when it is the larger one');
  } finally { plug.close(); }
});

/** Let the switching run through. @returns {Promise<void>} */
async function drain() {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** Several ticks of the idle timer; before each one the live state is taken anew. @param {Array<any>} states @returns {Promise<number[]>} switch-offs after each tick */
async function idleTicks(states) {
  mock.timers.enable({ apis: ['setInterval'] });
  const off = [], after = [];
  const state = { idleSince: Date.now() - 120 * 60000, idleNoted: false, autoOffDone: false };
  let tick = 0;
  /** Keep the switching command. @param {string} key @param {boolean} on */
  const powerSwitch = async (key, on) => off.push(on);
  try {
    createPrinterIdle({ getSettings: () => ({ idle_off: 1, idle_min: 30, idle_off_min: 60 }), notify: () => true, HttpError: Error, ACTIVE: new Set(['RUNNING', 'PAUSE']),
      bambuLive: () => states[tick], mainPrinterId: () => 1, roleOf: () => 'printer', printerIds: () => [1], prTag: () => '', fresh: () => ({ w: 5, on: true }),
      keyOf: () => 'shelly#0', powerSwitch }, { printerState: () => state, resetIdle: Boolean });
    for (tick = 0; tick < states.length; tick += 1) {
      mock.timers.tick(60000);
      await drain();
      after.push(off.length);
    }
  } finally { mock.timers.reset(); }
  return after;
}

test('idle: once per idle time, and a missing value only delays the switch-off', async () => {
  const unsure = await liveOf({ state: 'IDLE' }), known = await liveOf({ state: 'IDLE', nozzle: { cur: 25, tgt: 0 } });
  assert.deepEqual(await idleTicks([unsure, known, known]), [0, 1, 1]);
});

test('power module: a reading older than a minute is no meter reading for a print', async (t) => {
  const plug = await shellyFake({ meter: true }); // shows 1000 Wh
  const { db, power } = powerModule({ power_strips: [plug.address], power_map: { [`${plug.address}#0`]: 'printer' } });
  db.exec('UPDATE printer_jobs SET energy_start_wh = 900 WHERE id = 1');
  await power.closeJobEnergy(1);
  db.exec('UPDATE printer_jobs SET energy_wh = NULL WHERE id = 1');
  plug.close();
  const later = Date.now() + 61000, real = Date.now;
  Date.now = () => later;
  t.after(() => { Date.now = real; });
  await power.closeJobEnergy(1);
  assert.equal(db.prepare('SELECT energy_wh FROM printer_jobs WHERE id = 1').get().energy_wh, null);
});
