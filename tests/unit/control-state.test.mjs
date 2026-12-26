// Pause, resume and cancel only while the printer's state allows it: no success for a command that cannot do anything, and the buttons
// are grey (lib/printers/print-control.js, public/printer.js). An unknown state blocks nothing; heating is never blocked.
import vm from 'node:vm';
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controlFits, printerControl, ACTION_STATES, KNOWN_STATES } from '../../layerholm/lib/printers/print-control.js';

/** Every state with the commands that can do something in it. */
const FITS = { IDLE: [], PREPARE: ['pause', 'stop'], SLICING: ['pause', 'stop'], RUNNING: ['pause', 'stop'], PAUSE: ['resume', 'stop'], FINISH: [], FAILED: [] };
const COMMANDS = ['pause', 'resume', 'stop'];
const BAMBU = { iface: 'bambu', ip: '192.0.2.1' };

/** A connection that records what goes to the printer. @param {string} state @param {string} [status] @param {boolean} [unsure] */
function connection(state, status = 'connected', unsure = false) {
  const sent = [];
  /** Live data as the server summarizes it. */
  const live = () => ({ status, print: { state, state_label: 'Bereit', ...(unsure && { unsure }) } });
  /** Record the command. @param {any} payload */
  const commandAnswered = async (payload) => { sent.push(payload.print.command); };
  return { sent, live, commandAnswered };
}

/** Send the command in this state: it goes to the printer only if it can do something. @param {string} state @param {string} action */
async function send(state, action) {
  const conn = connection(state), run = printerControl(BAMBU, conn, action), fits = FITS[state].includes(action);
  if (fits) await run;
  else await assert.rejects(run, /bewirkt gerade nichts: Der Drucker meldet „Bereit“/, `${action} in ${state}`);
  assert.deepEqual(conn.sent, fits ? [action] : [], `${action} in ${state}`);
}

test('a command that cannot do anything is refused and not sent', async () => {
  for (const state of Object.keys(FITS)) for (const action of COMMANDS) await send(state, action);
});

test('unknown state blocks nothing, heating is always sent', async () => {
  for (const conn of [connection('UNBEKANNT'), connection('IDLE', 'connected', true), connection('IDLE', 'connecting')]) {
    for (const action of COMMANDS) await printerControl(BAMBU, conn, action);
    assert.deepEqual(conn.sent, COMMANDS);
  }
  const idle = connection('IDLE');
  await printerControl(BAMBU, idle, 'nozzle', 200);
  assert.deepEqual(idle.sent, ['gcode_line']);
});

test('the buttons follow the same rule as the server, also after new live data', () => {
  const source = fs.readFileSync(new URL('../../layerholm/public/printer.js', import.meta.url), 'utf8');
  /** The buttons of the bar. @type {any[]} */
  const buttons = ['pause', 'resume', 'stop', 'nozzle'].map((ctrl) => ({ dataset: { ctrl }, disabled: false }));
  /** The page as far as these functions need it. */
  const ctx = vm.createContext({ legacyValue: (_scope, v) => v, $$: () => buttons });
  vm.runInContext(source.slice(source.indexOf('const PRINTER_CTRL_STATES'), source.indexOf('// Time until the printer')), ctx);
  for (const state of [...KNOWN_STATES, 'UNBEKANNT']) {
    for (const action of COMMANDS) assert.equal(ctx.printerCtrlFits(action, { print: { state } }), controlFits(action, { state }), `${action} in ${state}`);
  }
  assert.deepEqual(Object.keys(ACTION_STATES), COMMANDS);
  ctx.printerControlSync({ status: 'connected', print: { state: 'PAUSE' } });
  assert.deepEqual(buttons.map((b) => b.disabled), [true, false, false, false]);
  ctx.printerControlSync({ status: 'error', print: { state: 'PAUSE' } });
  assert.deepEqual(buttons.map((b) => b.disabled), [true, true, true, true]);
});
