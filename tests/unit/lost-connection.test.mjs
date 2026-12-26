// The connection to a printer is lost during a print and the printer comes back empty: the app saw no end, so it claims none.
// Real adapters against invented answers, the real jobs module and booking.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createMoonraker } from '../../layerholm/lib/printers/adapters/moonraker.js';
import { createOctoPrint } from '../../layerholm/lib/printers/adapters/octoprint.js';
import { createPrusaLink } from '../../layerholm/lib/printers/adapters/prusalink.js';
import { createRaise3D } from '../../layerholm/lib/printers/adapters/raise3d.js';
import { createCreality } from '../../layerholm/lib/printers/adapters/creality.js';
import { app, PRINTER, CONFIG, settle, quiet, running } from './reported-job.helpers.mjs';

/** Short stand-in for the test. */
const log = { log: () => {}, warn: () => {}, error: () => {} };
const FILE = 'Halter.gcode', NEXT_ROUND_MS = 10 * 60 * 1000;
/** The real timer: the mocked one stands still while the app finishes its work. */
const realTimeout = setTimeout;
/** Let the app's messages finish. @returns {Promise<void>} */
const finish = () => new Promise((resolve) => realTimeout(resolve, 20));

/** The invented machine: state 'printing', 'empty' (back with nothing), 'done' or 'away' (no answer). */
const machine = () => ({ state: 'printing', percent: 30, history: /** @type {string|null} */ (null), push: /** @type {Function|null} */ (null) });

/** Answer by path for the printers over HTTP; a missing path gives 404. @type {Record<string, (m: any) => Record<string, any>>} */
const HTTP = {
  moonraker: (m) => ({
    '/printer/objects/list': { result: { objects: ['print_stats', 'virtual_sdcard'] } },
    '/printer/objects/query': { result: { status: { print_stats: { state: m.state === 'printing' ? 'printing' : 'standby', filename: m.state === 'printing' ? FILE : '' },
      virtual_sdcard: { progress: m.state === 'printing' ? m.percent / 100 : 0 } } } },
    '/server/history/list': { result: { jobs: [{ job_id: '000007', filename: FILE }] } },
    ...(m.history ? { '/server/history/job': { result: { job: { status: m.history } } } } : {}),
  }),
  octoprint: (m) => ({
    '/api/job': { state: m.state === 'printing' ? 'Printing' : 'Operational', job: { file: m.state === 'empty' ? {} : { name: FILE, path: FILE } },
      progress: m.state === 'empty' ? {} : { completion: m.state === 'done' ? 100 : m.percent, printTime: 600 } },
    '/api/printer': { state: { flags: { printing: m.state === 'printing' } }, temperature: {} },
  }),
  prusalink: (m) => ({
    '/api/v1/status': { printer: { state: m.state === 'printing' ? 'PRINTING' : 'IDLE' }, ...(m.state === 'printing' ? { job: { id: 7, progress: m.percent } } : {}) },
    '/api/v1/job': { id: 7, file: { display_name: FILE } },
  }),
  raise3d: (m) => ({
    '/v1/login': { status: 1, data: { token: 't' } },
    '/v1/printer/runningstatus': { status: 1, data: { running_status: m.state === 'printing' ? 'running' : 'idle' } },
    '/v1/job/currentjob': { status: 1, data: { job_id: 7, file_name: FILE, print_progress: m.percent, printed_time: 600 } },
  }),
};
const CREATE = { moonraker: createMoonraker, octoprint: createOctoPrint, prusalink: createPrusaLink, raise3d: createRaise3D };

/** A fetch that answers as the machine stands; 'away' gives no connection. @param {string} kind @param {any} m */
function answer(kind, m) {
  /** The stand-in itself. @param {any} url */
  return async (url) => {
    if (m.state === 'away') throw new TypeError('fetch failed');
    const body = HTTP[kind](m)[new URL(String(url)).pathname];
    return body === undefined ? new Response('', { status: 404 }) : Response.json(body);
  };
}

/** WebSocket stand-in of a Creality printer; a printer that is away refuses the connection. @param {any} m */
const socketFor = (m) => class {
  readyState = 1;
  /** Connect, or fail while the printer is away. */
  constructor() {
    queueMicrotask(() => (m.state === 'away' ? this.onclose?.() : this.onopen?.()));
    /** The printer sends on its own; one that is away drops the connection. */
    m.push = () => (m.state === 'away' ? this.onclose?.() : this.send());
  }
  /** The app asks: send the state. */
  send() {
    this.onmessage?.({ data: JSON.stringify({ state: m.state === 'printing' ? 1 : 0, printFileName: m.state === 'printing' ? `/x/${FILE}` : '',
      printProgress: m.state === 'printing' ? m.percent : 0, printStartTime: 7, printJobTime: 600 }) });
  }
  /** Nothing to close. */
  close() {}
};

