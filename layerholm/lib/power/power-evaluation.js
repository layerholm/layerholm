// Evaluation for the power page: consumption per local day (printing, idle, AMS) and per month with costs, meter readings
// per outlet, sums of the prints. Closed days stay summed in memory - see closedPowerSums.
import { ageMs, monoMs } from '../util/clock.js';
import { multiCh, relayName } from './powersrc.js';
import { today, TZ } from '../util/util.js';
import { MS_PER_DAY as DAY_MS } from '../util/time-units.js';
import { multicolorNameNow } from '../core/terms.js';

/** selectable number of days on the power page */
const POWER_STATS_DAYS = { min: 7, max: 92, default: 30 };
// Keep the evaluation for one minute: the page asks several times when switching the days, and the hourly values change
// only slightly every 15 s anyway
const POWER_STATS_CACHE_MS = 60000;
/** Outlets that have not reported for longer are shown without current power */
const OUTLET_FRESH_MS = 60000;
/** Days before the day before yesterday (UTC) count as closed */
const POWER_CLOSED_DAYS = 2;
/** last hour of a day */
const LAST_HOUR = 23;

/** @typedef {{ print: number, idle: number, ams: number, eur: number, grid: number }} PowerSum Wh per kind and costs */
/** @typedef {{ print: number, idle: number, ams: number, grid: number, whp: number, gc: number, eur: number }} RawPowerSum eur only with a tariff */

/** Empty sum for the power evaluation (print, idle, AMS, costs). @returns {PowerSum} */
const blankPowerSum = () => ({ print: 0, idle: 0, ams: 0, eur: 0, grid: 0 });
// Raw sums per local day: whp = positive Wh, gc = grid share of it (for the euros, see mergePowerSum)
/** Empty sum of the raw values for the power evaluation. @returns {RawPowerSum} */
const blankRawSum = () => ({ print: 0, idle: 0, ams: 0, grid: 0, whp: 0, gc: 0, eur: 0 });

/**
 * Binary search: first UTC hour of the day that no longer belongs to the local day firstDay.
 * @param {string} utcDay "YYYY-MM-DD"
 * @param {string} firstDay local day at 0:00 UTC
 * @param {(day: string, hour: number) => string} formatHour local day of a UTC hour
 * @returns {number}
 */
function firstHourOfNextDay(utcDay, firstDay, formatHour) {
  let lo = 0, hi = LAST_HOUR;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (formatHour(utcDay, mid) === firstDay) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/**
 * Converter hour (UTC, "2026-11-24T13") → day in local time. One formatter for all rows + a memo per UTC day
 * (toLocaleDateString per row took seconds with years of values). If 0:00 and 23:00 UTC fall on the same local day,
 * that applies to all hours; otherwise the hour is searched from which the next local day begins.
 * @param {string} timeZone
 * @returns {(hour: string) => string}
 */
function localDayConverter(timeZone) {
  const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone });
  const formatHour = (d, h) => dayFormat.format(new Date(`${d}T${String(h).padStart(2, '0')}:00:00Z`));
    const dayInfo = new Map(); // UTC day → { a: local day before the change, b: after, cut: first hour with b }
  /**
   * Day change within a UTC day.
   * @param {string} d UTC day
   * @returns {{ a: string, b: string, cut: number }}
   */
  const dayChange = (d) => {
    const a = formatHour(d, 0), b = formatHour(d, LAST_HOUR);
    return { a, b, cut: a === b ? LAST_HOUR + 1 : firstHourOfNextDay(d, a, formatHour) };
  };
  return (hour) => {
    const d = hour.slice(0, 10), h = Number(hour.slice(11, 13));
    if (!dayInfo.has(d)) dayInfo.set(d, dayChange(d));
    const x = dayInfo.get(d);
    return h < x.cut ? x.a : x.b;
  };
}

