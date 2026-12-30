// Unit test: the printer connections (PrusaLink, OctoPrint, Moonraker, Raise3D, Creality) with answers as the vendors describe them, and with the
// failures of a network: not reachable, too slow, wrong key, unreadable answer. The connection says so in words and never shows a state it did not get.
// Sources of the answers:
//  - PrusaLink /api/v1/status, /api/v1/job (204 without job): https://github.com/prusa3d/Prusa-Link-Web/blob/master/spec/openapi.yaml
//  - OctoPrint /api/job: https://docs.octoprint.org/en/master/api/job.html ; /api/printer answers 409 while no printer is connected:
//    https://docs.octoprint.org/en/master/api/printer.html
//  - Moonraker: results under "result"; 503 while Klipper is not connected:
//    https://github.com/Arksine/moonraker/blob/master/moonraker/components/klippy_connection.py
// Raise3D, Creality: no public description was found for the failure answers; the success answers are covered by tests/raise3d-test.mjs and
// tests/unit/creality-cfs.test.mjs.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createPrusaLink } from '../../layerholm/lib/printers/adapters/prusalink.js';
import { createOctoPrint } from '../../layerholm/lib/printers/adapters/octoprint.js';
import { createMoonraker } from '../../layerholm/lib/printers/adapters/moonraker.js';
import { createRaise3D } from '../../layerholm/lib/printers/adapters/raise3d.js';
import { createCreality } from '../../layerholm/lib/printers/adapters/creality.js';

const realFetch = globalThis.fetch;
test.after(() => { globalThis.fetch = realFetch; });
const CONFIG = { enabled: true, ip: '192.0.2.7', code: 'key-123', login: '' };
/** Keep the console quiet. */
const silent = { log: () => {}, warn: () => {}, error: () => {} };

/** Run a connection until it has left "connecting". @param {any} connection @returns {Promise<any>} what the app shows */
async function firstState(connection) {
  connection.start();
  for (let i = 0; i < 200 && connection.live().status === 'connecting'; i += 1) await new Promise((resolve) => setImmediate(resolve));
  const live = connection.live();
  connection.stop();
  return live;
}
/** @param {Record<string, () => Response>} routes path → answer (404 otherwise) @returns {(url: any) => Promise<Response>} */
const routes = (table) => async (url) => (table[new URL(String(url)).pathname] ?? (() => new Response('', { status: 404 })))();
/** Answer with this body as JSON. */
const json = (body) => () => Response.json(body);
/** A connection with the shared test settings. */
const build = (create, more = {}) => create({ getConfig: () => CONFIG, log: silent, ...more });

const FAILURES = [
  ['not reachable', () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'EHOSTUNREACH' } })), 'error', /nicht erreichbar/],
  ['cut off', () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_SOCKET', message: 'other side closed' } })), 'error',
    /hat die Verbindung beendet/],
  ['refused', () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })), 'error', /lehnt die Verbindung ab/],
  ['too slow', () => Promise.reject(new DOMException('aborted', 'TimeoutError')), 'error', /antwortet nicht/],
  ['wrong key', () => new Response('Unauthorized', { status: 401 }), 'rejected', /Zugriff verweigert|Anmeldung abgelehnt/],
  ['login page instead of an answer', () => new Response('<html>Anmelden</html>'), 'error', /kein JSON/],
];
const KINDS = [['PrusaLink', createPrusaLink], ['OctoPrint', createOctoPrint], ['Moonraker', createMoonraker], ['Raise3D', createRaise3D]];

for (const [name, create] of KINDS) {
  for (const [what, answer, status, words] of FAILURES) {
    test(`${name}: ${what} → ${status}, in words, no printer state`, async () => {
      globalThis.fetch = async () => answer();
      const live = await firstState(build(create));
      assert.equal(live.status, status);
      assert.match(String(live.error), words);
      assert.doesNotMatch(String(live.error), /fetch failed|Unexpected token|key-123/);
      assert.equal(live.last_msg_at, null);
    });
  }
}

