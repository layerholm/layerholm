// Electricity price by time of day or from a Home Assistant sensor (setting power_price_mode; factory default: one price,
// power_price). Past consumption is priced at the price of the moment it flowed: time windows are applied to the timestamps,
// sensor prices are kept in power_price_log (one row per price, only changes add rows). Estimates made in advance (calculator,
// quotation) use the base price. In the mode "one price" nothing here is read or written.
import { TZ, jsonExplained, haSaid } from '../util/util.js';
import { MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND } from '../util/time-units.js';
import { haConnection } from './ha-connection.js';
import { readAmount } from '../core/input-values.js';

/** Keys of the settings */
export const TARIFF_SETTING_KEYS = ['power_price_mode', 'power_windows', 'ha_price_entity'];
const MODES = ['single', 'time', 'ha'];
/** A sensor price stays valid this long after the last successful reading, then the base price applies */
export const PRICE_MAX_AGE_MS = 2 * MS_PER_HOUR;
/** Writes at most this often: the row of an unchanged price is extended, a new price gets a new row */
const PRICE_WRITE_MS = 5 * MS_PER_MINUTE;
const MAX_KWH_PRICE = 10;
const MAX_WINDOWS = 12;
const DAY_MINUTES = 1440;
const HOUR_MINUTES = 60;
const WEEK_DAYS = 7;
/** Prices are kept to six decimals and shown with at most four */
const PRICE_STEPS = 1e6;
const PRICE_DECIMALS = 4;
const HA_TIMEOUT_MS = 5000;
const CENT = 100;
const CLOCK_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const ENTITY_RE = /^(sensor|input_number|number)\.[a-z0-9_]+$/;
const EURO_UNITS = ['€/kwh', 'eur/kwh'];
const CENT_UNITS = ['ct/kwh', 'cent/kwh', 'c/kwh', '¢/kwh'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** @typedef {{ from_ms: number, until_ms: number, price: number }} PriceRow */
/** @typedef {{ from: number, to: number, days: number[], price: number }} WindowMinutes */
/** Price as text with two to four decimals. @param {number} price @returns {string} */
export const priceText = (price) => `${price.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: PRICE_DECIMALS })} €/kWh`;

/** Clock text "HH:MM" in minutes; `24:00` only as the end. @param {unknown} text @param {boolean} end @returns {number|null} */
function minutesOf(text, end) {
  const value = String(text ?? '').trim();
  if (end && value === '24:00') return DAY_MINUTES;
  const m = CLOCK_RE.exec(value);
  return m ? Number(m[1]) * HOUR_MINUTES + Number(m[2]) : null;
}

/** One time window from the input. @param {any} raw @param {new (status: number, message: string) => Error} HttpError @returns {object} */
function windowChecked(raw, HttpError) {
  const from = minutesOf(raw?.from, false), to = minutesOf(raw?.to, true);
  if (from === null || to === null || from === to) throw new HttpError(400, 'Zeitfenster: Von und bis als Uhrzeit eintragen, zum Beispiel 22:00 und 06:00');
  const price = readAmount(raw.price);
  if (price === null || !(price >= 0 && price <= MAX_KWH_PRICE)) throw new HttpError(400, `Zeitfenster: Preis von 0 bis ${MAX_KWH_PRICE} €/kWh`);
  const days = [...new Set((Array.isArray(raw.days) ? raw.days : []).map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= WEEK_DAYS).sort();
  return { from: String(raw.from).trim(), to: String(raw.to).trim(), price, days };
}

/** Checks of the three settings for lib/core/settings.js. @param {new (status: number, message: string) => Error} HttpError @returns {Record<string, (v: any) => any>} */
export function tariffChecks(HttpError) {
  return {
    /** One of the three modes. @param {any} value */
    power_price_mode: (value) => {
      if (!MODES.includes(value)) throw new HttpError(400, 'Strompreis: unbekannte Art');
      return value;
    },
    /** List of windows. @param {any} value */
    power_windows: (value) => {
      if (!Array.isArray(value) || value.length > MAX_WINDOWS) throw new HttpError(400, `Zeitfenster: höchstens ${MAX_WINDOWS}`);
      return value.map((w) => windowChecked(w, HttpError));
    },
    /** Entity id or empty. @param {any} value */
    ha_price_entity: (value) => {
      const entity = String(value ?? '').trim();
      if (entity && !ENTITY_RE.test(entity)) throw new HttpError(400, 'Sensor für den Preis: zum Beispiel sensor.strompreis (Entitäts-ID aus Home Assistant)');
      return entity;
    },
  };
}

/** Window with its times in minutes. @param {Record<string, any>} w @returns {WindowMinutes} */
const windowMinutes = (w) => ({ from: minutesOf(w.from, false) ?? 0, to: minutesOf(w.to, true) ?? 0, days: w.days || [], price: w.price });

/** Windows over midnight belong to the weekday they start on. @param {WindowMinutes} w @param {number} weekday @param {number} minute @returns {boolean} */
function covers({ from, to, days }, weekday, minute) {
  /** Is the window on this day? @param {number} day @returns {boolean} */
  const on = (/** @type {number} */ day) => !days.length || days.includes(day);
  if (from < to) return on(weekday) && minute >= from && minute < to;
  return (on(weekday) && minute >= from) || (on(weekday === 1 ? WEEK_DAYS : weekday - 1) && minute < to);
}

/** Local weekday (1 = Monday) and minute of day of an instant. @param {string} timeZone @returns {(ms: number) => {weekday: number, minute: number}} */
function localClock(timeZone) {
  const format = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const cache = new Map();
  return (ms) => {
    const hour = Math.floor(ms / MS_PER_HOUR) * MS_PER_HOUR;
    if (!cache.has(hour)) {
      const part = Object.fromEntries(format.formatToParts(hour).map((p) => [p.type, p.value]));
      cache.set(hour, { weekday: WEEKDAYS.indexOf(part.weekday) + 1, minute: Number(part.hour) * HOUR_MINUTES + Number(part.minute) });
    }
    const start = cache.get(hour);
    const minute = start.minute + Math.floor((ms - hour) / MS_PER_MINUTE);
    return minute < DAY_MINUTES ? { weekday: start.weekday, minute } : { weekday: (start.weekday % WEEK_DAYS) + 1, minute: minute - DAY_MINUTES };
  };
}

/** Price of the covering window, else the base price (the first window wins). @param {Record<string, any>[]} windows @param {number} base @returns {(ms: number) => number} */
function windowPricer(windows, base) {
  const clock = localClock(TZ), list = windows.map(windowMinutes);
  return (ms) => {
    const { weekday, minute } = clock(ms);
    return list.find((w) => covers(w, weekday, minute))?.price ?? base;
  };
}

/** Average of a price function over [from, to), minute by minute. @param {(ms: number) => number} priceAt @param {number} from @param {number} to @returns {number} */
function averageOf(priceAt, from, to) {
  let sum = 0;
  for (let t = from; t < to;) {
    const end = Math.min(to, (Math.floor(t / MS_PER_MINUTE) + 1) * MS_PER_MINUTE);
    sum += priceAt(t) * (end - t);
    t = end;
  }
  return sum / (to - from);
}

/** Sensor state to euros per kWh. @param {any} state Home Assistant state @returns {number} @throws {Error} not a number or wrong unit */
export function sensorPrice(state) {
  const raw = String(state.state ?? '').trim();
  const value = Number(raw);
  if (!raw || !Number.isFinite(value)) throw new Error(haSaid(raw));
  const unit = String(state.attributes?.unit_of_measurement || '').replace(/\s+/g, '').toLowerCase();
  if (!EURO_UNITS.includes(unit) && !CENT_UNITS.includes(unit)) throw new Error(`Sensor misst in „${unit || 'ohne Einheit'}“, nötig ist €/kWh oder ct/kWh`);
  const price = CENT_UNITS.includes(unit) ? value / CENT : value;
  if (Math.abs(price) > MAX_KWH_PRICE) throw new Error(`Sensor meldet ${priceText(price)}, das ist nicht plausibel`);
  return Math.round(price * PRICE_STEPS) / PRICE_STEPS;
}

/** Span of a job: start plus duration, or back from the end when the start was guessed. @param {any} job @param {number} [durationS] @returns {[number, number]|null} */
function jobSpan(job, durationS) {
  const start = Date.parse(job.started_at), end = job.ended_at && !job.end_unseen ? Date.parse(job.ended_at) : NaN;
  const length = durationS && durationS > 0 ? durationS * MS_PER_SECOND : end - start;
  if (!(length > 0)) return null;
  if (!job.start_exact && Number.isFinite(end)) return [end - length, end];
  return Number.isFinite(start) ? [start, start + length] : null;
}

/** Newest row starting at or before ms, rows sorted by from_ms. @param {PriceRow[]} rows @param {number} ms @returns {PriceRow|undefined} */
function rowBefore(rows, ms) {
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].from_ms <= ms) lo = mid + 1; else hi = mid;
  }
  return rows[lo - 1];
}