/**
 * Add one hourly row (printer or AMS) to the local day.
 * @param {Map<string, RawPowerSum>} bucket
 * @param {string} key local day
 * @param {Record<string, any>} row row from powerSumsByDay
 * @returns {void}
 */
function addRawRow(bucket, key, row) {
  if (!bucket.has(key)) bucket.set(key, blankRawSum());
  const x = /** @type {RawPowerSum} */ (bucket.get(key));
  if (row.g === 'ams') x.ams += row.wh; else { x.print += row.pw; x.idle += row.wh - row.pw; }
  x.grid += row.grid; x.whp += row.whp; x.gc += row.gc; x.eur += row.eur ?? 0;
}

/**
 * Merge the raw sum of a day into a bucket (day or month) and compute the costs. The costs per day from the daily
 * sums are the same as the sum of the costs per hour: pv.coster is in Wh and grid share linear
 * (grid × price + rest × feed-in tariff, or all × price). With "one price" the euros are always at the current price; with a
 * tariff (by time or from Home Assistant) every hour was priced at its own time already (timed, see powerSumsByDay).
 * @param {Map<string, PowerSum>} bucket
 * @param {string} key
 * @param {RawPowerSum} x
 * @param {(wh: number, grid?: number|null) => number} costOf
 * @param {boolean} [timed]
 * @returns {void}
 */
function mergePowerSum(bucket, key, x, costOf, timed) {
  if (!bucket.has(key)) bucket.set(key, blankPowerSum());
  const y = /** @type {PowerSum} */ (bucket.get(key));
  y.print += x.print; y.idle += x.idle; y.ams += x.ams; y.grid += x.grid; y.eur += timed ? x.eur : costOf(x.whp, x.gc);
}

/** Names of the roles without printer or unit */
const OTHER_OUTLET_ROLES = new Map([['other', 'Anderes Gerät'], ['dryer', 'Filamenttrockner']]);

/** The last n local days (also without values). @param {number} days @param {Map<string, PowerSum>} byDay @returns {object[]} */
function lastDays(days, byDay) {
  const todayYmd = today();
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.parse(`${todayYmd}T12:00:00Z`) - i * DAY_MS).toISOString().slice(0, 10);
    daily.push({ date: d, ...(byDay.get(d) || blankPowerSum()) });
  }
  return daily;
}

/** Euros of one stored hour at its own price, null with "one price". @param {any} pv @returns {((row: Record<string, any>) => number)|null} */
function hourEurosOf(pv) {
  const at = pv.tariff?.pricer();
  if (!at) return null;
  const costOf = pv.coster();
  return (row) => costOf(row.whp, row.gc, pv.tariff.hourPrice(at, row.hour));
}

