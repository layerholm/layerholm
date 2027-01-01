// Print statistics: overview of the last months, gallery of finished prints, history and print profile per model,
// statistics per printer (cost per hour, failed prints, utilization, print time versus slicer) and per type.
//   GET printplus/overview       ?period=<key, see lib/util/period.js> (default 6m): per month, day or year
//                                hours, kg, cost, prints; plus open projects and queue
//   GET printplus/gallery        prints with a photo from the end of the print
//   GET printplus/models         per print name: how often, success, grams, cost, last, spools; plus remembered print profile
//                                (?limit=&offset=&q= paged: { items, total, offset, limit })
//   PUT printplus/profile        { name, sort, plate, nozzle_temp, bed_temp, notes } - remember the print profile per model
//   GET printplus/stats          per printer and per type
import { round2, round3, median, today } from '../util/util.js';
import { withProfit } from './printer-profit.js';
import { compareFigures } from '../billing/period-compare.js';
import { pageParams, pageOf, queryMatcher } from '../http/routes-helper.js';
import { periodOutRequest, periodBarsCondition } from '../util/period.js';
import { failedSql, markedSql, openOutcomeSql, ratedSql, succeededSql } from '../db/open-print.js';
import { spoolFacts } from '../inventory/spool-facts.js';
import { cutText } from '../../shared/cut-text.js';

const HISTORY_PER_MODEL = 10;
const GALLERY_LIMIT = 500;
// Print time versus slicer: ratios outside 0.5...2.5 are outliers; factor only from 3 prints
const RATIO_MIN = 0.5, RATIO_MAX = 2.5, RATIO_MIN_COUNT = 3;
const RATIO_SAMPLE = 60;            // so many of the latest successful prints go into the time factor
const FACTOR_PRECISION = 1000;      // round the time factor to 3 decimal places
const SORT_STATS_LIMIT = 15;
const SECONDS_PER_HOUR = 3600;
const GRAMS_PER_KG = 1000;
const UTILIZATION_DAYS = 30, HOURS_PER_DAY = 24; // utilization of the last 30 days
/** Failed share per type (from 2 rated prints); open outcomes are counted apart. */
const SORT_FAILS_SQL = `SELECT s.manufacturer, s.material, COALESCE(s.color, '') AS color, COUNT(DISTINCT CASE WHEN ${ratedSql('p')} THEN p.id END) AS n,
    COUNT(DISTINCT CASE WHEN ${openOutcomeSql('p')} THEN p.id END) AS unrated, COUNT(DISTINCT CASE WHEN ${failedSql('p')} THEN p.id END) AS bad,
    COALESCE(SUM(CASE WHEN ${ratedSql('p')} THEN pi.grams * COALESCE(p.waste_pct, 100 * (p.success = 0)) / 100.0 END), 0) AS bad_g
  FROM print_items pi JOIN prints p ON p.id = pi.print_id JOIN spool_facts s ON s.id = pi.spool_id GROUP BY 1, 2, 3
  HAVING n >= 2 ORDER BY (bad * 1.0 / n) DESC, n DESC LIMIT ${SORT_STATS_LIMIT}`;
const PROFILE_TEXT_MAX = 200;       // characters per field in the print profile
const PROFILE_TEMP_MAX = 40;        // ... for temperature values
const PROFILE_NOTES_MAX = 1000;     // ... for notes

/**
 * Mean of a value over a list (an empty list gives NaN, callers check beforehand).
 * @template T
 * @param {T[]} list
 * @param {(item: T) => number} value
 * @returns {number}
 */
const average = (list, value) => list.reduce((sum, item) => sum + value(item), 0) / list.length;

/**
 * Sums per bar of the period (month, day or year), including empty bars (oldest first).
 * @param {import('../core/types.js').Db} db
 * @param {number|null} printerId only this printer; null = all
 * @param {import('../util/period.js').Period} period
 * @returns {{ month: string, prints: number, hours: number, kg: number, cost: number, failed: number }[] & { total?: { hours: number, kg: number, cost: number } }}
 *   bars (month = bar key); total = unrounded sums, rounded only at the end (the tiles added up rounded bars, F9-06)
 */
