// Core › evaluations: empty forecast, evaluations and year review (see lib/core/core.js).
import { groupBy, DEFAULT_SPOOL_G, round2, round3, jsonOr } from '../util/util.js';
import { USE_MIN_DAYS, usePerDay, useWindowSql } from '../inventory/use-rate.js';
import { varietyGroupKey } from '../inventory/varieties.js';
import { failedSql, markedSql, openOutcomeSql, ratedSql, succeededSql } from '../db/open-print.js';
import { consumedSql, lostSql, shortfallLine, spoolFacts } from '../inventory/spool-facts.js';
import { SECONDS_PER_HOUR, MS_PER_DAY } from '../util/time-units.js';
import { GRAMS_PER_KG, WATT_PER_KW, COST_KINDS_SQL, costKinds } from '../printing/print-costs.js';
import { periodCompute, periodCondition, periodBarsCondition } from '../util/period.js';
import { projectStock } from '../inventory/project-stock.js';
import { priceSql, vatConfig } from '../inventory/vat-price.js';
import { gramsPerVariety } from './month-review.js';

/**
 * What createEvaluations adds to the core (areas: see Core in lib/core/core.js).
 * @typedef {object} CoreEvaluations
 * @property {(far?: boolean) => Record<number, { days: number; per_week_g: number; date: string; }>} spoolForecast
 * @property {(period?: Period|null, me?: import('../core/types.js').AppUser|null) => object} insights evaluations: usage, range, prints, problems, warranties, cost rates.
 */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../util/period.js').Period} Period */
/** @typedef {import('../core/core.js').Core} Core */

/**
 * Consumption: per bar (month, day or year), by material and by colour (spool type).
 * @param {import('../core/types.js').Db} db
 * @param {Period} barPeriod period of the bars
 * @param {Period} period period of the sums (no limit for "all")
 * @returns {{months: object[], byMaterial: object[], byColor: object[]}}
 */
function insightsUsage(db, barPeriod, period) {
  const bars = periodBarsCondition(barPeriod, 'date'), range = periodCondition(period, 'u.date');
  const months = db.prepare(`SELECT substr(date,1,${barPeriod.dateChars}) AS month, ROUND(-SUM(delta_g)/1000.0, 3) AS kg FROM usage_log
    WHERE ${consumedSql(db)} AND ${bars.sql} GROUP BY month ORDER BY month`).all(...bars.args);
  const used = `FROM usage_log u JOIN spool_facts s ON s.id = u.spool_id WHERE ${consumedSql(db, 'u.')} AND ${range.sql}`;
  const byMaterial = db.prepare(`SELECT COALESCE(s.material,'–') AS material, ROUND(-SUM(u.delta_g)/1000.0, 3) AS kg,
    ROUND(SUM(-u.delta_g * COALESCE(${priceSql(vatConfig(db).net, 's.')},0) / COALESCE(NULLIF(s.weight_g,0),${DEFAULT_SPOOL_G})), 2) AS cost ${used} GROUP BY namekey(s.material)
    ORDER BY kg DESC`).all(...range.args);
  const byColor = db.prepare(`SELECT s.manufacturer, s.material, COALESCE(s.color,'') AS color, MAX(s.color_hex) AS color_hex, MAX(s.more_colors) AS more_colors,
    ROUND(-SUM(u.delta_g)/1000.0, 3) AS kg ${used} GROUP BY namekey(s.manufacturer), namekey(s.material), namekey(COALESCE(s.color,''))
    ORDER BY kg DESC LIMIT 12`).all(...range.args);
  return { months, byMaterial, byColor };
}
/**
 * What the stocktakings could not find (booked out in the period), only if there is any: spools, grams and what they had cost.
 * @param {import('../core/types.js').Db} db
 * @param {Period} period
 * @returns {{ spools: number, g: number, cost: number }|null}
 */
