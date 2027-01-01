// Sensors from Home Assistant on a printer (feature printer_sensors): up to four per printer, only read, never switched.
// All printers share one request for all states, made only while somebody looks and at most every 20 seconds. Answering never
// waits for Home Assistant: a broken connection shows a dash with the reason and slows no page. No history is stored.
import { haConnection } from './ha-connection.js';
import { valueText } from './sensor-words.js';
import { jsonExplained } from '../util/util.js';
import { monoMs } from '../util/clock.js';
import { MS_PER_MINUTE, MS_PER_SECOND } from '../util/time-units.js';
import { HttpError } from '../http/http-error.js';
import { isSample } from '../db/sample-marks.js';
import { SAMPLE_REFUSAL } from '../printers/sample-printer.js';

export const SENSORS_PER_PRINTER = 4;
export const SENSOR_LABEL_MAX = 30;
/** Read again this long after the last answer */
export const REFRESH_MS = 20 * MS_PER_SECOND;
/** An answer older than this is not shown (nobody looked for a while) */
export const ANSWER_MAX_MS = 2 * MS_PER_MINUTE;
const HA_TIMEOUT_MS = 5000;
const HA_STATES_BYTES = 30 * 1024 * 1024;
const ENTITY_RE = /^(sensor|binary_sensor|input_boolean|input_number|number)\.[a-z0-9_]+$/;

/** @typedef {{ entity: string, label: string }} Chosen */
/** @typedef {{ states: Map<string, any>|null, error: string|null, names?: Map<string, any> }} Answer */
/** @typedef {{ label: string, text: string|null, reason: string|null, age_s: number|null }} Reading */

/** May this entity be shown? @param {unknown} entity @returns {boolean} */
export const isSensorEntity = (entity) => typeof entity === 'string' && ENTITY_RE.test(entity);

