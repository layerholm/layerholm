// Monthly review: the numbers behind the cards on the month review page (public/month-review.js).
// Only totals and colour/material names. No print names, no customer or guest names: the cards are saved as pictures and shared.
import { round3 } from '../util/util.js';
import { SECONDS_PER_HOUR } from '../util/time-units.js';
import { GRAMS_PER_KG, WATT_PER_KW, COST_KINDS_SQL, costKinds } from '../printing/print-costs.js';
import { markedSql, openOutcomeSql, succeededSql } from '../db/open-print.js';
import { spoolFacts } from '../inventory/spool-facts.js';

/** @typedef {import('../core/core.js').Core} Core */

/**
 * Grams per variety in a period, for the distance the filament makes up (the page knows the density of each variety). Needs spoolFacts(db).
 * @param {any} db
 * @param {string} from first day
 * @param {string} to last day
 * @returns {{ manufacturer: string, material: string, color: string, g: number }[]}
 */
export const gramsPerVariety = (db, from, to) => db.prepare(`SELECT s.manufacturer, s.material, COALESCE(s.color, '') AS color, SUM(pi.grams) AS g
  FROM print_items pi JOIN prints p ON p.id = pi.print_id JOIN spool_facts s ON s.id = pi.spool_id
  WHERE p.date BETWEEN ? AND ? GROUP BY s.manufacturer, s.material, COALESCE(s.color, '')`).all(from, to);
/**
 * What createMonthReview adds to the core.
 * @typedef {object} CoreMonthReview
 * @property {(monthIn?: string|null) => object} monthReview totals of one month (YYYY-MM) and the list of months with prints
 */

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Number of colours and materials shown per month. */
const TOP_COUNT = 3;
/** Length of YYYY-MM. */
const MONTH_CHARS = 7;

/**
 * Month review.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createMonthReview(core) {
  const { db, round2, today } = core;

  /** Months that have prints, newest first. @returns {string[]} YYYY-MM */
  function months() {
    return db.prepare('SELECT DISTINCT substr(date, 1, 7) AS m FROM prints ORDER BY m DESC').all().map((r) => r.m).filter((m) => MONTH_RE.test(m));
  }
  /**
   * Sums of the prints of one month.
   * @param {string} from first day (YYYY-MM-DD)
   * @param {string} to last possible day
   * @returns {object} counts, hours, kilograms, costs and the longest print
   */
  function totals(from, to) {
    const t = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(${succeededSql('prints')}), 0) AS ok,
      COALESCE(SUM(${openOutcomeSql('prints')}), 0) AS unrated, COALESCE(SUM(${markedSql('prints')}), 0) AS marked,
      COALESCE(SUM(duration_s), 0) AS s, COALESCE(SUM(grams), 0) AS g,
      COALESCE(SUM(cost_total), 0) AS cost, COALESCE(SUM(cost_material), 0) AS mat, COALESCE(SUM(cost_power), 0) AS power, ${COST_KINDS_SQL},
      COALESCE(MAX(duration_s), 0) AS longest,
      COALESCE(SUM(CASE WHEN grid_wh IS NOT NULL THEN MAX(0, COALESCE(energy_wh, 0) - grid_wh) ELSE 0 END), 0) AS own_wh,
      COALESCE(SUM(CASE WHEN grid_wh IS NOT NULL THEN 1 ELSE 0 END), 0) AS metered
      FROM prints WHERE date BETWEEN ? AND ?`).get(from, to) ?? {};
    return { prints: t.n, ok: t.ok, unrated: t.unrated, marked: t.marked, hours: round2(t.s / SECONDS_PER_HOUR), kg: round3(t.g / GRAMS_PER_KG),
      cost: round2(t.cost), material: round2(t.mat), power: round2(t.power), ...costKinds(t), longest_s: t.longest, own_kwh: t.metered ? round2(t.own_wh / WATT_PER_KW) : null };
  }
  /**
   * Most used colours and materials of a month by printed grams.
   * @param {string} from first day
   * @param {string} to last possible day
   * @returns {{ colors: object[], materials: object[] }}
   */
  function favourites(from, to) {
    const base = `FROM print_items pi JOIN prints p ON p.id = pi.print_id JOIN spool_facts s ON s.id = pi.spool_id WHERE p.date BETWEEN ? AND ?`;
    spoolFacts(db);
    const colors = db.prepare(`SELECT s.color, s.color_hex, s.more_colors, SUM(pi.grams) AS g ${base} GROUP BY namekey(COALESCE(s.color, '')), namekey(COALESCE(s.color_hex, ''))
      ORDER BY g DESC LIMIT ?`).all(from, to, TOP_COUNT).map((r) => ({ ...r, g: Math.round(r.g) }));
    const materials = db.prepare(`SELECT s.material, SUM(pi.grams) AS g ${base} GROUP BY s.material ORDER BY g DESC LIMIT ?`).all(from, to, TOP_COUNT)
      .map((r) => ({ ...r, g: Math.round(r.g) }));
    return { colors, materials };
  }
  /**
   * Review of one month.
   * @param {string|null} [monthIn] YYYY-MM; missing or invalid: the newest month with prints, else the current month
   * @returns {object}
   */
  function monthReview(monthIn) {
    const list = months();
    const month = MONTH_RE.test(String(monthIn || '')) ? String(monthIn) : list[0] || today().slice(0, MONTH_CHARS);
    const { colors, materials } = favourites(`${month}-01`, `${month}-31`);
    return { month, months: list, complete: month < today().slice(0, MONTH_CHARS), ...totals(`${month}-01`, `${month}-31`), colors, materials,
      lengths: gramsPerVariety(db, `${month}-01`, `${month}-31`), waste: core.wasteOfDays?.(`${month}-01`, `${month}-31`) };
  }

  Object.assign(core, /** @satisfies {CoreMonthReview} */ ({ monthReview }));
}
