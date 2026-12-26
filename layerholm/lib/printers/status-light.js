// Status light (feature status_light, off by default): a WLED lamp in the home network shows what the printers do.
// Red = a printer failed or is paused, blue = a printer prints, green = a print finished, off = nothing to show.
// The app talks to the lamp over its JSON API (POST /json/state) and only if an admin saved its address, the address is
// a private one (like the Shelly scan), and the port is an expected one. Every change of the colour goes to the log.
// Routes (area statuslight): GET config · PUT config { host } · POST test.
import { monoMs } from '../util/clock.js';
import net from 'node:net';
import { errorText, fetchExplained, jsonExplained, brokenAddress } from '../util/util.js';
import { scanPorts, hostPrivate } from '../power/power-scan.js';

/** @typedef {import('../core/core.js').Core} Core */
/**
 * What createStatusLightRoutes adds to the core.
 * @typedef {object} CoreStatusLightRoutes
 * @property {import('../core/types.js').RouteTable} STATUSLIGHT_ROUTES
 */

const HTTP = { OK: 200, BAD_REQUEST: 400, BAD_GATEWAY: 502 };
const SETTING = 'status_light';
const DEFAULT_PORT = 80;
const SEND_TIMEOUT_MS = 3000;
const TICK_MS = 5000;
const TEST_HOLD_MS = 4000;
const BRIGHTNESS = 128;
const TRANSITION = 7;
const HOST_MAX = 100;
const MAX_PRINTERS = 64;
const PRINT_STATES = new Set(['RUNNING', 'PREPARE', 'SLICING']);
const ERROR_STATES = new Set(['PAUSE', 'FAILED']);

/** Colours (red, green, blue) of the states. */
const FULL = 255;
export const COLORS = { error: [FULL, 0, 0], printing: [0, 0, FULL], done: [0, FULL, 0], test: [FULL, FULL, FULL] };

/**
 * What the lamp should show for the printers: error beats printing beats done beats off.
 * @param {{ connected: boolean, state: string }[]} printers state of every printer
 * @returns {{ name: 'error'|'printing'|'done'|'off', body: Record<string, any> }}
 */
export function lightPlan(printers) {
  const live = printers.filter((p) => p.connected);
  let name = /** @type {'error'|'printing'|'done'|'off'} */ ('off');
  if (live.some((p) => ERROR_STATES.has(p.state))) name = 'error';
  else if (live.some((p) => PRINT_STATES.has(p.state))) name = 'printing';
  else if (live.some((p) => p.state === 'FINISH')) name = 'done';
  return { name, body: bodyFor(name) };
}

/**
 * Body of the WLED request for a state name.
 * @param {keyof typeof COLORS | 'off'} name
 * @returns {Record<string, any>}
 */
export function bodyFor(name) {
  if (name === 'off') return { on: false };
  return { on: true, bri: BRIGHTNESS, transition: TRANSITION, seg: [{ col: [COLORS[name]] }] };
}

/**
 * Split the saved address into host and port.
 * @param {unknown} text for example "192.168.1.50" or "192.168.1.50:8080"
 * @returns {{ host: string, port: number }|null} null when the text is no address
 */
export function parseHost(text) {
  const value = String(text || '').trim();
  const m = /^([A-Za-z0-9.-]+)(?::(\d{1,5}))?$/.exec(value);
  if (!m || value.length > HOST_MAX) return null;
  return { host: m[1], port: m[2] ? Number(m[2]) : DEFAULT_PORT };
}

/**
 * Why the lamp address is refused. Only private addresses and expected ports pass.
 * @param {unknown} text
 * @param {Set<number>} [ports] allowed ports
 * @returns {Promise<string|null>} message or null
 */
export async function hostError(text, ports = scanPorts()) {
  const target = parseHost(text);
  if (!target) return 'Die Adresse ist ungültig. Schreibe sie so: 192.168.1.50';
  if (!ports.has(target.port)) return `Port ${target.port} ist nicht erlaubt (erwartet: ${[...ports].join(', ')})`;
  if (!net.isIP(target.host) && !/^[A-Za-z]/.test(target.host)) return 'Die Adresse ist ungültig';
  return await hostPrivate(target.host) ? null : `${target.host} liegt nicht im Heimnetz. Die App spricht nur Geräte im Heimnetz an`;
}

/**
 * Send a state to the lamp.
 * @param {string} text address (host or host:port)
 * @param {Record<string, any>} body WLED state
 * @returns {Promise<void>} throws with a readable message when the lamp does not answer
 */