function monthRows(db, printerId, period) {
  const printerFilter = printerId ? ' AND printer_id = ?' : '';
  const range = periodBarsCondition(period, 'date');
  const sums = new Map(db.prepare(`SELECT substr(date, 1, ${period.dateChars}) AS m, COUNT(*) AS n, COALESCE(SUM(duration_s), 0) AS s,
      COALESCE(SUM(grams), 0) AS g, COALESCE(SUM(cost_total), 0) AS cost, COALESCE(SUM(${failedSql('prints')}), 0) AS bad
    FROM prints WHERE ${range.sql}${printerFilter} GROUP BY 1`)
    .all(...range.args, ...(printerId ? [printerId] : [])).map((row) => [row.m, row]));
  /** @type {any} */
  const rows = period.buckets.map((key) => {
    const row = sums.get(key) || { n: 0, s: 0, g: 0, cost: 0, bad: 0 };
    return { month: key, prints: row.n, hours: round2(row.s / SECONDS_PER_HOUR), kg: round3(row.g / GRAMS_PER_KG), cost: round2(row.cost), failed: row.bad };
  });
  /** Unrounded sum of a column over all bars. @param {'s'|'g'|'cost'} k @returns {number} */
  const raw = (k) => period.buckets.reduce((t, key) => t + Number((sums.get(key) || {})[k] || 0), 0);
  rows.total = { hours: round2(raw('s') / SECONDS_PER_HOUR), kg: round3(raw('g') / GRAMS_PER_KG), cost: round2(raw('cost')) };
  return rows;
}

/** How many of a model's prints are still unrated or marked. @param {any[]} prints */
const outcomeCounts = (prints) => ({ unrated: prints.filter((p) => p.unrated).length, marked: prints.filter((p) => p.mark && !p.unrated).length });
/** Failed, unrated and marked prints among the rows of a query over prints. */
const OUTCOME_SUMS_SQL = `COALESCE(SUM(${failedSql('prints')}), 0) AS bad, COALESCE(SUM(${openOutcomeSql('prints')}), 0) AS unrated,
  COALESCE(SUM(${markedSql('prints')}), 0) AS marked`;

/**
 * Print statistics.
 * @param {Record<string, any>} deps  { db, HttpError, send, readBody, spoolLabel, getSettings }
 * @returns {Record<string, any>} routes and helpers (see the return at the end)
 */