function insightsShortfall(db, period) {
  spoolFacts(db);
  const range = periodCondition(period, 'u.date');
  const sum = db.prepare(`SELECT COUNT(DISTINCT u.spool_id) AS spools, ROUND(-SUM(u.delta_g), 1) AS g,
    ROUND(SUM(-u.delta_g * COALESCE(${priceSql(vatConfig(db).net, 's.')},0) / COALESCE(NULLIF(s.weight_g,0),${DEFAULT_SPOOL_G})), 2) AS cost
    FROM usage_log u LEFT JOIN spool_facts s ON s.id = u.spool_id WHERE u.delta_g < 0 AND ${shortfallLine('u.')} AND ${range.sql}`).get(...range.args);
  return sum?.spools ? { spools: Number(sum.spools), g: Number(sum.g), cost: Number(sum.cost) } : null;
}
/**
 * The 8 most expensive projects by the cost of their prints (in the period).
 * @param {import('../core/types.js').Db} db
 * @param {Period|null} period only prints of this period; null = all
 * @returns {object[]}
 */
function topProjectsList(db, period, settings) {
  const range = periodCondition(period, 'p.date'), stock = projectStock(db, settings, period);
  const rows = db.prepare(`SELECT pr.id, pr.name, pr.closed, COUNT(p.id) AS prints, SUM(p.cost_total) AS cost, COALESCE(SUM(p.grams), 0) AS grams,
      COALESCE(SUM(p.duration_s), 0) AS s FROM projects pr LEFT JOIN prints p ON p.project_id = pr.id AND ${range.sql}
    GROUP BY pr.id ORDER BY pr.closed, pr.created_at DESC, pr.id DESC`).all(...range.args);
  return rows.filter((p) => p.prints || stock.get(Number(p.id))?.cost)
    .map((p) => ({ id: p.id, name: p.name, closed: p.closed, prints: p.prints, cost: round2((Number(p.cost) || 0) + (stock.get(Number(p.id))?.cost || 0)),
      grams: round2(p.grams), hours: round2(Number(p.s) / SECONDS_PER_HOUR) }))
    .sort((a, b) => b.cost - a.cost).slice(0, TOP_PROJECTS);
}
const TOP_PROJECTS = 8;

/**
 * Problems per hotend and print problem rates for the evaluation.
 * Provides: insightsFailures.
 * @param {{ db: Core['db'], problemRates: Function }} deps What is needed from the main part
 */