export async function sendToLamp(text, body) {
  const target = /** @type {{ host: string, port: number }} */ (parseHost(text));
  const host = target.host.includes(':') ? `[${target.host}]` : target.host;
  const res = await fetchExplained('Lampe', `http://${host}:${target.port}/json/state`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(SEND_TIMEOUT_MS), redirect: 'error' });
  if (!res.ok) throw new Error(`Die Lampe antwortet mit ${res.status}`);
  // WLED confirms with {"success":true} (https://kno.wled.ge/interfaces/json-api/); another device answering 200 is no lamp
  const answer = await jsonExplained('Lampe', res);
  if (answer?.success !== true) throw new Error('Lampe: unverständliche Antwort. Prüf die Adresse.');
}

/**
 * Routes and timer of the status light.
 * @param {Core} core shared core (lib/core/core.js)
 * @returns {void}
 */
export function createStatusLightRoutes(core) {
  const { HttpError, getSettings, setSettingValue, readBody, reply, functionAn, logEvent } = core;
  const state = { shown: '', error: '', holdUntil: 0 };

  /** Saved address. @returns {string} */
  const savedHost = () => String((getSettings()[SETTING] || {}).host || '');

  /** State of all printers from the live data. @returns {{ connected: boolean, state: string }[]} */
  function printerStates() {
    return core.printersOverview().slice(0, MAX_PRINTERS).map((p) => ({ connected: !!p.connected, state: String(p.state || '') }));
  }

  /**
   * Show a plan on the lamp and note it in the log when the state changed.
   * @param {{ name: string, body: Record<string, any> }} plan
   * @returns {Promise<void>}
   */
  async function show(plan) {
    const host = savedHost();
    const bad = await hostError(host);
    if (bad) { noteError(bad); return; }
    try {
      await sendToLamp(host, plan.body);
      if (state.shown !== plan.name || state.error) logEvent('info', 'Statuslicht', `Lampe ${host}: ${plan.name}`);
      state.shown = plan.name; state.error = '';
    } catch (e) { noteError(errorText(e)); }
  }

  /** Log an error once until the next success. @param {string} text @returns {void} */
  function noteError(text) {
    if (state.error !== text) logEvent('warn', 'Statuslicht', `Lampe nicht erreichbar: ${text}`);
    state.error = text;
  }

  /** One timer step: show what the printers do. @returns {Promise<void>} */
  async function tick() {
    if (!functionAn('status_light') || !savedHost() || monoMs() < state.holdUntil) return;
    const plan = lightPlan(printerStates());
    if (plan.name !== state.shown || state.error) await show(plan);
  }
  setInterval(() => { tick().catch((e) => console.error('Statuslicht:', errorText(e))); }, TICK_MS).unref();

  /** Feature switch. @returns {void} */
  function mustBeOn() {
    if (!functionAn('status_light')) throw new HttpError(HTTP.BAD_REQUEST, 'Das Statuslicht ist unter Einstellungen › Funktionen ausgeschaltet');
  }

  /** Address and last state. @param {{ res: any }} route @returns {true} */
  function read({ res }) {
    return reply(res, HTTP.OK, { host: savedHost(), on: functionAn('status_light'), shown: state.shown, error: state.error, ports: [...scanPorts()] });
  }
  /** Save the address (admin). @param {{ req: any, res: any }} route @returns {Promise<true>} */
  async function save({ req, res }) {
    mustBeOn();
    const body = await readBody(req);
    const host = String(body.host || '').trim();
    const bad = brokenAddress(host, savedHost()) ? 'Die Adresse ist ungültig. Schreibe sie so: 192.168.1.50' : host ? await hostError(host) : null;
    if (bad) throw new HttpError(HTTP.BAD_REQUEST, bad);
    setSettingValue(SETTING, { host });
    state.shown = ''; state.error = '';
    logEvent('warn', 'Statuslicht', host ? `Adresse der Lampe gespeichert: ${host}. Die App sendet ab jetzt Farben dorthin` : 'Adresse der Lampe entfernt');
    return reply(res, HTTP.OK, { ok: true, host });
  }
  /** Show white for a few seconds. @param {{ res: any }} route @returns {Promise<true>} */
  async function test({ res }) {
    mustBeOn();
    const host = savedHost();
    const bad = host ? await hostError(host) : 'Speichere erst die Adresse der Lampe';
    if (bad) throw new HttpError(HTTP.BAD_REQUEST, bad);
    try { await sendToLamp(host, bodyFor('test')); } catch (e) { throw new HttpError(HTTP.BAD_GATEWAY, errorText(e)); }
    state.holdUntil = monoMs() + TEST_HOLD_MS; state.shown = 'test';
    logEvent('info', 'Statuslicht', `Test an Lampe ${host}`);
    return reply(res, HTTP.OK, { ok: true });
  }

  Object.assign(core, { STATUSLIGHT_ROUTES: { config: { GET: read, PUT: save }, test: { POST: test } } });
}
