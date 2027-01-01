// Live control (feature "live_control", off by default): pause, resume, cancel, heat nozzle/bed.
// Every action comes explicitly from the user (button with confirmation); the app never sends commands on its own.
//   Bambu Lab:  MQTT device/<serial>/request  { print: { command: pause|resume|stop } }, heating via gcode_line M104/M140
//   Moonraker:  POST /printer/print/pause|resume|cancel, POST /printer/gcode/script?script=M104 S…
//   OctoPrint:  POST /api/job { command: pause, action: pause|resume } or { command: cancel }, POST /api/printer/tool|bed { command: target }
//   PrusaLink:  PUT /api/v1/job/<id>/pause|resume, DELETE /api/v1/job/<id> (PrusaLink does not offer heating)
import { baseUrl } from './adapters/common.js';
import { send } from './print-send.js';
import { printerType } from './printer-types.js';
import { SAMPLE_REFUSAL } from './sample-printer.js';

export const ACTIONS = { pause: 'Pausieren', resume: 'Fortsetzen', stop: 'Abbrechen', nozzle: 'Düse heizen', bed: 'Bett heizen' };
const LIMIT = { nozzle: 320, bed: 120 }; // highest allowed target temperature in °C
/** Print states in which a command can do something (heating works in every state). Same table as in public/printer.js. */
export const ACTION_STATES = { pause: ['RUNNING', 'PREPARE', 'SLICING'], resume: ['PAUSE'], stop: ['RUNNING', 'PREPARE', 'SLICING', 'PAUSE'] };
/** States the app knows; anything else blocks no command. */
export const KNOWN_STATES = ['IDLE', 'PREPARE', 'SLICING', 'RUNNING', 'PAUSE', 'FINISH', 'FAILED'];

/**
 * Can the command do anything in the state the printer reports? Unknown (no state, an unfamiliar one): yes.
 * @param {string} action
 * @param {{ state?: string, unsure?: boolean }|null|undefined} print running print as summarized
 * @returns {boolean}
 */
export function controlFits(action, print) {
  const states = ACTION_STATES[/** @type {keyof typeof ACTION_STATES} */ (action)];
  if (!states || !print || print.unsure || !KNOWN_STATES.includes(String(print.state))) return true;
  return states.includes(String(print.state));
}

/** Refuse a command that cannot do anything, so that no success is reported for it. @param {string} action @param {any} conn @returns {void} */
function checkState(action, conn) {
  const live = conn?.live?.();
  if (live?.status !== 'connected' || controlFits(action, live.print)) return;
  const name = ACTIONS[/** @type {keyof typeof ACTIONS} */ (action)];
  throw new Error(`${name} bewirkt gerade nichts: Der Drucker meldet „${live.print.state_label}“`);
}

/**
 * What can this connection do? (for the buttons) From lib/printers/printer-types.js (property controls); unknown = nothing.
 * @param {string} iface
 * @returns {string[]} allowed actions
 */
export function controlCaps(iface) {
  return [...(printerType(iface)?.controls || [])];
}

/** Wait time for the printer's answer per control command (ms) */
const CONTROL_TIMEOUT_MS = 15000;
/**
 * Is the action a heating command (instead of pause/resume/cancel)?
 * @param {string} action action
 * @returns {action is 'nozzle'|'bed'} true for heating nozzle/bed
 */
const isHeatAction = (action) => action === 'nozzle' || action === 'bed';
/**
 * G-code for heating: M104 sets the nozzle, M140 the bed to the target temperature.
 * @param {string} action nozzle or bed
 * @param {number} temp °C
 * @returns {string} G-code line (M104/M140)
 */
const heatGcode = (action, temp) => `${action === 'nozzle' ? 'M104' : 'M140'} S${temp}`;
/**
 * Options for send() to send an object as a JSON body.
 * @param {object} o content
 * @returns {{ headers: object, body: string }} part of the send() options for a JSON body
 */
const json = (o) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });

/**
 * Target temperature from the input (comma allowed), checked against the limit of the action.
 * @param {'nozzle'|'bed'} action heating action (determines the limit)
 * @param {unknown} value input of the user
 * @returns {number} temperature in °C (integer)
 * @throws {Error} if the number is missing or outside the limit
 */
function parseTemp(action, value) {
  const temp = Math.round(Number(String(value ?? '').replace(',', '.')));
  if (!Number.isFinite(temp) || temp < 0 || temp > LIMIT[action]) throw new Error(`Temperatur 0 bis ${LIMIT[action]} °C (0 = aus)`);
  return temp;
}

/**
 * Bambu: command over the existing MQTT connection.
 * @param {{ commandAnswered: (payload: object) => Promise<void> }|null} conn running Bambu connection
 * @param {string} action action
 * @param {number|null} temp target temperature when heating
 * @returns {Promise<void>}
 */
async function controlBambu(conn, action, temp) {
  if (!conn || typeof conn.commandAnswered !== 'function') throw new Error('Drucker ist nicht verbunden');
  const print = isHeatAction(action) ? { command: 'gcode_line', param: `${heatGcode(action, temp)}\n` } : { command: action };
  await conn.commandAnswered({ print });
}

/**
 * Moonraker (Klipper): control the print or send heating G-code as a script.
 * @param {{ code?: string }} cfg printer setting (code = API key, optional)
 * @param {string} base base URL
 * @param {string} action action
 * @param {number|null} temp target temperature when heating
 * @returns {Promise<void>}
 */
async function controlMoonraker(cfg, base, action, temp) {
  const auth = cfg.code ? { apiKey: cfg.code } : null;
  const withTimeout = { timeout: CONTROL_TIMEOUT_MS };
  if (isHeatAction(action)) {
    await send(`${base}/printer/gcode/script?script=${encodeURIComponent(heatGcode(action, temp))}`, { method: 'POST', auth, ...withTimeout });
  } else await send(`${base}/printer/print/${action === 'stop' ? 'cancel' : action}`, { method: 'POST', auth, ...withTimeout });
}

/**
 * OctoPrint: pause/resume/cancel the job or set the target temperature for nozzle/bed.
 * @param {{ code?: string }} cfg printer setting (code = API key)
 * @param {string} base base URL
 * @param {string} action action
 * @param {number|null} temp target temperature when heating
 * @returns {Promise<void>}
 */
async function controlOctoPrint(cfg, base, action, temp) {
  const auth = { apiKey: cfg.code };
  const withTimeout = { timeout: CONTROL_TIMEOUT_MS };
  if (action === 'nozzle') await send(`${base}/api/printer/tool`, { method: 'POST', auth, ...json({ command: 'target', targets: { tool0: temp } }), ...withTimeout });
  else if (action === 'bed') await send(`${base}/api/printer/bed`, { method: 'POST', auth, ...json({ command: 'target', target: temp }), ...withTimeout });
  else {
    const jobCommand = action === 'stop' ? { command: 'cancel' } : { command: 'pause', action };
    await send(`${base}/api/job`, { method: 'POST', auth, ...json(jobCommand), ...withTimeout });
  }
}

/**
 * PrusaLink needs the number of the running job: query it first, then pause/resume/cancel.
 * @param {{ login?: string, code?: string }} cfg printer setting (user/password or API key)
 * @param {string} base base URL
 * @param {string} action pause, resume or stop
 * @returns {Promise<void>}
 */
async function controlPrusaLink(cfg, base, action) {
  const auth = cfg.login ? { user: cfg.login, pass: cfg.code } : { apiKey: cfg.code };
  const withTimeout = { timeout: CONTROL_TIMEOUT_MS };
  let job;
  try {
    job = JSON.parse(await send(`${base}/api/v1/job`, { method: 'GET', auth, ...withTimeout }) || '{}');
  } catch (e) { throw new Error(`Kein laufender Druck (${e.message})`); }
  if (!job || job.id === undefined) throw new Error('Kein laufender Druck');
  if (action === 'stop') await send(`${base}/api/v1/job/${job.id}`, { method: 'DELETE', auth, ...withTimeout });
  else await send(`${base}/api/v1/job/${job.id}/${action}`, { method: 'PUT', auth, ...withTimeout });
}