export function createPrintStatistics({ db, HttpError, send, readBody, spoolLabel, getSettings = () => ({}) }) {
  db.exec(`CREATE TABLE IF NOT EXISTS model_profiles (name TEXT PRIMARY KEY COLLATE NOCASE, sort TEXT, plate TEXT, nozzle_temp TEXT, bed_temp TEXT, notes TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  /**
   * Overview of a period; printerId: only prints of this printer (selection with several printers); without = all together.
   * @param {number|null} printerId
   * @param {import('../util/period.js').Period} period
   * @returns {object} bars, period, open projects, queue, spools in stock
   */
  function overview(printerId, period) {
    const months = monthRows(db, printerId, period), compare = compareFigures(db, period, today(), printerId);
    let openProjects = 0, queue = 0, queueHours = 0;
    try { openProjects = db.prepare('SELECT COUNT(*) AS n FROM projects WHERE closed = 0').get().n; } catch { /* older database without projects, then 0 */ }
    try {
      const queueRow = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(duration_s * COALESCE(qty, 1)), 0) AS s FROM planned_prints WHERE COALESCE(done, 0) = 0').get();
      queue = queueRow.n; queueHours = round2(queueRow.s / SECONDS_PER_HOUR);
    } catch { /* older database without queue, then 0 */ }
    const stock = db.prepare("SELECT COUNT(*) AS n FROM spools WHERE status <> 'empty' AND COALESCE(is_sample, 0) = 0").get().n;
    return { months, total: months.total, period, compare, open_projects: openProjects, queue, queue_hours: queueHours, spools: stock };
  }
  /**
   * Prints with a photo from the end of the print, newest first (at most GALLERY_LIMIT).
   * @returns {any[]} prints with project and main material
   */
  function gallery() {
    spoolFacts(db);
    return db.prepare(`SELECT p.id, p.name, p.date, p.success, p.flawed, p.mark, ${openOutcomeSql('p')} AS unrated, p.grams, pr.name AS project,
        (SELECT s.material FROM print_items pi JOIN spool_facts s ON s.id = pi.spool_id WHERE pi.print_id = p.id ORDER BY pi.grams DESC LIMIT 1) AS material
      FROM prints p LEFT JOIN projects pr ON pr.id = p.project_id WHERE COALESCE(p.photo, '') <> '' ORDER BY p.date DESC, p.id DESC LIMIT ${GALLERY_LIMIT}`).all();
  }

  /**
   * Group prints by name (case-insensitive); the order of the prints stays (newest first).
   * @param {any[]} rows prints
   * @returns {{ name: string, prints: any[], ok: number }[]} per name the prints and number of successful ones
   */
  function printsByName(rows) {
    const byName = new Map();
    for (const row of rows) {
      const key = String(row.name || '').trim().toLowerCase();
      if (!key) continue;
      if (!byName.has(key)) byName.set(key, { name: row.name, prints: [], ok: 0 });
      const entry = byName.get(key);
      entry.prints.push(row);
      if (row.success && !row.unrated && !row.mark) entry.ok++;
    }
    return [...byName.values()];
  }
  /**
   * Summary of a model: average of the successful prints (if there are none, of all), history and profile.
   * @param {{ name: string, prints: any[], ok: number }} entry prints of one name
   * @param {Map<string, any>} profiles remembered print profiles per name (lowercase)
   * @returns {object} summary
   */
  function modelSummary(entry, profiles) {
    const last = entry.prints[0];
    const good = entry.prints.filter((p) => p.success), seen = good.find((p) => !p.unrated);
    const base = good.length ? good : entry.prints;
    return {
      name: entry.name, times: entry.prints.length, ...outcomeCounts(entry.prints), ok: entry.ok, last: last.date, last_id: last.id,
      grams: round2(average(base, (p) => p.grams)), cost: round2(average(base, (p) => p.cost_total)),
      hours: round2(average(base, (p) => p.duration_s) / SECONDS_PER_HOUR),
      last_ok: seen ? { date: seen.date, plate: seen.plate, spools: seen.spools } : null,
      history: entry.prints.slice(0, HISTORY_PER_MODEL).map((p) => ({
        id: p.id, date: p.date, success: p.success, unrated: p.unrated, mark: p.mark, grams: p.grams, cost: p.cost_total, spools: p.spools, plate: p.plate,
      })),
      profile: profiles.get(entry.name.toLowerCase()) || null,
    };
  }
  /**
   * Models (per print name), most recently printed first. With page only one page, searched by name (q);
   * history and profile are then compiled only for the models of the page.
   * @param {{ limit: number, offset: number, q: string }|null} [page] null = all models as a simple list
   * @returns {object[] | { items: object[], total: number, offset: number, limit: number }}
   */
  function models(page = null) {
    const rows = db.prepare(`SELECT p.id, p.name, p.date, p.success, p.mark, ${openOutcomeSql('p')} AS unrated, p.grams, p.cost_total, p.duration_s, p.plate_id, pl.name AS plate,
        (SELECT group_concat(DISTINCT COALESCE(pi.label, '')) FROM print_items pi WHERE pi.print_id = p.id) AS spools
      FROM prints p LEFT JOIN plates pl ON pl.id = p.plate_id ORDER BY p.date DESC, p.id DESC`).all();
    const profiles = new Map(db.prepare('SELECT * FROM model_profiles').all().map((p) => [p.name.toLowerCase(), p]));
    const entries = printsByName(rows).sort((a, b) => String(b.prints[0].date ?? '').localeCompare(String(a.prints[0].date ?? '')));
    /** Summary of a model including profiles. @param {any} entry @returns {object} */
    const summary = (entry) => modelSummary(entry, profiles);
    if (!page) return entries.map(summary);
    const match = queryMatcher(page.q);
    const found = pageOf(entries.filter((entry) => match(entry.name)), page);
    return { ...found, items: found.items.map(summary) };
  }

  /**
   * Save the print profile of a model (create or replace).
   * @param {Record<string, any>} body { name, sort, plate, nozzle_temp, bed_temp, notes }
   * @returns {any} saved profile
   */
  function saveProfile(body) {
    const name = String(body.name || '').trim(); if (!name) throw new HttpError(400, 'Name fehlt');
    /**
     * Shorten a field, empty -> null.
     * @param {any} value input
     * @param {number} [maxChars] maximum length
     * @returns {string|null}
     */
    const clean = (value, maxChars = PROFILE_TEXT_MAX) => (cutText(String(value ?? '').trim(), maxChars) || null);
    const given = { ...db.prepare('SELECT * FROM model_profiles WHERE name = ?').get(name), ...body }; // what was not sent stays
    db.prepare(`INSERT INTO model_profiles (name, sort, plate, nozzle_temp, bed_temp, notes, updated_at) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(name) DO UPDATE SET sort = excluded.sort, plate = excluded.plate, nozzle_temp = excluded.nozzle_temp,
        bed_temp = excluded.bed_temp, notes = excluded.notes, updated_at = CURRENT_TIMESTAMP`)
      .run(name, clean(given.sort), clean(given.plate), clean(given.nozzle_temp, PROFILE_TEMP_MAX), clean(given.bed_temp, PROFILE_TEMP_MAX),
        clean(given.notes, PROFILE_NOTES_MAX));
    return db.prepare('SELECT * FROM model_profiles WHERE name = ?').get(name);
  }

  /**
   * Key figures of a printer: prints, hours, kg, cost per hour/kg, failure rate, utilization, time factor, wear.
   * @param {any} printer row from printers
   * @returns {object} key figures
   */
  function printerStats(printer) {
    const totals = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(duration_s), 0) AS s, COALESCE(SUM(cost_total), 0) AS cost, COALESCE(SUM(grams), 0) AS g,
        ${OUTCOME_SUMS_SQL} FROM prints WHERE printer_id = ?`).get(printer.id);
    const hours30 = db.prepare("SELECT COALESCE(SUM(duration_s), 0) AS s FROM prints WHERE printer_id = ? AND date >= date('now', local_offset(), '-30 days')")
      .get(printer.id).s / SECONDS_PER_HOUR;
    const ratios = db.prepare(`SELECT duration_s, planned_s FROM prints
        WHERE printer_id = ? AND planned_s > 0 AND duration_s > 0 AND ${succeededSql('prints')} ORDER BY id DESC LIMIT ${RATIO_SAMPLE}`).all(printer.id)
      .map((x) => x.duration_s / x.planned_s).filter((x) => x > RATIO_MIN && x < RATIO_MAX);
    const factor = ratios.length >= RATIO_MIN_COUNT ? median(ratios) : null;
    const hours = totals.s / SECONDS_PER_HOUR;
    return { id: printer.id, name: printer.name, active: printer.active, prints: totals.n, hours: round2(hours), kg: round3(totals.g / GRAMS_PER_KG),
      cost_per_h: totals.s ? round2(totals.cost / hours) : null, cost_per_kg: totals.g ? round2(totals.cost / (totals.g / GRAMS_PER_KG)) : null,
      unrated: totals.unrated, fail_pct: totals.n > totals.unrated + totals.marked ? Math.round((totals.bad / (totals.n - totals.unrated - totals.marked)) * 100) : null,
      util_30d_pct: Math.round((hours30 / (UTILIZATION_DAYS * HOURS_PER_DAY)) * 100),
      time_factor: factor ? Math.round(factor * FACTOR_PRECISION) / FACTOR_PRECISION : null, time_n: ratios.length,
      wear_pct: printer.lifetime_hours > 0 ? Math.round((hours / printer.lifetime_hours) * 100) : null };
  }
  /**
   * Types with the most failed prints (at least 2 prints), at most SORT_STATS_LIMIT.
   * @returns {{ label: string, prints: number, unrated: number, failed: number, fail_pct: number, failed_g: number }[]} types
   */
  function sortStats() {
    spoolFacts(db);
    return db.prepare(SORT_FAILS_SQL).all()
      .map((x) => ({ label: spoolLabel(x), prints: x.n, unrated: x.unrated, failed: x.bad, fail_pct: Math.round((x.bad / x.n) * 100), failed_g: Math.round(x.bad_g) }));
  }
  /**
   * Statistics per printer and per type.
   * @returns {{ printers: object[], sorts: object[] }} key figures
   */
  function statistics() {
    const printers = db.prepare('SELECT id, name, price, lifetime_hours, active FROM printers ORDER BY id').all();
    return { ...withProfit(db, getSettings(), printers.map(printerStats)), sorts: sortStats() };
  }

  /**
   * Routes under /api/printplus/....
   * @param {string} action path part after printplus/
   * @param {string} method HTTP method
   * @param {URL} url request URL
   * @param {any} req request
   * @param {any} res response
   * @returns {Promise<boolean>} true = handled
   */
  async function handle(action, method, url, req, res) {
    if (method === 'GET' && action === 'overview') {
      send(res, 200, overview(Number(url.searchParams.get('printer')) || null, periodOutRequest(url, db, '6m')));
      return true;
    }
    if (method === 'GET' && action === 'gallery') { send(res, 200, gallery()); return true; }
    // without ?limit all models as a list, with ?limit (&offset, &q) one page
    if (method === 'GET' && action === 'models') { send(res, 200, models(pageParams(url.searchParams))); return true; }
    if (method === 'PUT' && action === 'profile') { send(res, 200, saveProfile(await readBody(req))); return true; }
    if (method === 'GET' && action === 'profile') { send(res, 200, profileFor(url.searchParams.get('name'))); return true; }
    if (method === 'GET' && action === 'stats') { send(res, 200, statistics()); return true; }
    return false;
  }
  /**
   * Remembered print profile for a model name.
   * @param {any} name model name
   * @returns {any} profile or null
   */
  const profileFor = (name) => db.prepare('SELECT * FROM model_profiles WHERE name = ?').get(String(name || '').trim()) || null;
  return { handle, overview, gallery, models, statistics, profileFor };
}