/** An unchanged price only extends its row. @param {import('../core/types.js').Db} db @param {PriceRow|undefined} last @param {number} now @param {number} price */
function writePrice(db, last, now, price) {
  const running = !!last && now - last.until_ms <= PRICE_MAX_AGE_MS;
  /** The running row lasts until now. */
  const extend = () => db.prepare('UPDATE power_price_log SET until_ms = ? WHERE from_ms = ?').run(now, /** @type {PriceRow} */ (last).from_ms);
  if (running && last.price === price) {
    if (now - last.until_ms >= PRICE_WRITE_MS) extend();
    return;
  }
  if (running && now - last.from_ms < PRICE_WRITE_MS) return; // a jittering sensor adds no row
  if (running) extend();
  db.prepare('INSERT OR REPLACE INTO power_price_log (from_ms, until_ms, price) VALUES (?, ?, ?)').run(now, now, price);
}

/** Store of the sensor prices: rows { from_ms, until_ms, price }. @param {import('../core/types.js').Db} db */
function priceLog(db) {
  /** Newest row starting at or before ms. */
  const rowAt = (/** @type {number} */ ms) => /** @type {PriceRow|undefined} */ (db.prepare('SELECT from_ms, until_ms, price FROM power_price_log'
    + ' WHERE from_ms <= ? ORDER BY from_ms DESC LIMIT 1').get(ms));
  return {
    rowAt,
    /** Sensor prices in [from, to], null when nothing recent enough is known. @param {number} from @param {number} to */
    reader(/** @type {number} */ from, /** @type {number} */ to) {
      const rows = db.prepare('SELECT from_ms, until_ms, price FROM power_price_log WHERE from_ms <= ? AND until_ms >= ? ORDER BY from_ms')
        .all(to, from - PRICE_MAX_AGE_MS);
      const list = /** @type {PriceRow[]} */ (/** @type {unknown} */ (rows));
      return (/** @type {number} */ ms) => { const row = rowBefore(list, ms); return row && ms - row.until_ms <= PRICE_MAX_AGE_MS ? row.price : null; };
    },
    write: (/** @type {number} */ now, /** @type {number} */ price) => writePrice(db, rowAt(now), now, price),
    /** Changes when rows before ms change (restore). @param {number} ms @returns {string} */
    signature: (/** @type {number} */ ms) => JSON.stringify(db.prepare('SELECT COUNT(*) AS n, TOTAL(price) AS s FROM power_price_log WHERE from_ms < ?').get(ms)),
  };
}

