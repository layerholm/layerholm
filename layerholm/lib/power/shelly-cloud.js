// Take over old power data from the Shelly Cloud: for the time before Layerholm measured itself.
// The cloud interface for the history is hardly documented - so the known ways of fetching are tried one after
// the other, and the answer is searched for the first list with time and consumption.
import { sleep, TZ, fetchExplained, isPlausibleDate, readWithLimit, germanDecimal } from '../util/util.js';
import { DAY_MS } from '../bot/assist-shared.js';
import { settingDelete } from '../core/setting-save.js';

const CLOUD_TIMEOUT_MS = 30000;
/** Largest answer of the Shelly Cloud: a whole history of power readings is well below */
const CLOUD_ANSWER_BYTES = 20 * 1024 * 1024;
// Shelly Cloud allows at most 1 request per second
const CLOUD_REQUEST_GAP_MS = 1100;
// the cloud rejects time spans longer than 30 days
const CLOUD_CHUNK_MS = 30 * DAY_MS;
// the test fetches only the last two days
const CLOUD_TEST_SPAN_MS = 2 * DAY_MS;
// without a given date, import from here (hardly anyone has older data in the cloud)
const DEFAULT_IMPORT_FROM = '2024-01-01';
// Lengths for log and error messages
const LOG_LINES_SHOWN = 30;
const SAMPLE_CHARS = 400;
const ERROR_TEXT_CHARS = 120;
const WH_PER_KWH = 1000;

/** @type {Record<number, string>} what an HTTP status of the cloud means to the owner */
const CLOUD_ADVICE = { 401: 'Server oder Cloud-Schlüssel stimmt nicht.', 403: 'Server oder Cloud-Schlüssel stimmt nicht.',
  429: 'Zu viele Anfragen auf einmal. Versuche es gleich noch einmal.' };

/**
 * Why the cloud's answer is of no use, in words, with the technical part behind.
 * @param {number} status HTTP status
 * @param {any} data parsed answer or null
 * @param {string} endpoint path asked
 * @param {string} shown start of the answer text
 * @returns {string}
 */
function cloudRefusal(status, data, endpoint, shown) {
  const said = (data && (data.errors ? JSON.stringify(data.errors) : data.error)) || shown;
  const words = CLOUD_ADVICE[status] || (data ? 'Die Antwort enthält keine Verbrauchsdaten.' : 'Unverständliche Antwort. Prüf den Server.');
  return `Shelly Cloud: ${words} (${endpoint}: ${status} ${said})`;
}