/** Connect the app to the machine; step() runs one round of the connection. @param {string} kind @param {any} t test */
function connect(kind, t) {
  const world = app(), arrive = world.start(), m = machine(), realFetch = globalThis.fetch;
  mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.fetch = answer(kind, m);
  let raw = null, sockets = null;
  /** Hand the report to the app. */
  const onReport = (r) => { raw = r; arrive(r); };
  if (kind === 'creality') sockets = socketFor(m);
  const connection = sockets ? createCreality({ getConfig: () => CONFIG, onReport, log, WebSocketImpl: sockets })
    : CREATE[kind]({ getConfig: () => CONFIG, onReport, log });
  /** Let the query run through, however many steps it takes. */
  const flush = async () => { for (let i = 0; i < 60; i += 1) { await new Promise((resolve) => setImmediate(resolve)); mock.timers.tick(400); } };
  /** The next round. */
  const step = async () => { m.push?.(); mock.timers.tick(NEXT_ROUND_MS); await flush(); };
  t.after(() => { connection.stop(); mock.timers.reset(); globalThis.fetch = realFetch; });
  /** Start the print and let the app book it. */
  const start = async () => { connection.start(); await flush(); await finish(); };
  /** The printer reports not printing long enough. */
  const stayEmpty = async () => { quiet(arrive, raw); await finish(); };
  return { world, m, start, step, stayEmpty, raw: () => raw };
}

/** Booked at the start, progress 60, then away and back in this state. @param {string} kind @param {any} t @param {Partial<ReturnType<typeof machine>>} back */
async function lost(kind, t, back) {
  const c = connect(kind, t);
  await c.start();
  c.m.percent = 60;
  await c.step();
  c.m.state = 'away';
  await c.step();
  Object.assign(c.m, back);
  await c.step();
  await c.step();
  await c.stayEmpty();
  return c.world;
}

/** The app must say that it does not know, and must not claim an end. @param {ReturnType<typeof app>} world */
function assertUnknown(world) {
  assert.deepEqual(world.jobs().map((j) => [j.state, j.percent]), [['UNKNOWN', 60]]);
  assert.match(world.prints()[0].notes, /die Verbindung war weg\. Sieh bitte nach/);
  assert.equal(world.prints()[0].review, 1);
  assert.match(world.sent.at(-1).text, /die Verbindung war weg\. Sieh bitte nach, ob der Druck fertig wurde/);
  assert.ok(!world.sent.some((msg) => /abgebrochen|Druck fertig/.test(msg.title)), 'no end claimed');
}

for (const kind of ['moonraker', 'octoprint', 'prusalink', 'raise3d', 'creality']) {
  test(`${kind}: back empty after a lost connection, neither cancelled nor finished`, async (t) => {
    assertUnknown(await lost(kind, t, { state: 'empty' }));
  });
}

test('bambu: idle after a lost connection says the connection was away', async () => {
  const world = app(), report = world.start();
  report(await PRINTER.bambu({ ...running, percent: 60, id: 5 }));
  await settle();
  quiet(report, await PRINTER.bambu({ ...running, state: 'IDLE', percent: 0, id: null }));
  await settle();
  assertUnknown(world);
});

for (const [status, state] of [['completed', 'FINISH'], ['cancelled', 'FAILED']]) {
  test(`moonraker: the history says ${status}, that counts`, async (t) => {
    const world = await lost('moonraker', t, { state: 'empty', history: status });
    assert.equal(world.jobs()[0].state, state);
  });
}

test('moonraker: a lost link to Klipper in the history proves nothing', async (t) => {
  assertUnknown(await lost('moonraker', t, { state: 'empty', history: 'klippy_disconnect' }));
});

test('octoprint: the finished job still shown at 100 % counts', async (t) => {
  const world = await lost('octoprint', t, { state: 'done' });
  assert.equal(world.jobs()[0].state, 'FINISH');
});

test('octoprint: a server that cannot reach the printer ends nothing, and the print goes on', async (t) => {
  const c = connect('octoprint', t);
  await c.start();
  const fetchOnline = globalThis.fetch;
  /** OctoPrint answers, its printer does not. @param {any} url */
  globalThis.fetch = async (url) => (new URL(String(url)).pathname === '/api/printer' ? new Response('', { status: 409 })
    : Response.json({ state: 'Offline', job: { file: {} }, progress: {} }));
  await c.step();
  await c.stayEmpty();
  assert.deepEqual(c.world.jobs().map((j) => [j.state, j.ended_at]), [['RUNNING', null]]);
  globalThis.fetch = fetchOnline;
  await c.step();
  assert.deepEqual(c.world.jobs().map((j) => [j.state, j.ended_at]), [['RUNNING', null]]);
});