/** Read the price sensor. @param {Record<string, any>} settings @param {string} [entity] @returns {Promise<{price: number, name: string}>} */
export async function readPriceSensor(settings, entity = String(settings.ha_price_entity || '')) {
  const ha = haConnection(settings);
  if (!ha.url || !ha.token || !entity) throw new Error('Adresse, Zugangsschlüssel und Sensor eintragen');
  if (!ENTITY_RE.test(entity)) throw new Error('Sensor: zum Beispiel sensor.strompreis (Entitäts-ID aus Home Assistant)');
  const response = await fetch(`${ha.url}/api/states/${encodeURIComponent(entity)}`,
    { headers: { Authorization: `Bearer ${ha.token}` }, signal: AbortSignal.timeout(HA_TIMEOUT_MS), redirect: 'error' });
  if (response.status === 401) throw new Error('Home Assistant: Zugangsschlüssel ungültig');
  if (response.status === 404) throw new Error(`Sensor „${entity}“ gibt es in Home Assistant nicht`);
  if (!response.ok) throw new Error(`Home Assistant antwortet mit ${response.status}`);
  const state = /** @type {any} */ (await jsonExplained('Home Assistant', response));
  return { price: sensorPrice(state), name: state.attributes?.friendly_name || entity };
}

/** Mode, base price and windows as set now. @param {Record<string, any>} settings @returns {{ mode: string, base: number, windows: object[] }} */
function tariffOf(settings) {
  const mode = MODES.includes(settings.power_price_mode) ? settings.power_price_mode : 'single';
  return { mode, base: Number(settings.power_price) || 0, windows: Array.isArray(settings.power_windows) ? settings.power_windows : [] };
}