function createHotendProblems(deps) {
  const { db, problemRates } = deps;
  /**
   * Prints and problems per hotend (one print can have several hotends).
   * @param {Period|null} period only prints of this period; null = all
   * @returns {object[]} {name, n, bad}
   */
  function hotendProblemRows(period) {
    const rows = new Map();
    const names = new Map(db.prepare('SELECT * FROM hotends').all().map((h) => [h.id, [h.name, h.size ? `${String(h.size).replace('.', ',')} mm` : '',
      h.nozzle_type].filter(Boolean).join(' ')]));
    const range = periodCondition(period, 'date');
    for (const p of db.prepare(`SELECT hotend_ids, success, flawed FROM prints WHERE ${range.sql} AND ${ratedSql('prints')}`).all(...range.args)) {
      for (const id of hotendIdsOf(p)) countHotendPrint(rows, id, names, p);
    }
    return [...rows.values()];
  }
  /**
   * Returns hotend IDs (broken value: none)
   * @param {{hotend_ids?: string}} p print
   * @returns {number[]} hotend IDs (broken value: none)
   */
  function hotendIdsOf(p) {
    return jsonOr(p.hotend_ids || '[]', []); // broken value: count the print without a hotend
  }
  /**
   * Counts a print towards its hotend (count, failed prints).
   * @param {Map<number, object>} rows hotend ID → {name, n, bad}
   * @param {number} id hotend
   * @param {Map<number, string>} names hotend ID → display name
   * @param {DbRow} p print (success, flawed)
   * @returns {void}
   */
  function countHotendPrint(rows, id, names, p) {
    const r = rows.get(id) || { name: names.get(id) || `Hotend ${id}`, n: 0, bad: 0 };
    r.n++;
    if (!p.success || p.flawed) r.bad++;
    rows.set(id, r);
  }
  /**
   * Where does it go wrong? Failure reasons, failed amounts per material, problems per build plate, hotend and material × reason.
   * @param {Period|null} period only prints of this period; null = all
   * @returns {object}
   */
  function insightsFailures(period) {
    spoolFacts(db);
    const range = periodCondition(period, 'p.date'), args = range.args;
    const failByMat = db.prepare(`SELECT s.material, ROUND(SUM(pi.grams),1) AS grams,
      ROUND(SUM(CASE WHEN ${ratedSql('p')} THEN pi.grams ELSE 0 END),1) AS rated_g,
      ROUND(SUM(CASE WHEN ${ratedSql('p')} THEN pi.grams * COALESCE(p.waste_pct, CASE WHEN p.success = 0 THEN 100 ELSE 0 END) / 100.0 ELSE 0 END),1) AS failed
      FROM print_items pi JOIN prints p ON p.id = pi.print_id LEFT JOIN spool_facts s ON s.id = pi.spool_id WHERE ${range.sql} GROUP BY s.material
      ORDER BY grams DESC`).all(...args);
    const failByPlate = problemRates(db.prepare(`SELECT COALESCE(pl.name, 'ohne Platte') AS name, COUNT(*) AS n, SUM(p.success = 0 OR p.flawed = 1) AS bad
      FROM prints p LEFT JOIN plates pl ON pl.id = p.plate_id WHERE ${range.sql} AND ${ratedSql('p')} GROUP BY pl.id`).all(...args));
    const failMatReason = db.prepare(`SELECT COALESCE(s.material, '–') AS material, COALESCE(p.fail_reason, 'ohne Angabe') AS reason, COUNT(DISTINCT p.id) AS n
      FROM prints p JOIN print_items pi ON pi.print_id = p.id LEFT JOIN spool_facts s ON s.id = pi.spool_id
      WHERE (p.success = 0 OR p.flawed = 1) AND ${ratedSql('p')} AND ${range.sql} GROUP BY namekey(s.material), reason ORDER BY n DESC LIMIT 12`).all(...args);
    return {
      fail_reasons: db.prepare(`SELECT COALESCE(fail_reason, 'ohne Angabe') AS reason, COUNT(*) AS n FROM prints p WHERE ${failedSql('p')} AND ${range.sql}
        GROUP BY reason ORDER BY n DESC`).all(...args),
      fail_by_material: failByMat, fail_by_plate: failByPlate, fail_by_hotend: problemRates(hotendProblemRows(period)), fail_mat_reason: failMatReason,
      flawed: db.prepare(`SELECT COUNT(*) AS n FROM prints p WHERE flawed = 1 AND ${ratedSql('p')} AND ${range.sql}`).get(...args).n,
    };
  }

  return { insightsFailures };
}