/**
 * Request to the control of a type.
 * @typedef {{ cfg: { iface: string, ip: string, code?: string, login?: string }, conn: any, action: string, temp: number|null }} ControlRequest
 */
/**
 * HTTP control: base URL from the address and the default port of the type (lib/printers/printer-types.js), then the command.
 * @param {(cfg: any, base: string, action: string, temp: number|null) => Promise<void>} control command of the type
 * @returns {(request: ControlRequest) => Promise<void>}
 */
const perHttp = (control) => async ({ cfg, action, temp }) => {
  const base = baseUrl(cfg.ip, printerType(cfg.iface)?.port);
  if (!base) throw new Error('Beim Drucker fehlt die Adresse');
  await control(cfg, base, action, temp);
};
/**
 * Control per type: every type with "controls" in lib/printers/printer-types.js needs an entry here
 * (tests/unit/printer-types.test.mjs compares that; if it is missing, printerControl reports that instead of crashing).
 * @type {Record<string, (request: ControlRequest) => Promise<void>>}
 */
export const CONTROL = {
  bambu: async ({ conn, action, temp }) => controlBambu(conn, action, temp),
  moonraker: perHttp(controlMoonraker),
  octoprint: perHttp(controlOctoPrint),
  prusalink: perHttp(controlPrusaLink),
};

/**
 * Send one control command to the printer.
 * @param {object} cfg printer setting
 * @param {object|null} conn running connection (for Bambu)
 * @param {'pause'|'resume'|'stop'|'nozzle'|'bed'} action
 * @param {number|string} [value] temperature in °C when heating; 0 = off
 * @returns {Promise<{ ok: true, action: string, temp: number|null }>}
 */
export async function printerControl(cfg, conn, action, value) {
  if (/** @type {any} */ (cfg).sample) throw new Error(SAMPLE_REFUSAL);
  if (!ACTIONS[action]) throw new Error('Unbekannte Aktion');
  if (!controlCaps(cfg.iface).includes(action)) throw new Error(`${ACTIONS[action]} geht bei dieser Anbindung nicht`);
  const temp = isHeatAction(action) ? parseTemp(action, value) : null;
  checkState(action, conn);
  if (!Object.hasOwn(CONTROL, cfg.iface)) throw new Error(`${ACTIONS[action]} geht bei dieser Anbindung nicht`);
  await CONTROL[cfg.iface]({ cfg, conn, action, temp });
  return { ok: true, action, temp };
}

/**
 * Send the control command and write it to the event log, also if it is rejected or fails (proof of what went to the printer).
 * @param {{ name: string, iface: string }} cfg printer setting
 * @param {any} conn running connection (for Bambu) or null
 * @param {{ action?: unknown, value?: unknown }} body action and temperature from the request
 * @param {string} who name of the user
 * @param {(level: string, area: string, text: string) => void} logEvent writes into the event log
 * @returns {Promise<{ ok: true, action: string, temp: number|null }>}
 * @throws {Error} like printerControl (the error is in the log beforehand)
 */
export async function printerControlLogged(cfg, conn, body, who, logEvent) {
  const action = String(body.action || '');
  try {
    const result = await printerControl(cfg, conn, /** @type {Parameters<typeof printerControl>[2]} printerControl checks itself */ (action),
      /** @type {number|string} */ (body.value));
    const grad = result.temp != null ? ` ${result.temp} °C` : '';
    logEvent('warn', 'Steuerung', `${cfg.name}: ${ACTIONS[/** @type {keyof typeof ACTIONS} */ (result.action)]}${grad} gesendet (${who})`);
    return result;
  } catch (e) {
    const command = ACTIONS[/** @type {keyof typeof ACTIONS} */ (action)] || 'unbekannter Befehl';
    const value = body.value !== undefined && body.value !== '' ? ` ${body.value}` : '';
    logEvent('warn', 'Steuerung', `${cfg.name}: ${command}${value} NICHT gesendet (${e.message}) (${who})`);
    throw e;
  }
}