/** Server address without "https://" and without trailing slashes. @param {string} value @returns {string} */
const stripServerUrl = (value) => value.replace(/^https?:\/\//, '').replace(/(?<!\/)\/+$/, '');

/**
 * Read a list of objects with a time field (in the first entry) and a value field (anywhere) as a series of readings.
 * Missing days have only datetime + missing.
 * @param {any[]} list
 * @returns {Array<{ t: string, v: number, missing: boolean }>|null} null = no series
 */
function seriesFromArray(list) {
  if (!list.length || !list.every((e) => e && typeof e === 'object')) return null;
  const timeKey = ['datetime', 'date', 'time', 'ts'].find((k) => k in list[0]);
  const valueKey = ['consumption', 'energy', 'value', 'total', 'wh'].find((k) => list.some((e) => k in e));
  const allMissing = list.every((e) => e.missing);
  if (!timeKey || !(valueKey || allMissing)) return null;
  return list.map((e) => ({ t: e[timeKey], v: valueKey ? Number(e[valueKey]) || 0 : 0, missing: !!e.missing || !valueKey || !(valueKey in e) }));
}

/**
 * Find the list with time + consumption anywhere in the answer (first match, depth-first search).
 * @param {unknown} data answer of the cloud
 * @returns {Array<{ t: string, v: number, missing: boolean }>|null}
 */
function findSeries(data) {
  let best = null;
  /**
   * Descend recursively until the first series is found.
   * @param {unknown} value part of the answer
   * @returns {void}
   */
  const walk = (value) => {
    if (best || !value || typeof value !== 'object') return;
    if (Array.isArray(value)) { best = seriesFromArray(value); if (best) return; }
    for (const key of Object.keys(value)) walk(value[key]);
  };
  walk(data);
  return best;
}

/**
 * Unit of the cloud values: Wh or kWh? The sum is compared with the lifetime counter of the outlet.
 * @param {Array<{ v: number }>} rows readings
 * @param {number|null} counterWh lifetime counter of the outlet in Wh
 * @returns {number} factor to Wh (1 or 1000)
 */
function cloudUnitFactor(rows, counterWh) {
  const rawSum = rows.reduce((sum, e) => sum + e.v, 0);
  return counterWh && Math.abs(rawSum * WH_PER_KWH - counterWh) < Math.abs(rawSum - counterWh) ? WH_PER_KWH : 1;
}

/** A connection that breaks while the answer is read is said in words; "too big" stays. @param {Error} e @returns {never} */
function cloudCut(e) {
  throw e.message.endsWith('zu groß') ? e : new Error('Shelly Cloud: Die Verbindung ist mittendrin abgebrochen.', { cause: e });
}

/** Watt hours as kWh with one decimal and a comma. @param {number} wh @returns {string} */
const kwhText = (wh) => germanDecimal((wh / WH_PER_KWH).toFixed(1));

/**
 * Import from the Shelly Cloud.
 * @param {Record<string, any>} deps dependencies from the server (see createAssist)
 * @param {Record<string, any>} shared shared helpers (createAssistShared)
 * @returns {{ saveCloud: Function, publicCloud: Function, cloudTest: Function, cloudImport: Function }}
 */
export function createShellyCloud(deps, shared) {
  const { db, getSettings, HttpError, keyOf, outlets, powerConfig, shellyGet } = deps;
  const { setSetting } = shared;
  // State of the running import - the UI queries it via publicCloud()
  const cloud = { running: false, log: [], done: null, error: null };
  // Index of the fetch way that worked once (null = none yet)
  let cloudWay = null;
  // Device ID (MAC) per outlet address
  const cloudIdCache = new Map();

  /** Stored credentials. @returns {{ server: string, key: string }} */
  const cloudConfig = () => {
    const settings = getSettings();
    return { server: stripServerUrl(String(settings.shelly_cloud_server || '')), key: String(settings.shelly_cloud_key || '') };
  };

  /** State for the UI (without the key itself). @returns {Record<string, any>} */
  const publicCloud = () => {
    const config = cloudConfig();
    return { server: config.server, key_set: !!config.key, running: cloud.running, log: cloud.log.slice(-LOG_LINES_SHOWN), done: cloud.done, error: cloud.error };
  };

  /**
   * Save server and key. Key "-" deletes the stored one, empty leaves it.
   * @param {{ server?: string, key?: string }} body
   * @returns {Record<string, any>} state like publicCloud
   */
  function saveCloud(body) {
    if ('server' in body) {
      const server = stripServerUrl(String(body.server || '').trim());
      if (server && !/^shelly-[\w-]+\.shelly\.cloud$/i.test(server)) {
        throw new HttpError(400, 'Server sieht aus wie shelly-136-eu.shelly.cloud (steht in der Shelly-App unter Benutzereinstellungen › Cloud-Autorisierungsschlüssel)');
      }
      setSetting('shelly_cloud_server', server);
    }
    if ('key' in body) {
      const key = String(body.key || '').trim();
      if (key === '-') settingDelete(db, 'shelly_cloud_key');
      else if (key) setSetting('shelly_cloud_key', key);
    }
    return publicCloud();
  }

  /** Local time "YYYY-MM-DD HH:MM:SS" → UTC hour "YYYY-MM-DDTHH" (key in power_log). @param {string} text @returns {string|null} */
  function localToUtcHour(text) {
    const match = String(text).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2})/);
    if (!match) return null;
    const guess = Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4]);
    const asLocal = new Date(guess).toLocaleString('sv-SE', { timeZone: TZ }).replace(' ', 'T');
    const offset = Date.parse(`${asLocal}Z`) - guess;
    return new Date(guess - offset).toISOString().slice(0, 13);
  }

  /** Point in time as local time "YYYY-MM-DD HH:MM:SS" (the way the cloud expects it). @param {Date} date @returns {string} */
  const formatLocal = (date) => date.toLocaleString('sv-SE', { timeZone: TZ });

  /**
   * Send one request to the cloud and look for the series.
   * @param {{ server: string }} config credentials
   * @param {string} method GET | POST
   * @param {string} url address
   * @param {URLSearchParams} form query values (as a form for POST)
   * @returns {Promise<{ found?: Record<string, any>, error?: string }>}
   */
  async function cloudRequest(config, method, url, form) {
    const postBody = method === 'POST' ? { body: form, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } } : {};
    const response = await fetchExplained('Shelly Cloud', url, { method, signal: AbortSignal.timeout(CLOUD_TIMEOUT_MS), redirect: 'error', ...postBody });
    const text = (await readWithLimit(response, CLOUD_ANSWER_BYTES, 'Shelly Cloud: Antwort').catch(cloudCut)).toString('utf8');
    let data = null;
    try { data = JSON.parse(text); } catch { /* not JSON - the text ends up in the error message */ }
    const series = data ? findSeries(data) : null;
    const endpoint = url.split('?')[0].replace(`https://${config.server}`, '');
    if (response.ok && series) return { found: { endpoint, series, interval: data.interval || null, sample: text.slice(0, SAMPLE_CHARS) } };
    return { error: cloudRefusal(response.status, data, endpoint, text.slice(0, ERROR_TEXT_CHARS)) };
  }

  /**
   * Try one way of fetching; errors end up in errors (then the next way follows).
   * @param {{ server: string }} config credentials
   * @param {string} method GET | POST
   * @param {string} url address
   * @param {URLSearchParams} form query values
   * @param {string[]} errors collected errors
   * @returns {Promise<Record<string, any>|null>}
   */
  async function tryCloudWay(config, method, url, form, errors) {
    try {
      const result = await cloudRequest(config, method, url, form);
      if (result.found) return result.found;
      errors.push(result.error);
    } catch (e) { errors.push(e.message); }
    return null;
  }

  /**
   * Fetch the consumption of an outlet for a time span. The way that worked once is used alone afterwards -
   * this saves failed attempts (and thus waiting time because of the request limit).
   * @param {{ server: string, key: string }} config credentials
   * @param {string} id device ID
   * @param {string} channel outlet channel
   * @param {Date} from start
   * @param {Date} to end
   * @returns {Promise<Record<string, any>>} endpoint, series, interval, sample
   */
  async function cloudFetch(config, id, channel, from, to) {
    const form = new URLSearchParams({ id, channel: String(channel), date_range: 'custom', date_from: formatLocal(from), date_to: formatLocal(to), auth_key: config.key });
    let tries = [
      ['GET', `https://${config.server}/v2/statistics/power-consumption?${form}`],
      ['POST', `https://${config.server}/v2/statistics/power-consumption`],
      ['POST', `https://${config.server}/statistics/relay/consumption`],
    ];
    if (cloudWay != null) tries = [tries[cloudWay]];
    const errors = [];
    for (const [index, [method, url]] of tries.entries()) {
      const found = await tryCloudWay(config, method, url, form, errors);
      if (found && cloudWay == null) cloudWay = index;
      if (found) return found;
      await sleep(CLOUD_REQUEST_GAP_MS);
    }
    throw new Error([...new Set(errors)].join(' | ')); // an unreachable server fails the same way on every path
  }

  /**
   * Device ID (MAC without separators) of a Shelly outlet; remembered per address.
   * @param {string} ip address of the outlet
   * @returns {Promise<string>}
   */
  async function cloudDeviceId(ip) {
    if (cloudIdCache.has(ip)) return cloudIdCache.get(ip);
    const info = await shellyGet(ip, 'Shelly.GetDeviceInfo');
    const id = String(info.mac || '').toLowerCase().replace(/[^0-9a-f]/g, '');
    if (!id) throw new Error(`${ip}: keine Geräte-ID`);
    cloudIdCache.set(ip, id);
    return id;
  }

  /** Credentials, or an error if they are missing. @returns {{ server: string, key: string }} */
  function requireCloudConfig() {
    const config = cloudConfig();
    if (!config.server || !config.key) throw new HttpError(400, 'Server und Schlüssel eintragen');
    return config;
  }

  /**
   * Test fetch of the last two days for the printer outlet (otherwise the first assigned one).
   * @returns {Promise<Record<string, any>>} ok with figures or ok: false with error
   */
  async function cloudTest() {
    const config = requireCloudConfig();
    const { map } = powerConfig(), key = Object.keys(map).find((k) => map[k].startsWith('printer')) || Object.keys(map)[0];
    if (!key) throw new HttpError(400, 'Erst unter Strom eine Dose zuordnen');
    const [ip, channel] = key.split('#');
    const id = await cloudDeviceId(ip);
    const to = new Date(), from = new Date(Date.now() - CLOUD_TEST_SPAN_MS);
    try {
      const result = await cloudFetch(config, id, channel, from, to);
      const sum = result.series.reduce((total, e) => total + e.v, 0);
      const { series } = result;
      return { ok: true, endpoint: result.endpoint, points: series.length, first: series[0], last: series[series.length - 1], sum, sample: result.sample };
    } catch (e) { return { ok: false, error: e.message }; }
  }

  /** Line into the import log (for the UI and the console). @param {string} text @returns {void} */
  const cloudLog = (text) => { cloud.log.push(text); console.log(`Shelly-Cloud: ${text}`); };

  /**
   * Fetch the history in 30-day chunks; empty and missing values are dropped.
   * @param {{ server: string, key: string }} config credentials
   * @param {string} deviceId device ID
   * @param {string} channel outlet channel
   * @param {Date} from start
   * @param {Date} end end
   * @returns {Promise<{ rows: Array<{ t: string, v: number }>, interval: string|null }>}
   */
  async function fetchCloudHistory(config, deviceId, channel, from, end) {
    const rows = [];
    let interval = null;
    for (let chunkStart = new Date(from); chunkStart < end; chunkStart = new Date(chunkStart.getTime() + CLOUD_CHUNK_MS)) {
      const chunkEnd = new Date(Math.min(end.getTime(), chunkStart.getTime() + CLOUD_CHUNK_MS));
      const result = await cloudFetch(config, deviceId, channel, chunkStart, chunkEnd);
      interval = interval || result.interval;
      rows.push(...result.series.filter((e) => !e.missing && e.v > 0));
      await sleep(CLOUD_REQUEST_GAP_MS);
    }
    return { rows, interval };
  }

  /**
   * Write readings into power_log - only before the start of our own recording.
   * @param {any} insert prepared insert statement
   * @param {{ key: string, role: string, firstOwn: string|null }} target outlet, role, first own hour
   * @param {Array<{ t: string, v: number }>} rows readings
   * @param {{ factor: number, daily: boolean }} unit factor to Wh, daily values?
   * @returns {{ count: number, wh: number }}
   */
  function insertCloudRows(insert, target, rows, unit) {
    let count = 0, wh = 0;
    for (const entry of rows) {
      const time = String(entry.t).replace('T', ' ');
      // put daily values at 12:00 so that they safely land on the right day in local time
      const hour = localToUtcHour(unit.daily ? `${time.slice(0, 10)} 12:00:00` : time);
      if (!hour || (target.firstOwn && hour >= target.firstOwn)) continue;
      if (insert.run(hour, target.key, target.role, Math.round(entry.v * unit.factor * 10) / 10).changes) { count++; wh += entry.v * unit.factor; }
    }
    return { count, wh };
  }

  /**
   * Take over the history of an outlet.
   * @param {{ server: string, key: string }} config credentials
   * @param {any} insert prepared insert statement
   * @param {string} key outlet "ip#channel"
   * @param {string} role role of the outlet
   * @param {Date} from start
   * @returns {Promise<{ count: number, wh: number, daily: boolean }>}
   */
  async function importOutlet(config, insert, key, role, from) {
    const [ip, channel] = key.split('#');
    const deviceId = await cloudDeviceId(ip);
    const firstOwn = db.prepare('SELECT MIN(hour) AS h FROM power_log WHERE key = ?').get(key).h;
    const end = firstOwn ? new Date(`${firstOwn}:00:00Z`) : new Date();
    const { rows, interval } = await fetchCloudHistory(config, deviceId, channel, from, end);
    const factor = cloudUnitFactor(rows, outlets.get(key) ? outlets.get(key).wh : null);
    const daily = interval ? interval === 'day' : rows.length > 1 && rows.every((e) => /[ T]00:00/.test(String(e.t)));
    const { count, wh } = insertCloudRows(insert, { key, role, firstOwn }, rows, { factor, daily });
    return { count, wh, daily };
  }

  /**
   * Take over all Shelly outlets one after the other; an error of one outlet does not stop the others.
   * @param {{ server: string, key: string }} config credentials
   * @param {Date} from start
   * @returns {Promise<void>}
   */
  async function runCloudImport(config, from) {
    const { map } = powerConfig();
    const insert = db.prepare('INSERT OR IGNORE INTO power_log (hour, key, role, wh, printing_wh) VALUES (?, ?, ?, ?, 0)');
    let totalWh = 0, fails = 0;
    for (const [key, role] of Object.entries(map)) {
      const [ip, channel] = key.split('#');
      // "other" is not evaluated; addresses with ":" are not Shelly outlets and have no cloud data
      if (role === 'other' || /:/.test(ip)) continue;
      try {
        const imported = await importOutlet(config, insert, key, role, from);
        totalWh += imported.wh;
        cloudLog(`${ip} Dose ${Number(channel) + 1} (${role}): ${imported.count} ${imported.daily ? 'Tage' : 'Stunden'}, ${kwhText(imported.wh)} kWh`);
      } catch (e) { fails++; cloudLog(`${ip} Dose ${Number(channel) + 1}: Fehler: ${e.message}`); }
    }
    cloud.done = `${kwhText(totalWh)} kWh übernommen${fails ? ` · ${fails} Dose(n) mit Fehler` : ''}`;
  }

  /**
   * Start the import; it keeps running in the background, the answer is the state at the start.
   * @param {string} [fromDay] start date "YYYY-MM-DD"
   * @returns {Promise<Record<string, any>>} state like publicCloud
   */
  async function cloudImport(fromDay) {
    if (cloud.running) throw new HttpError(409, 'Import läuft schon');
    const config = requireCloudConfig();
    const from = new Date(`${fromDay || DEFAULT_IMPORT_FROM}T00:00:00`);
    if (!(from.getTime() > 0) || (fromDay && !isPlausibleDate(fromDay))) throw new HttpError(400, 'Startdatum ungültig');
    Object.assign(cloud, { running: true, log: [], done: null, error: null });
    runCloudImport(config, from).catch((e) => { cloud.error = e.message; }).finally(() => { cloud.running = false; });
    return publicCloud();
  }

  return { saveCloud, publicCloud, cloudTest, cloudImport };
}