test('PrusaLink: a print as the OpenAPI description answers it', async () => {
  globalThis.fetch = routes({
    '/api/v1/status': json({ printer: { state: 'PRINTING', temp_nozzle: 215.4, target_nozzle: 215, temp_bed: 60, target_bed: 60 },
      job: { id: 420, progress: 42, time_remaining: 1800, time_printing: 600 } }),
    '/api/v1/job': json({ id: 420, state: 'PRINTING', progress: 42, time_printing: 600,
      file: { name: 'HOLDER~1.GCO', display_name: 'Holder.gcode', path: '/usb', m_timestamp: 1, refs: { download: '/usb/HOLDER~1.GCO' } } }),
  });
  const connection = build(createPrusaLink);
  const live = await firstState(connection);
  const p = connection.raw().print;
  assert.equal(live.status, 'connected');
  assert.deepEqual([p.gcode_state, p.mc_percent, p.mc_remaining_time, p.subtask_name, p.nozzle_temper, p.bed_target_temper], ['RUNNING', 42, 30, 'Holder', 215.4, 60]);
});

test('PrusaLink: idle, job answers 204 and every state of the description is understood', async () => {
  for (const [state, shown] of [['IDLE', 'IDLE'], ['BUSY', 'IDLE'], ['READY', 'IDLE'], ['FINISHED', 'FINISH'], ['STOPPED', 'FAILED'], ['PAUSED', 'PAUSE'],
    ['ATTENTION', 'PAUSE'], ['ERROR', 'IDLE']]) {
    globalThis.fetch = routes({ '/api/v1/status': json({ printer: { state } }), '/api/v1/job': () => new Response(null, { status: 204 }) });
    const connection = build(createPrusaLink);
    const live = await firstState(connection);
    assert.equal(live.status, 'connected', state);
    assert.equal(connection.raw().print.gcode_state, shown, state);
    assert.equal(/Fehler|Aufmerksamkeit/.test(String(live.error)), ['ERROR', 'ATTENTION'].includes(state), state);
  }
});

test('OctoPrint: a print, and 409 while no printer is connected', async () => {
  const job = { state: 'Printing', job: { file: { name: 'Holder.gcode', display: 'Holder.gcode', path: 'Holder.gcode', origin: 'local' } },
    progress: { completion: 42.5, printTime: 600, printTimeLeft: 1800, filepos: 10 } };
  globalThis.fetch = routes({ '/api/job': json(job), '/api/printer': json({ state: { text: 'Printing', flags: { printing: true } },
    temperature: { tool0: { actual: 214.96, target: 215 }, bed: { actual: 60, target: 60 } } }) });
  const connection = build(createOctoPrint);
  await firstState(connection);
  const p = connection.raw().print;
  assert.deepEqual([p.gcode_state, p.mc_percent, p.mc_remaining_time, p.subtask_name, p.nozzle_temper], ['RUNNING', 43, 30, 'Holder', 215]);
  globalThis.fetch = routes({ '/api/job': json({ state: 'Offline', job: { file: {} }, progress: {} }),
    '/api/printer': () => new Response('Printer is not operational', { status: 409 }) });
  const live = await firstState(build(createOctoPrint));
  assert.equal(live.status, 'connected');
  assert.match(String(live.error), /nicht mit dem Drucker verbunden/);
});

test('Moonraker: Klipper not connected (503) is named, not shown as "HTTP 503"', async () => {
  globalThis.fetch = async () => Response.json({ error: { code: 503, message: 'Klippy Host not connected' } }, { status: 503 });
  const live = await firstState(build(createMoonraker));
  assert.equal(live.status, 'error');
  assert.match(String(live.error), /Klipper ist nicht verbunden/);
});

test('Creality: nothing on port 9999 → said in words, not connected', async () => {
  class Dead {
    readyState = 0;
    /** Close right away, as with nothing on the port. */
    constructor() { queueMicrotask(() => { this.readyState = 3; this.onclose?.(); }); }
    /** Nothing to send. */
    send() {}
    /** Nothing to close. */
    close() {}
  }
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    const connection = build(createCreality, { WebSocketImpl: Dead });
    connection.start();
    for (let i = 0; i < 100 && connection.live().status === 'connecting'; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
      mock.timers.tick(400);
    }
    const live = connection.live();
    connection.stop();
    assert.equal(live.status, 'error');
    assert.match(String(live.error), /9999 nicht erreichbar/);
  } finally { mock.timers.reset(); }
});