/** Price functions of the current settings. @param {() => Record<string, any>} getSettings @param {ReturnType<typeof priceLog>|null} log */
function tariffPrices(getSettings, log) {
  /** Price function for instants in [from, to], null in the mode "one price". @returns {((ms: number) => number)|null} */
  function pricer(from = 0, to = Date.now()) {
    const { mode, base, windows } = tariffOf(getSettings());
    if (mode === 'time') return windowPricer(windows, base);
    if (mode !== 'ha' || !log) return null;
    const read = log.reader(from, to);
    return (ms) => read(ms) ?? base;
  }
  /** Average price over a span, null in the mode "one price". @returns {number|null} */
  const average = (/** @type {number} */ from, /** @type {number} */ to) => {
    const at = to > from ? pricer(from, to) : null;
    return at ? averageOf(at, from, to) : null;
  };
  /** Price of one stored hour ("YYYY-MM-DDTHH", UTC) up to now, with one pricer for all hours. @returns {number} */
  const hourPrice = (/** @type {(ms: number) => number} */ at, /** @type {string} */ hour) => {
    const start = Date.parse(`${hour}:00:00Z`);
    return averageOf(at, start, Math.max(start + MS_PER_MINUTE, Math.min(start + MS_PER_HOUR, Date.now())));
  };
  return { pricer, average, hourPrice };
}

/**
 * The tariff of the settings.
 * @param {{ getSettings: () => Record<string, any>, db?: import('../core/types.js').Db, explain: (e: any) => string }} deps explain = message for a network error
 */
export function createTariff({ getSettings, db, explain }) {
  const log = db ? priceLog(db) : null;
  const prices = tariffPrices(getSettings, log);
  /** Mode, base price and windows as set now. */
  const config = () => tariffOf(getSettings());
  let error = /** @type {string|null} */ (null);
  /** Measured steps first, else the job's time; null = base or one price. @param {any} job @param {number} [durationS] @returns {number|null} */
  function jobPrice(job, durationS) {
    if (!job || config().mode === 'single') return null;
    if (job.priced_wh > 0) return job.price_wh / job.priced_wh;
    const span = jobSpan(job, durationS);
    return span ? prices.average(...span) : null;
  }
  /** Read the sensor and keep its price (mode "ha" only). @returns {Promise<void>} */
  async function poll() {
    if (config().mode !== 'ha' || !log) { error = null; return; }
    try {
      log.write(Date.now(), (await readPriceSensor(getSettings())).price);
      error = null;
    } catch (e) { error = explain(e); }
  }
  /** What counts now and why, for the settings and the electricity page. @returns {object} */
  function status() {
    const { mode, base } = config(), now = Date.now();
    const sensor = mode === 'ha' && log ? log.reader(now, now)(now) : null;
    const row = mode === 'ha' && log ? log.rowAt(now) : null;
    const fallback = mode === 'time' ? 'window' : 'base';
    const source = sensor === null ? fallback : error ? 'stale' : 'sensor';
    return { mode, base, price_now: prices.pricer(now, now)?.(now) ?? base, source, error, age_min: row ? Math.round((now - row.until_ms) / MS_PER_MINUTE) : null };
  }
  /** Sentence for estimates made in advance, null in the mode "one price". @returns {string|null} */
  const aheadNote = () => (config().mode === 'single' ? null : `Strom rechnet diese Vorschau mit dem Grundpreis von ${priceText(config().base)}.`);
  /** Changes when the pricing of past hours changes, null with "one price". @param {number} before ms @returns {string|null} */
  const signature = (before) => {
    const { mode, base, windows } = config();
    return mode === 'single' ? null : JSON.stringify([mode, base, windows, mode === 'ha' && log ? log.signature(before) : '']);
  };
  /** Test button: read the sensor once, without saving. @param {unknown} entity @returns {Promise<object>} */
  async function test(entity) {
    try {
      return { ok: true, ...(await readPriceSensor(getSettings(), String(entity || '').trim() || undefined)) };
    } catch (e) { return { ok: false, error: explain(e) }; }
  }
  return { ...prices, mode: () => config().mode, jobPrice, poll, status, test, aheadNote, signature };
}