/** Evaluation of the power page. @param {import('./power.js').PowerContext} ctx @returns {{ cachedPowerStats: (url: URL) => object }} */
export function createPowerEvaluation({ db, getSettings, getRow, pv, getAms, pidOfRole, runtimes, outlets, powerConfig }) {
  /** days → { at, v } */
  const powerStatsCache = new Map();
  /** @type {{ sig: string, cutoff: string, byDay: Map<string, RawPowerSum>, first: string|null } | null} */
  let closedPower = null;

  /** Display name per power role (printer name only with several printers, AMS name, label for another device ...). @returns {(role: string) => string} */
  function powerRoleLabeler() {
    const units = new Map(getAms().map((u) => [`ams:${u.id}`, u.name]));
    const multi = runtimes.size > 1 || db.prepare("SELECT COUNT(*) AS n FROM printers WHERE active = 1 AND COALESCE(ip, '') <> ''").get().n > 1;
    const printerName = (role) => { const pid = pidOfRole(role); const p = pid ? getRow('printers', pid) : null; return multi && p ? `Drucker ${p.name}` : 'Drucker'; };
    return (role) => (/^printer(:\w+)?$/.test(role) ? printerName(role) : units.get(role)
      || OTHER_OUTLET_ROLES.get(role) || (role ? multicolorNameNow() : 'nicht zugeordnet'));
  }

  /**
   * Sum up hourly values from power_log per local day (only one time span).
   * Summarize per hour in the database (printer outlets together, AMS together) - instead of fetching tens of thousands of
   * single values into JavaScript. gc = grid share per value limited to 0 ... wh (as pv.cost does per value), whp = only positive wh.
   * @param {(hour: string) => string} localDay
   * @param {string} range SQL condition on hour (fixed text: 'hour < ?' or 'hour >= ?')
   * @param {string} bound hour "YYYY-MM-DDTHH" (UTC)
   * @returns {{ byDay: Map<string, RawPowerSum>, first: string|null }}
   */
  function powerSumsByDay(localDay, range, bound) {
    const rows = db.prepare(`SELECT hour, CASE WHEN role LIKE 'ams:%' THEN 'ams' ELSE 'printer' END AS g,
        SUM(wh) AS wh, SUM(printing_wh) AS pw, SUM(COALESCE(grid_wh, wh)) AS grid,
        SUM(CASE WHEN wh > 0 THEN wh ELSE 0 END) AS whp, SUM(CASE WHEN wh > 0 THEN MAX(0, MIN(wh, COALESCE(grid_wh, wh))) ELSE 0 END) AS gc
      FROM power_log WHERE (role = 'printer' OR role GLOB 'printer:*' OR role LIKE 'ams:%') AND ${range} GROUP BY hour, g ORDER BY hour`);
    const byDay = new Map();
    let first = null;
    const euros = hourEurosOf(pv);
    for (const row of rows.iterate(bound)) {
      if (!first) first = row.hour;
      if (euros) row.eur = euros(row);
      addRawRow(byDay, localDay(row.hour), row);
    }
    return { byDay, first };
  }

  /**
   * State of the old hours: counter power_log_rev (a trigger counts up when something changes in old hours -
   * addition from the assistant, outlet moved, restore, sample data; see lib/db/schema.js) and row count.
   * @param {string} cutoff
   * @returns {string|null} null = not checkable (then do not remember)
   */
  function closedPowerSignature(cutoff) {
    try {
      const rev = db.prepare('SELECT rev FROM power_log_rev WHERE id = 1').get();
      const n = db.prepare('SELECT COUNT(*) AS n FROM power_log WHERE hour < ?').get(cutoff).n;
      return rev ? `${rev.rev}|${n}|${pv.tariff?.signature(Date.parse(`${cutoff}:00:00Z`)) ?? ''}` : null;
    } catch { return null; } // older database without trigger table (tests) - sum anew every time
  }

  /**
   * Sums of the closed days. Summing all hours since the start on every request would get slower and slower over
   * the years - so they stay remembered until the state of the old hours changes.
   * @param {(hour: string) => string} localDay
   * @param {string} cutoff
   * @returns {{ byDay: Map<string, RawPowerSum>, first: string|null }}
   */
  function closedPowerSums(localDay, cutoff) {
    const sig = closedPowerSignature(cutoff);
    if (sig && closedPower && closedPower.sig === sig && closedPower.cutoff === cutoff) return closedPower;
    const sums = powerSumsByDay(localDay, 'hour < ?', cutoff);
    closedPower = sig ? { sig, cutoff, ...sums } : null;
    return sums;
  }

  /**
   * Sum up hourly values per local day and month; first = earliest hour in the history.
   * @param {(hour: string) => string} localDay
   * @returns {{ byDay: Map<string, PowerSum>, byMonth: Map<string, PowerSum>, first: string|null }}
   */
  function sumPowerLog(localDay) {
    const cutoff = `${new Date(Date.now() - POWER_CLOSED_DAYS * DAY_MS).toISOString().slice(0, 10)}T00`;
    const closed = closedPowerSums(localDay, cutoff);
    const recent = powerSumsByDay(localDay, 'hour >= ?', cutoff);
    const costOf = pv.coster(), timed = !!pv.tariff && pv.tariff.mode() !== 'single'; // read power price/PV once, not per day
    const byDay = new Map(), byMonth = new Map();
    for (const part of [closed.byDay, recent.byDay]) {
      for (const [day, x] of part) { mergePowerSum(byDay, day, x, costOf, timed); mergePowerSum(byMonth, day.slice(0, 7), x, costOf, timed); }
    }
    return { byDay, byMonth, first: closed.first || recent.first };
  }

  /**
   * Meter reading and power of an assigned outlet.
   * @param {[string, string]} entry [outlet, assignment]
   * @param {(role: string) => string} label
   * @returns {object}
   */
  function meterOf([key, role], label) {
    const o = outlets.get(key) || null;
    const measured = !o || o.w !== null; // switch only: no meter reading, not even an old one
    const m = measured ? db.prepare('SELECT wh FROM power_meter WHERE key = ?').get(key) : null;
    const wh = o && Number.isFinite(o.wh) ? o.wh : m ? m.wh : null;
    const [ip, ch] = key.split('#');
    const where = multiCh(ip) ? `${ip} · Dose ${Number(ch) + 1}` : relayName(ip, ch, outlets);
    return { key, role, label: label(role), where, wh, measured, w: o && ageMs(o.ts, o.mono) < OUTLET_FRESH_MS ? o.w : null };
  }

  /**
   * Meter readings since connection per assigned outlet; printer outlets first.
   * @param {Record<string, string>} map
   * @param {(role: string) => string} label
   * @returns {object[]}
   */
  function powerMeters(map, label) {
    /** Sort order: printer outlets first, otherwise by name. @param {any} a @param {any} b @returns {number} */
    const printersFirst = (a, b) => {
      const pa = a.role.startsWith('printer'), pb = b.role.startsWith('printer');
      return pa !== pb ? (pa ? -1 : 1) : a.label.localeCompare(b.label);
    };
    return Object.entries(map).filter(([, role]) => role !== 'other').map((entry) => meterOf(entry, label)).sort(printersFirst);
  }

  /** Evaluation for n days. @param {number} [days] @returns {object} */
  function powerStats(days = POWER_STATS_DAYS.default) {
    const { map } = powerConfig();
    const price = Number(getSettings().power_price || 0);
    const label = powerRoleLabeler();
    const localDay = localDayConverter(TZ);
    const { byDay, byMonth, first } = sumPowerLog(localDay);
    const daily = lastDays(days, byDay);
    const monthly = [...byMonth].map(([month, x]) => ({ month, ...x })).sort((a, b) => b.month.localeCompare(a.month));
    const meters = powerMeters(map, label);
    const prints = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(energy_wh), 0) AS wh, COALESCE(SUM(cost_power), 0) AS eur FROM prints WHERE energy_wh > 0').get();
    const tariff = !pv.tariff || pv.tariff.mode() === 'single' ? null : pv.tariff.status();
    const feed = pv.enabled() ? { feed_in: Number(getSettings().feed_in_price) || 0 } : null;
    return { price, tariff, pv: feed, since: first ? localDay(first) : null, daily, monthly, meters, prints };
  }

  /** Evaluation for ?days= (7 ... 92), remembered for one minute. @param {URL} url @returns {object} */
  function cachedPowerStats(url) {
    const days = Math.max(POWER_STATS_DAYS.min, Math.min(POWER_STATS_DAYS.max, Number(url.searchParams.get('days')) || POWER_STATS_DAYS.default));
    const cached = powerStatsCache.get(days);
    if (!cached || monoMs() - cached.at > POWER_STATS_CACHE_MS) powerStatsCache.set(days, { at: monoMs(), v: powerStats(days) });
    return powerStatsCache.get(days).v;
  }

  return { cachedPowerStats };
}
