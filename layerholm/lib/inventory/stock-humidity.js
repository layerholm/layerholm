// Humidity in storage: one humidity sensor from Home Assistant per storage location. Layerholm queries it regularly,
// keeps a history and notifies when it gets too humid (filament absorbs water – replace the desiccant).
import { haConnection, haReady } from '../power/ha-connection.js';
import { jsonExplained, redirectRefused, REDIRECT_TEXT, haNumber, haSaid } from '../util/util.js';
import { readText, nowIso, strictNumber } from '../core/input-values.js';
import { MS_PER_DAY as DAY_MS } from '../util/time-units.js';
import { dryPlaceNames } from './drying-advice.js';
import { TABLES } from '../db/tables.js';
import { plainError } from '../util/plain-error.js';

const MINUTE_MS = 60000;
/** query all sensors this often */
const POLL_EVERY_MS = 10 * MINUTE_MS;
/** first query shortly after the start (not immediately: the server should first serve its requests) */
const FIRST_POLL_AFTER_MS = 15000;
/** Home Assistant answers quickly on the LAN; waiting longer only blocks the polling round */
const HA_TIMEOUT_MS = 8000;
/** Keep the history this long */
const KEEP_LOG_DAYS = 60;
/** this many days the weekly view shows per sensor */
const VIEW_DAYS = 14;
/** allowed humidity limit in % */
const MAX_RH_RANGE = [5, 95];
/** "2026-11-25T14": at most one humidity hint per storage location and hour */
const HOUR_KEY_LENGTH = 13;

/**
 * Humidity per storage location and routes /api/humidity/…
 * Starts the regular query on creation (every 10 minutes, the first one 15 s after the start).
 * @param {import('./stock-workshop.js').StockWorkbenchContext} ctx
 * @returns {{ handleRoutes: (req: any, res: any, action: string) => Promise<boolean>, statusList: () => object[] }}
 */