/**
 * Empty forecast per spool and evaluations (range, failed prints per hotend, prints, consumption, top projects).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createEvaluations(core) {
  const { db, today, effRemaining, addDays, getSettings, ratesOverview, publicSettings } = core;

  // ---------- Empty forecast per spool: own consumption of the last 60 days ----------
  // Only from 20 g of consumption; period of at least 14 days (otherwise a single large print would be extrapolated).
  /**
   * Returns spool ID → expected to be empty.
   * @param {boolean} [far] also spools that last more than a year (the spool card says so)
   * @returns {Record<number, { days: number, per_week_g: number, date: string }>} spool ID → expected to be empty
   */
  function spoolForecast(far = false) {
    const rows = db.prepare(`SELECT u.spool_id AS id, -SUM(u.delta_g) AS g, MIN(u.date) AS first FROM usage_log u JOIN spools s ON s.id = u.spool_id
      WHERE ${consumedSql(db, 'u.')} AND ${useWindowSql('u.date')} AND s.status <> 'empty' GROUP BY u.spool_id`).all();
    const out = /** @type {Record<number, { days: number, per_week_g: number, date: string }>} */ ({});
    const spools = new Map(db.prepare("SELECT * FROM spools WHERE status <> 'empty'").all().map((s) => [s.id, s]));
    for (const r of rows) {
      if (!(r.g >= 20)) continue;
      const s = spools.get(r.id);
      const rem = s ? effRemaining(s) : null;
      if (rem === null || rem <= 0) continue;
      const perDay = usePerDay(r.g, r.first);
      const days = Math.round(rem / perDay);
      if (days > 365 && !far) continue; // over a year: no meaningful value in a list
      out[r.id] = { days, per_week_g: Math.round(perDay * 7), date: addDays(today(), Math.round(days)) }; // German date, not UTC
    }
    return out;
  }

  // ---------- Evaluations ----------
  // Range: extrapolate only from 14 days of consumption data (otherwise too inaccurate); rate as on the spool card (use-rate.js)
  // Show problem rates only from this many prints per plate/hotend (one failed print out of one would be "100 %")
  const PROBLEM_MIN_PRINTS = 2;
  /**
   * Range per type: remaining stock divided by the consumption of the last weeks, scarcest first.
   * @returns {{reach: object[], firstLog: string|null}} ranges and start of the consumption log
   */
  function insightsReach() {
    const active = db.prepare("SELECT * FROM spools WHERE status <> 'empty' AND COALESCE(is_sample, 0) = 0").all();
    const used = db.prepare(`SELECT s.manufacturer, s.material, COALESCE(s.color,'') AS color, -SUM(u.delta_g) AS g, MIN(u.date) AS first FROM usage_log u
      JOIN spool_facts s ON s.id = u.spool_id WHERE ${consumedSql(db, 'u.')} AND s.is_sample IS NOT 1 AND ${useWindowSql('u.date')}
      GROUP BY namekey(trim(s.manufacturer)), namekey(trim(s.material)), namekey(trim(COALESCE(s.color,'')))`).all();
    const firstLog = db.prepare('SELECT MIN(date) AS d FROM usage_log').get().d;
    const age = firstLog ? (Date.now() - Date.parse(firstLog)) / MS_PER_DAY : 0;
    const reach = [], byVariety = groupBy(active, varietyGroupKey);
    for (const u of age >= USE_MIN_DAYS ? used : []) {
      const sp = byVariety.get(varietyGroupKey(u)) || []; // samples count neither as stock nor as consumption
      // unknown remainder counts as half a spool
      const rem = sp.reduce((sum, s) => sum + (effRemaining(s) ?? (s.weight_g || DEFAULT_SPOOL_G) / 2), 0);
      const perDay = usePerDay(u.g, u.first);
      if (sp.length && perDay > 0) reach.push({ label: `${u.manufacturer} ${u.material} ${u.color}`.trim(), remaining_g: Math.round(rem),
        per_week_g: Math.round(perDay * 7), days: Math.round(rem / perDay) });
    }
    reach.sort((a, b) => a.days - b.days);
    return { reach, firstLog };
  }
  /**
   * Problem rate per group (failed print, partial, with defects), highest first.
   * @param {DbRow[]} rows groups (n, bad)
   * @returns {object[]}
   */
  const problemRates = (rows) => rows.map((r) => /** @type {DbRow} */ ({ ...r, rate: r.n ? Math.round((r.bad / r.n) * 100) : 0 })).filter((r) => r.n >= PROBLEM_MIN_PRINTS)
    .sort((a, b) => b.rate - a.rate || b.n - a.n);
  const { insightsFailures } = createHotendProblems({ db, problemRates });
  /**
   * Key figures of the prints (count, hours, grams, cost, failed prints including failed amount).
   * @param {Period|null} period only prints of this period; null = all
   * @returns {object}
   */
  function insightsPrints(period) {
    const range = periodCondition(period, 'date');
    const pr = db.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(duration_s),0)/3600.0 AS hours, COALESCE(SUM(grams),0) AS grams,
      COALESCE(SUM(cost_total),0) AS cost, SUM(${failedSql('prints')}) AS failed,
      COALESCE(SUM(${openOutcomeSql('prints')}),0) AS unrated, COALESCE(SUM(CASE WHEN ${openOutcomeSql('prints')} THEN grams END),0) AS unrated_g,
      COALESCE(SUM(${markedSql('prints')}),0) AS marked, COALESCE(SUM(CASE WHEN ${markedSql('prints')} THEN grams END),0) AS marked_g,
      COALESCE(SUM(CASE WHEN ${failedSql('prints')} AND COALESCE(waste_pct,100) < 100 THEN 1 END),0) AS partial,
      COALESCE(SUM(CASE WHEN ${ratedSql('prints')} THEN grams * COALESCE(waste_pct, CASE WHEN success = 0 THEN 100 ELSE 0 END) / 100.0 END),0) AS failed_grams,
      COALESCE(SUM(CASE WHEN ${ratedSql('prints')} THEN cost_total * COALESCE(waste_pct, CASE WHEN success = 0 THEN 100 ELSE 0 END) / 100.0 END),0) AS failed_cost
      FROM prints
      WHERE ${range.sql}`).get(...range.args);
    return { ...pr, hours: round2(pr.hours), grams: round2(pr.grams), cost: round2(pr.cost), failed_cost: round2(pr.failed_cost), failed: pr.failed || 0,
      partial: pr.partial || 0 };
  }
  /**
   * Evaluations: consumption, range, prints, problems, warranties, cost rates.
   * Without a period as before: sums over everything, consumption of the last 12 months. Range and warranties always apply from today.
   * @param {Period|null} [period] period (lib/util/period.js)
   * @param {import('../core/types.js').AppUser|null} [me] reader: decides which settings are in the answer
   * @returns {object}
   */
  function insights(period = null, me = null) {
    const st = publicSettings(getSettings(), me);
    const barPeriod = period || periodCompute('12m', today(), null);
    const usage = insightsUsage(db, barPeriod, period || barPeriod);
    const { reach, firstLog } = insightsReach();
    const warranties = db.prepare(`SELECT id, description, date, warranty_until, order_no FROM expenses WHERE warranty_until IS NOT NULL
      AND warranty_until >= ? ORDER BY warranty_until LIMIT 12`).all(today());
    const fails = insightsFailures(period);
    return {
      use_by_material: usage.byMaterial, use_by_color: usage.byColor, top_projects: topProjectsList(db, period, getSettings()),
      shortfall: insightsShortfall(db, period || barPeriod), months: usage.months, reach: reach.slice(0, 10), usage_since: firstLog, prints: insightsPrints(period),
      fail_reasons: fails.fail_reasons, fail_by_material: fails.fail_by_material, fail_by_plate: fails.fail_by_plate, fail_by_hotend: fails.fail_by_hotend,
      fail_mat_reason: fails.fail_mat_reason, flawed: fails.flawed, warranties, rates: ratesOverview(), settings: st, period: period,
    };
  }

  Object.assign(core, /** @satisfies {CoreEvaluations} */ ({ spoolForecast, insights }));
}

/**
 * What createYearReview adds to the core (areas: see Core in lib/core/core.js).
 * @typedef {object} CoreYearReview
 * @property {(yearIn?: string | number) => object} yearReview year review: key figures, months, colours, models, records, stock and upkeep of a year.
 */
/**
 * Year review: prints, designs, filament, records and maintenance of a year.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createYearReview(core) {
  const { db, round2, today, designKey } = core;

  // ---------- Year review ----------
  const YEAR_RE = /^\d{4}$/;
  /**
   * Returns years with prints or spool purchases, newest first.
   * @returns {string[]} years with prints or spool purchases, newest first
   */
  function reviewYears() {
    return db.prepare(`SELECT DISTINCT substr(date, 1, 4) AS y FROM prints UNION SELECT DISTINCT substr(purchase_date, 1, 4) FROM spools WHERE purchase_date IS NOT
      NULL ORDER BY 1 DESC`).all()
      .map((r) => r.y).filter((y) => YEAR_RE.test(y));
  }
  /**
   * The year the page opens with: the newest with prints, so that a roll bought in January does not hide the year before.
   * @param {string[]} years years with prints or spool purchases, newest first
   * @returns {string}
   */
  function newestReviewYear(years) {
    const printed = String(db.prepare('SELECT MAX(substr(date, 1, 4)) AS y FROM prints').get()?.y ?? '');
    return years.includes(printed) ? printed : years[0] || today().slice(0, 4);
  }
  /**
   * Prints and costs per month for the year review.
   * @param {string} from first day (YYYY-MM-DD)
   * @param {string} to last day
   * @returns {object[]} 12 months with prints and grams
   */
  function reviewMonths(from, to) {
    const months = Array.from({ length: 12 }, (_, i) => ({ m: i + 1, g: 0, n: 0 }));
    for (const r of db.prepare(`SELECT CAST(substr(date, 6, 2) AS INTEGER) AS m, COUNT(*) AS n, COALESCE(SUM(grams), 0) AS g FROM prints WHERE date BETWEEN ? AND ?
      GROUP BY m`).all(from, to)) {
      if (r.m >= 1 && r.m <= 12) Object.assign(months[r.m - 1], { g: Math.round(r.g), n: r.n });
    }
    return months;
  }
  /**
   * The 5 most frequently printed models (same file/print name) of the period.
   * @param {string} from first day
   * @param {string} to last day
   * @returns {object[]} {name, n, thumb_id}
   */
  function reviewDesigns(from, to) {
    const designs = new Map();
    for (const p of db.prepare('SELECT id, name, file_name, thumb FROM prints WHERE date BETWEEN ? AND ?').all(from, to)) {
      const k = designKey(p.file_name || p.name) || `#${p.id}`;
      const d = designs.get(k) || { name: p.name, n: 0, thumb_id: null };
      d.n++;
      if (!d.thumb_id && p.thumb) d.thumb_id = p.id;
      designs.set(k, d);
    }
    return [...designs.values()].sort((a, b) => b.n - a.n).slice(0, 5);
  }
  /**
   * Filament of the period by colour and by material (the 8 most used of each).
   * @param {string} from first day
   * @param {string} to last day
   * @returns {{colors: object[], materials: object[]}}
   */
  function reviewFilament(from, to) {
    spoolFacts(db);
    const colors = db.prepare(`SELECT s.color, s.color_hex, s.more_colors, s.material, s.manufacturer, SUM(pi.grams) AS g
      FROM print_items pi JOIN prints p ON p.id = pi.print_id JOIN spool_facts s ON s.id = pi.spool_id
      WHERE p.date BETWEEN ? AND ? GROUP BY namekey(COALESCE(s.color, '')), namekey(COALESCE(s.color_hex, '')) ORDER BY g DESC LIMIT 8`).all(from, to).map((r) => ({ ...r,
        g: Math.round(r.g) }));
    const materials = db.prepare(`SELECT s.material, SUM(pi.grams) AS g FROM print_items pi JOIN prints p ON p.id = pi.print_id JOIN spool_facts s ON s.id = pi.spool_id
      WHERE p.date BETWEEN ? AND ? GROUP BY s.material ORDER BY g DESC LIMIT 8`).all(from, to).map((r) => ({ ...r, g: Math.round(r.g) }));
    return { colors, materials };
  }
  /**
   * Records of the period: printers by hours, longest and heaviest print, most frequent failure reasons, busiest day.
   * @param {string} from first day
   * @param {string} to last day
   * @returns {object}
   */
  function reviewRecords(from, to) {
    return {
      printers: db.prepare(`SELECT pr.id, pr.name, COUNT(p.id) AS n, COALESCE(SUM(p.duration_s), 0) AS s, COALESCE(SUM(p.grams), 0) AS g,
        COALESCE(SUM(${succeededSql('p')}), 0) AS ok, COALESCE(SUM(${openOutcomeSql('p')}), 0) AS unrated, COALESCE(SUM(${markedSql('p')}), 0) AS marked
        FROM printers pr JOIN prints p ON p.printer_id = pr.id AND p.date BETWEEN ? AND ? GROUP BY pr.id ORDER BY s DESC`).all(from, to).map((r) => ({ ...r,
          hours: round2(r.s / SECONDS_PER_HOUR), kg: round3(r.g / GRAMS_PER_KG) })),
      longest: db.prepare('SELECT id, name, date, duration_s FROM prints WHERE date BETWEEN ? AND ? ORDER BY duration_s DESC LIMIT 1').get(from, to) || null,
      heaviest: db.prepare('SELECT id, name, date, grams FROM prints WHERE date BETWEEN ? AND ? ORDER BY grams DESC LIMIT 1').get(from, to) || null,
      fails: db.prepare(`SELECT fail_reason AS r, COUNT(*) AS n FROM prints WHERE date BETWEEN ? AND ? AND ${failedSql('prints')} AND COALESCE(fail_reason, '') <> '' GROUP BY
        fail_reason ORDER BY n DESC LIMIT 3`).all(from, to),
      busiest: db.prepare('SELECT date, COUNT(*) AS n FROM prints WHERE date BETWEEN ? AND ? GROUP BY date ORDER BY n DESC, date LIMIT 1').get(from, to) || null,
    };
  }
  /**
   * Stock and upkeep in the period: bought and used-up spools, dryings, maintenance.
   * @param {string} from first day
   * @param {string} to last day
   * @returns {object}
   */
  function reviewUpkeep(from, to) {
    const bought = db.prepare('SELECT COALESCE(SUM(COALESCE(is_sample, 0) = 0), 0) AS n, COALESCE(SUM(price), 0) AS eur, '
      + 'COALESCE(SUM(CASE WHEN COALESCE(is_sample, 0) = 0 THEN weight_g END), 0) AS g '
      + 'FROM spools WHERE purchase_date BETWEEN ? AND ?')
      .get(from, to);
    const dried = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(minutes), 0) AS min FROM dry_log WHERE date BETWEEN ? AND ?').get(from, to);
    let maint = /** @type {DbRow} */ ({ n: 0, cost: 0 });
    try { maint = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(cost), 0) AS cost FROM maint_log WHERE done_at BETWEEN ? AND ?').get(from,
      to); } catch { /* table missing (maintenance never used) – then 0 */ }
    return { bought: { n: bought.n, eur: round2(bought.eur), kg: round3(bought.g / GRAMS_PER_KG) },
      emptied: db.prepare('SELECT COUNT(*) AS n FROM spools WHERE emptied_at BETWEEN ? AND ? AND COALESCE(is_sample, 0) = 0 '
        + `AND NOT ${lostSql()}`).get(from, to).n,
      dried: { n: dried.n, hours: round2(dried.min / 60) }, maint: { n: maint.n, cost: round2(maint.cost) } };
  }
  /**
   * Year review: key figures, months, colours, models, records, stock and upkeep of a year.
   * @param {string|number} [yearIn] year; missing (or invalid): the newest with prints
   * @returns {object}
   */
  function yearReview(yearIn) {
    const years = reviewYears();
    const year = YEAR_RE.test(String(yearIn || '')) ? String(yearIn) : newestReviewYear(years);
    const from = `${year}-01-01`, to = `${year}-12-31`;
    const P = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(${succeededSql('prints')}), 0) AS ok, COALESCE(SUM(${openOutcomeSql('prints')}), 0) AS unrated,
      COALESCE(SUM(${markedSql('prints')}), 0) AS marked, COALESCE(SUM(duration_s), 0) AS s, COALESCE(SUM(grams), 0) AS g,
      COALESCE(SUM(cost_total), 0) AS cost,
      COALESCE(SUM(cost_material), 0) AS mat, COALESCE(SUM(cost_power), 0) AS power, COALESCE(SUM(energy_wh), 0) AS wh, ${COST_KINDS_SQL},
      COALESCE(SUM(CASE WHEN sale = 1 THEN 1 ELSE 0 END), 0) AS sold
      FROM prints WHERE date BETWEEN ? AND ?`).get(from, to);
    const { colors, materials } = reviewFilament(from, to);
    const rec = reviewRecords(from, to);
    const upkeep = reviewUpkeep(from, to);
    return { year, years, prints: P.n, ok: P.ok, unrated: Number(P?.unrated), marked: Number(P?.marked),
      hours: round2(P.s / SECONDS_PER_HOUR), kg: round3(P.g / GRAMS_PER_KG), cost: round2(P.cost), material: round2(P.mat),
      power: round2(P.power), ...costKinds(P), kwh: round2(P.wh / WATT_PER_KW), sold: P.sold,
      months: reviewMonths(from, to), colors, materials, designs: reviewDesigns(from, to), printers: rec.printers, longest: rec.longest, heaviest: rec.heaviest,
        fails: rec.fails, busiest: rec.busiest,
      lengths: gramsPerVariety(db, from, to), bought: upkeep.bought, emptied: upkeep.emptied, dried: upkeep.dried, maint: upkeep.maint, waste: core.wasteOfDays?.(from, to) };
  }

  Object.assign(core, /** @satisfies {CoreYearReview} */ ({ yearReview }));
}