/** The stored sensors of a printer row, unreadable entries are left out. @param {{ ha_sensors?: string|null }} row @returns {Chosen[]} */
export function sensorsOf(row) {
  let list;
  try { list = JSON.parse(row.ha_sensors || '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.filter((s) => isSensorEntity(s?.entity)).slice(0, SENSORS_PER_PRINTER).map((s) => ({ entity: s.entity, label: String(s.label || '') }));
}

/** One request for every state Home Assistant has. @param {{ url: string, token: string }} ha @returns {Promise<Map<string, any>>} */
async function fetchStates(ha) {
  const response = await fetch(`${ha.url}/api/states`,
    { headers: { Authorization: `Bearer ${ha.token}` }, signal: AbortSignal.timeout(HA_TIMEOUT_MS), redirect: 'error' });
  if (response.status === 401) throw new Error('Zugangsschlüssel von Home Assistant ungültig');
  if (!response.ok) throw new Error(`Home Assistant antwortet mit ${response.status}`);
  const list = await jsonExplained('Home Assistant', response, HA_STATES_BYTES);
  if (!Array.isArray(list)) throw new Error('Home Assistant antwortet nicht wie erwartet');
  return new Map(list.map((s) => [String(s?.entity_id), s]));
}

/** Reason for a failed request, without address or key. @param {any} e @returns {string} */
const reasonOf = (e) => (/^(Zugangsschlüssel|Home Assistant)/.test(e?.message) ? e.message : 'Home Assistant nicht erreichbar');

/**
 * Ask Home Assistant once; a failure is an answer too. The names of a good answer are remembered.
 * @param {{ url: string, token: string }} ha
 * @param {Map<string, any>} names
 * @returns {Promise<Answer>}
 */
async function answerOf(ha, names) {
  try {
    const states = await fetchStates(ha);
    states.forEach((s, entity) => names.set(entity, s.attributes?.friendly_name));
    return { states, error: null, names };
  } catch (e) { return { states: null, error: reasonOf(e), names }; }
}

/**
 * The last answer of Home Assistant, refreshed in the background (one request at a time).
 * @param {() => Record<string, any>} getSettings
 * @param {() => number} [clock] milliseconds that only go up
 */
export function createStatesCache(getSettings, clock = monoMs) {
  /** @type {{ from: string, at: number, answer: Answer }|null} */
  let last = null;
  /** @type {Promise<void>|null} */
  let running = null;
  /** Names of the last good answer, so that a sensor without a short label keeps its name while Home Assistant is away */
  const names = new Map();
  /** Ask now and keep the answer. @param {{ url: string, token: string }} ha @param {string} from */
  const ask = async (ha, from) => { const answer = await answerOf(ha, names); last = { from, at: clock(), answer }; };
  /** What is known right now, and whether an answer is still on its way. @returns {Answer & { pending: boolean, done: Promise<void>|null }} */
  function read() {
    const ha = haConnection(getSettings());
    if (!ha.url || !ha.token) return { states: null, error: 'Home Assistant ist nicht verbunden', pending: false, done: null };
    const from = `${ha.url}\n${ha.token}`, age = last && last.from === from ? clock() - last.at : null;
    if (!running && (age === null || age >= REFRESH_MS)) running = ask(ha, from).finally(() => { running = null; });
    if (age === null || age >= ANSWER_MAX_MS) return { states: null, error: null, pending: true, done: running };
    return { .../** @type {NonNullable<typeof last>} */ (last).answer, pending: false, done: running };
  }
  /** Drop the last answer: somebody wants to know now, not in 20 seconds. */
  const forget = () => { last = null; };
  return { read, forget };
}

/**
 * Since when the value is what it is. Whether a sensor still reports the same number cannot be seen: /api/states answers from a cache, and
 * last_reported in it stays at the last change (measured with Home Assistant 2026.12.1). So a steady value is shown with this time, never hidden.
 * @param {any} found
 * @returns {number|null}
 */
function changedAt(found) {
  const at = Date.parse(found.last_changed || found.last_updated) || 0;
  return at > 0 ? at : null;
}

/** Why this state is not shown as a value, null if it is current. @param {any} found @returns {string|null} */
function dashReason(found) {
  const state = String(found.state ?? '').trim();
  if (state === 'unavailable') return 'nicht verfügbar';
  if (!state || state === 'unknown') return 'kein Wert bekannt';
  return null;
}

/**
 * What one sensor shows.
 * @param {Chosen} chosen
 * @param {Answer & { pending?: boolean }} answer
 * @param {number} now time of day in ms
 * @returns {Reading}
 */
export function readingOf(chosen, answer, now) {
  const found = answer.states?.get(chosen.entity);
  const label = chosen.label || String(found?.attributes?.friendly_name || answer.names?.get(chosen.entity) || chosen.entity);
  /** No value, only the reason. @param {string} reason @returns {Reading} */
  const dash = (reason) => ({ label, text: null, reason, age_s: null });
  if (answer.error) return dash(answer.error);
  if (!answer.states) return dash('noch keine Antwort');
  if (!found) return dash('gibt es in Home Assistant nicht');
  const changed = changedAt(found), ageMs = changed === null ? null : Math.max(0, now - changed);
  const reason = dashReason(found);
  if (reason) return dash(reason);
  return { label, text: valueText(chosen.entity, found), reason: null, age_s: ageMs === null ? null : Math.round(ageMs / MS_PER_SECOND) };
}

/**
 * The sensors as typed in the settings, checked.
 * @param {unknown} input list of { entity, label }
 * @returns {Chosen[]}
 */
export function checkedSensors(input) {
  if (!Array.isArray(input) || input.length > SENSORS_PER_PRINTER) throw new HttpError(400, `Höchstens ${SENSORS_PER_PRINTER} Sensoren je Drucker`);
  const chosen = input.map((raw) => {
    const label = String(raw?.label ?? '').trim();
    if (!isSensorEntity(raw?.entity)) throw new HttpError(400, 'Wähle einen Sensor aus der Liste');
    if (label.length > SENSOR_LABEL_MAX) throw new HttpError(400, `Die Kurzbezeichnung hat höchstens ${SENSOR_LABEL_MAX} Zeichen`);
    return { entity: raw.entity, label };
  });
  if (new Set(chosen.map((s) => s.entity)).size < chosen.length) throw new HttpError(400, 'Jeden Sensor nur einmal wählen');
  return chosen;
}

/** Every entity that can be chosen, by name. @param {Answer} answer @param {number} now @returns {{ entity: string, name: string, text: string }[]} */
function choicesOf(answer, now) {
  return [...(answer.states?.keys() || [])].filter(isSensorEntity).map((entity) => {
    const reading = readingOf({ entity, label: '' }, answer, now);
    return { entity, name: reading.label, text: reading.text ?? reading.reason ?? '' };
  }).sort((a, b) => a.name.localeCompare(b.name, 'de') || a.entity.localeCompare(b.entity));
}

/** @typedef {{ db: any, getRow: Function, readBody: Function, reply: Function, logEvent: Function, featOn: (key: string) => boolean,
 *   getSettings: () => Record<string, any> }} SensorDeps */

/** Values of all printers that have sensors. @param {SensorDeps} deps @param {ReturnType<typeof createStatesCache>} cache @returns {object} */
function valuesOf({ db, featOn }, cache) {
  const rows = featOn('printer_sensors') ? db.prepare('SELECT id, ha_sensors FROM printers WHERE active = 1').all() : [];
  const mine = rows.map((/** @type {any} */ row) => ({ id: row.id, chosen: sensorsOf(row) })).filter((/** @type {{ chosen: Chosen[] }} */ p) => p.chosen.length);
  if (!mine.length) return { pending: false, printers: {} };
  const answer = cache.read(), now = Date.now();
  const printers = Object.fromEntries(mine.map((/** @type {{ id: number, chosen: Chosen[] }} */ p) => [p.id, p.chosen.map((c) => readingOf(c, answer, now))]));
  return { pending: answer.pending, printers };
}

/** The printer to set up: admins only, feature on. @param {SensorDeps} deps @param {any} req @param {unknown} id @returns {any} */
function editable({ getRow, featOn }, req, id) {
  if (!featOn('printer_sensors')) throw new HttpError(403, 'Sensoren am Drucker sind unter Einstellungen › Funktionen ausgeschaltet');
  if (req.me && req.me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
  const printer = getRow('printers', Number(id));
  if (!printer || !printer.active) throw new HttpError(404, 'Drucker nicht gefunden');
  return printer;
}

/** What is chosen for a printer and what can be chosen. @param {SensorDeps} deps @param {ReturnType<typeof createStatesCache>} cache @param {any} printer */
async function choicesFor(deps, cache, printer) {
  if (cache.read().error) cache.forget(); // the list is asked for by hand: not the failure of a moment ago
  let answer = cache.read();
  if (answer.pending) { await answer.done; answer = cache.read(); }
  return { chosen: sensorsOf(printer), choices: choicesOf(answer, Date.now()), error: answer.error };
}

/**
 * Routes: GET printer/sensors (values), POST printer/sensors { id, sensors } and GET printer/sensor-choices?id= (both admins).
 * @param {SensorDeps} deps
 */
export function createSensorRoutes(deps) {
  const cache = createStatesCache(deps.getSettings);
  const { db, readBody, reply, logEvent } = deps;
  /** Save the chosen sensors of a printer. @param {{ req: any, res: any }} route */
  async function save({ req, res }) {
    const body = await readBody(req);
    const printer = editable(deps, req, body.id);
    if (isSample(db, 'printers', printer.id)) throw new HttpError(400, SAMPLE_REFUSAL);
    const chosen = checkedSensors(body.sensors);
    db.prepare('UPDATE printers SET ha_sensors = ? WHERE id = ?').run(chosen.length ? JSON.stringify(chosen) : null, printer.id);
    logEvent('info', 'Drucker', `${printer.name}: ${chosen.length} ${chosen.length === 1 ? 'Sensor' : 'Sensoren'} aus Home Assistant eingetragen`, req.me?.name || null);
    return reply(res, 200, { chosen });
  }
  return {
    sensors: { GET: (/** @type {{ res: any }} */ { res }) => reply(res, 200, valuesOf(deps, cache)), POST: save },
    'sensor-choices': {
      GET: async (/** @type {{ req: any, res: any, url: URL }} */ { req, res, url }) => reply(res, 200,
        await choicesFor(deps, cache, editable(deps, req, url.searchParams.get('id')))),
    },
  };
}