export function createStockHumidity({ db, getSettings, HttpError, send, readBody, featOn, notifyQuietly }) {
  /** @type {Map<string, { rh?: number, temp?: number|null, at: string, error: string|null }>} sensor entity → last reading or error. Not by
   *  storage location: its name can change at any time, the place is read from loc_sensors when it is needed. */
  const humidityState = new Map();

  /**
   * State of an entity from Home Assistant.
   * @param {string} entity z. B. sensor.trockenbox_humidity
   * @returns {Promise<import('../core/types.js').HaEntityState>}
   */
  async function haState(entity) {
    const { url, token } = haConnection(getSettings());
    if (!url || !token) throw new Error('Home Assistant ist nicht eingerichtet (Einstellungen › PV-Anlage bzw. Home Assistant: Adresse und Token)');
    let response;
    try {
      response = await fetch(`${url}/api/states/${encodeURIComponent(entity)}`, {
        headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(HA_TIMEOUT_MS), redirect: 'error' });
    } catch (e) { throw new Error(redirectRefused(e) ? `Home Assistant: ${REDIRECT_TEXT}` : `Home Assistant unter ${url} nicht erreichbar`); }
    if (!response.ok) throw new Error(`Home Assistant: ${response.status === 404 ? 'Sensor nicht gefunden' : `HTTP ${response.status}`}`);
    return /** @type {Promise<import('../core/types.js').HaEntityState>} */ (jsonExplained('Home Assistant', response));
  }

  /**
   * Matching temperature sensor with the same name (…_humidity → …_temperature, '…feuchte' → '…temperatur').
   * @param {string} humidityEntity
   * @param {import('../core/types.js').HaEntityState} humidityState state of the humidity sensor
   * @returns {Promise<number|null>} null if there is none – the humidity alone is enough
   */
  async function matchingTemperature(humidityEntity, humidityState) {
    try {
      const temperatureEntity = humidityEntity.replace(/humidity|feuchte|luftfeuchtigkeit/i, (x) => (/humidity/i.test(x) ? 'temperature' : 'temperatur'));
      const temperature = await haState(temperatureEntity);
      return temperature.entity_id !== humidityState.entity_id ? haNumber(temperature.state) : null;
    } catch { return null; } // no temperature sensor: humidity alone is enough
  }

  /**
   * Query one sensor, log it and notify when the humidity is too high.
   * @param {any} sensor row from loc_sensors { location, entity, max_rh }
   * @returns {Promise<void>}
   */
  async function readHumiditySensor(sensor) {
    const state = await haState(sensor.entity);
    const rh = haNumber(state.state);
    if (rh === null) throw new Error(haSaid(state.state));
    const temp = await matchingTemperature(sensor.entity, state);
    humidityState.set(sensor.entity, { rh, temp, at: nowIso(), error: null });
    recordReading(sensor.row, rh, temp);
  }

  /**
   * Log a reading and notify, under the name the place has now: it may have been renamed while Home Assistant was answering.
   * @param {number} row row of the sensor in loc_sensors (stays on a rename)
   * @param {number} rh humidity in %
   * @param {number|null} temp temperature
   * @returns {void}
   */
  function recordReading(row, rh, temp) {
    const now = /** @type {any} */ (db.prepare('SELECT location, max_rh FROM loc_sensors WHERE rowid = ?').get(row));
    if (!now) return; // sensor removed meanwhile
    db.prepare('INSERT INTO humidity_log (location, ts, rh, temp) VALUES (?, ?, ?, ?)').run(now.location, nowIso(), rh, temp);
    if (now.max_rh != null && rh > now.max_rh) {
      notifyQuietly('humid', `humid:${now.location}:${nowIso().slice(0, HOUR_KEY_LENGTH)}`, { title: '💧 Lager zu feucht', hash: '#humidity',
        text: `${now.location}: ${rh.toFixed(0)} % Luftfeuchte (Grenze ${now.max_rh} %). Trockenmittel tauschen?` });
    }
  }

  /** Query all sensors (errors per sensor end up in humidityState) and delete old history. @returns {Promise<void>} */
  async function pollAllSensors() {
    if (!featOn('humidity')) return;
    for (const sensor of db.prepare('SELECT rowid AS row, * FROM loc_sensors').all()) {
      try {
        await readHumiditySensor(sensor);
      } catch (e) { humidityState.set(sensor.entity, { ...(humidityState.get(sensor.entity) || {}), error: plainError(e.message), at: nowIso() }); }
    }
    db.prepare('DELETE FROM humidity_log WHERE ts < ?').run(new Date(Date.now() - KEEP_LOG_DAYS * DAY_MS).toISOString());
  }

  /** Query in the background. What still fails here (e.g. database briefly locked) is made up by the next run. @returns {Promise<void>} */
  const pollInBackground = () => pollAllSensors().catch(() => { /* next run in 10 minutes */ });
  setInterval(pollInBackground, POLL_EVERY_MS).unref();
  setTimeout(pollInBackground, FIRST_POLL_AFTER_MS).unref();

  /** Humidity history of a storage location per day (mean and maximum). @param {string} location @returns {object[]} */
  const dailyHistory = (location) => db.prepare(`SELECT substr(ts, 1, 10) AS day, ROUND(AVG(rh), 1) AS rh, ROUND(MAX(rh), 1) AS max FROM humidity_log
    WHERE location = ? AND ts > ? GROUP BY day ORDER BY day`).all(location, new Date(Date.now() - VIEW_DAYS * DAY_MS).toISOString());

  /** Storage locations to choose from; is_dry is what counts for the place (own statement or that of the place it lies in), 0 or 1. */
  function locationChoices() {
    const rows = /** @type {any[]} */ (db.prepare(`SELECT id, name, parent_id, is_dry FROM locations ORDER BY ${TABLES.locations.order}`).all());
    const dry = dryPlaceNames(rows);
    return rows.map((l) => ({ name: l.name, is_dry: Number(dry.has(l.name)) }));
  }

  /** View: sensors with last value and history, storage locations to choose from, is Home Assistant set up? @returns {object} */
  function humidityView() {
    const sensors = db.prepare('SELECT * FROM loc_sensors ORDER BY location').all();
    return { sensors: sensors.map((s) => ({ ...s, ...(humidityState.get(s.entity) || {}), week: dailyHistory(s.location) })),
      locations: locationChoices(), ha_ready: haReady(getSettings()) };
  }

  /**
   * Save the sensor of a storage location (empty entity = remove sensor) and query it right away.
   * @param {Record<string, any>} body { location, entity, max_rh }
   * @returns {Promise<object>} view like humidityView
   */
  async function sensorSave(body) {
    const location = readText(body.location, 80);
    if (!location) throw new HttpError(400, 'Lagerort fehlt');
    const given = { ...db.prepare('SELECT entity, max_rh FROM loc_sensors WHERE location = ?').get(location), ...body }; // what was not sent stays
    const entity = readText(given.entity, 120);
    if (!entity) {
      db.prepare('DELETE FROM loc_sensors WHERE location = ?').run(location);
      return humidityView();
    }
    if (!/^sensor\.[a-z0-9_]+$/.test(entity)) throw new HttpError(400, 'Sensor: Entitäts-ID aus Home Assistant, z. B. sensor.trockenbox_humidity');
    db.prepare('INSERT INTO loc_sensors (location, entity, max_rh) VALUES (?, ?, ?) ON CONFLICT(location) DO UPDATE SET entity = excluded.entity, max_rh = excluded.max_rh')
      .run(location, entity, strictNumber(given.max_rh, 'Höchste Luftfeuchte (%)', { min: MAX_RH_RANGE[0], max: MAX_RH_RANGE[1] }));
    await pollInBackground(); // saving also works if the first query fails (the error is then shown at the sensor)
    return humidityView();
  }

  /**
   * Routes /api/humidity: view, sensors (PUT saves), refresh (query right away).
   * @param {any} req
   * @param {any} res
   * @param {string} action second path part
   * @returns {Promise<boolean>}
   */
  async function handleRoutes(req, res, action) {
    const method = req.method;
    if (!action && method === 'GET') { send(res, 200, humidityView()); return true; }
    if (action === 'sensors' && method === 'PUT') { send(res, 200, await sensorSave(await readBody(req))); return true; }
    if (action === 'refresh' && method === 'POST') { await pollAllSensors(); send(res, 200, humidityView()); return true; }
    return false;
  }

  /** Latest values per storage location for the status overview. @returns {object[]} */
  const statusList = () => /** @type {any[]} */ (db.prepare('SELECT location, entity FROM loc_sensors ORDER BY location').all())
    .filter((s) => humidityState.has(s.entity)).map((s) => ({ loc: s.location, ...humidityState.get(s.entity) }));

  return { handleRoutes, statusList };
}
