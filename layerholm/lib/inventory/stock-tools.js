// Stock tools: leftover use, compare varieties, cleanup hints, lot, price development, lent spools.
// Read-only or via the existing paths (sorts/rename, spools PUT) – no new data is created here.
//   GET stockplus/remnants[?max=250]   opened spools with little left + what was printed with so little in the past
//   GET stockplus/sorts                all varieties that exist as a spool (to choose from)
//   GET stockplus/compare?a=…&b=…      two varieties (key "manufacturer|material|color") side by side
//   GET stockplus/tidy                 old profiles, empty storage locations, duplicate color spellings
//   GET stockplus/batch?lot= …         spools of the same lot
//   GET stockplus/prices?key=…         prices paid per kg over time (+ price check, if on a list)
//   GET stockplus/lent                 lent spools
//   DELETE stockplus/sort?key=…        delete a profile without spools

import { usedRow } from './vat-price.js';
import { varietyWhere } from './varieties.js';
import { HISTORY_PACK_SQL } from './purchase-index.js';
import { consumedSql, spoolFacts } from './spool-facts.js';
import { round2, DEFAULT_SPOOL_G, groupBy, isSampleSize, onShelf } from '../util/util.js';
import { peopleHidden, spoolForView } from '../core/view-visibility.js';
import { mustChange } from '../http/http-error.js';
import { failedSql, openOutcomeSql, ratedSql } from '../db/open-print.js';
import { placedSpool } from '../db/slot-place.js';

// Leftovers: spools with more than 3 g (below that it is waste); suggestions use at most 90 % of the remainder (purging, inaccuracy)
const MIN_REST_G = 3;
const USABLE_SHARE = 0.9;
const MAX_SUGGESTIONS = 6;
// Upper limit "little left" in grams: default and allowed range for ?max=
const DEFAULT_REST_MAX_G = 250, REST_MAX_LOW = 20, REST_MAX_HIGH = 1000;
/** Profiles without a spool (never bought or all used up for over a year) – spools of any spelling count (concept Dec 1, F2) */
const OLD_PROFILES_SQL = `SELECT so.* FROM sorts so WHERE NOT EXISTS (SELECT 1 FROM spools s WHERE namekey(s.manufacturer) = namekey(so.manufacturer)
  AND namekey(s.material) = namekey(so.material) AND namekey(COALESCE(s.color, '')) = namekey(so.color)
  AND (s.status <> 'empty' OR COALESCE(s.emptied_at, '9999') >= date('now', local_offset(), '-365 days')))`;
/** Storage locations without spools, hotends and sub-locations; product stores (for finished pieces) stay. */
const EMPTY_PLACES_SQL = `SELECT l.id, l.name FROM locations l WHERE COALESCE(l.product_store, 0) = 0
  AND NOT EXISTS (SELECT 1 FROM spools s WHERE s.location = l.name AND s.status <> 'empty')
  AND NOT EXISTS (SELECT 1 FROM hotends h WHERE h.location = l.name) AND NOT EXISTS (SELECT 1 FROM locations c WHERE c.parent_id = l.id)`;
// grams per kilogram (prices are compared per kg)
const GRAMS_PER_KG = 1000;

/**
 * Material family for comparisons (the first hit counts, e.g. "PLA-CF" → PLA); otherwise only the letters.
 * @param {string|null|undefined} material
 * @returns {string}
 */
const materialFamily = (material) => {
  const upper = String(material || '').toUpperCase();
  return /PETG/.test(upper) ? 'PETG' : /ABS/.test(upper) ? 'ABS' : /ASA/.test(upper) ? 'ASA' : /PLA/.test(upper) ? 'PLA'
    : /TPU/.test(upper) ? 'TPU' : upper.replace(/[^A-Z]/g, '');
};
/**
 * Normalize the spelling (lowercase, umlauts spelled out, only letters/digits) – finds the same for any capitalization or trailing space.
 * @param {unknown} text
 * @returns {string}
 */
const normalizeSpelling = (text) => String(text || '').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
/** Sum of a list of numbers. @param {number[]} values @returns {number} */
const sum = (values) => values.reduce((total, v) => total + v, 0);
/**
 * Price per kg of a spool or an offer.
 * @param {number} price price in euros
 * @param {number} weightG weight in grams
 * @returns {number} euros per kg (unrounded)
 */
const pricePerKg = (price, weightG) => (price / weightG) * GRAMS_PER_KG;
/** Neither a marked sample nor that small: only these count in prices per kg. @param {any} s spool @returns {boolean} */
const normalSpool = (s) => !s.is_sample && !isSampleSize(s.weight_g);

/** All varieties of the spools, in the order of the lists */
const VARIETIES_SQL = "SELECT DISTINCT manufacturer, material, COALESCE(color, '') AS color FROM spools"
  + ' ORDER BY sortkey(material), sortkey(manufacturer), sortkey(color)';

/** What a roll looks like. @param {Record<string, any>} s @returns {{ color_hex: any, more_colors: any }} */
const colorsOf = (s) => ({ color_hex: s.color_hex, more_colors: s.more_colors });

/**
 * Stock tools.
 * @param {object} deps  { db, HttpError, send, effRemaining, spoolLabel }
 * @returns {Record<string, any>} routes and helpers (see the return at the end)
 */
export function createStockTools({ db, HttpError, send, effRemaining, spoolLabel, featOn }) {
  /**
   * Variety key "manufacturer|material|color".
   * @param {any} spool spool or profile
   * @returns {string}
   */
  const keyOf = (spool) => `${spool.manufacturer}|${spool.material}|${spool.color || ''}`;
  /**
   * Split the variety key (the color may itself contain "|").
   * @param {unknown} key
   * @returns {{ manufacturer: string, material: string, color: string }}
   */
  const splitKey = (key) => {
    const [manufacturer, material, ...color] = String(key || '').split('|');
    return { manufacturer: manufacturer || '', material: material || '', color: color.join('|') };
  };
  /**
   * All spools of a variety.
   * @param {unknown} key variety key
   * @returns {any[]}
   */
  const sortSpools = (key) => {
    const parts = splitKey(key);
    return db.prepare(`SELECT * FROM spools WHERE ${varietyWhere()}`).all(parts.manufacturer, parts.material, parts.color);
  };
  /** Spools with display names. @param {any[]} spools @returns {any[]} */
  const withLabel = (spools) => spools.map((spool) => ({ ...spool, label: spoolLabel(spool) }));
  // ---------- Using up leftovers ----------
  /**
   * Previous prints per name and material family with average weight (from the booked spools, last 3 years).
   * @returns {Array<{ name: string, fam: string, g: number[], ok: number, n: number, grams: number }>} ok = successful, n = all prints
   */
  function printedModels() {
    spoolFacts(db);
    const history = db.prepare(`SELECT p.name, p.grams, p.success, p.mark, ${openOutcomeSql('p')} AS unrated, sp.material FROM prints p
      LEFT JOIN print_items pi ON pi.print_id = p.id LEFT JOIN spool_facts sp ON sp.id = pi.spool_id
      WHERE p.grams > 0 AND p.date >= date('now', local_offset(), '-3 years')`).all();
    const byName = new Map();
    for (const print of history) {
      const key = `${print.name}|${materialFamily(print.material)}`;
      if (!byName.has(key)) byName.set(key, { name: print.name, fam: materialFamily(print.material), g: [], ok: 0, n: 0 });
      const entry = byName.get(key);
      entry.g.push(print.grams); if (print.mark && !print.unrated) continue; // test and aborted on purpose: in no rate
      entry.n++; if (print.success && !print.unrated) entry.ok++;
    }
    return [...byName.values()].map((entry) => ({ ...entry, grams: round2(sum(entry.g) / entry.g.length) }));
  }
  /**
   * Opened spools with little left and, per spool, models that succeeded earlier with so little material.
   * @param {number} [max] upper limit for the remainder in grams
   * @returns {any[]} spools (least remainder first) with suggestions in fits
   */
  function leftovers(max = DEFAULT_REST_MAX_G) {
    const low = db.prepare("SELECT * FROM spools WHERE status = 'opened' AND COALESCE(is_sample, 0) = 0").all()
      .filter(onShelf(featOn('lent'))).map((spool) => ({ spool, rest: effRemaining(spool) })).filter((entry) => entry.rest !== null && entry.rest > MIN_REST_G && entry.rest <= max)
      .sort((a, b) => a.rest - b.rest);
    const models = printedModels();
    return low.map(({ spool, rest }) => {
      const family = materialFamily(spool.material);
      const usable = rest * USABLE_SHARE;
      const fits = models.filter((model) => model.ok > 0 && model.grams <= usable && (!model.fam || model.fam === family))
        .sort((a, b) => b.grams - a.grams).slice(0, MAX_SUGGESTIONS)
        .map((model) => ({ name: model.name, grams: model.grams, times: model.n, copies: Math.max(1, Math.floor(usable / model.grams)) }));
      return { id: spool.id, label: spoolLabel(spool), color: spool.color, ...colorsOf(spool), location: spool.location, rest: Math.round(rest), fits };
    });
  }
  // ---------- Compare varieties ----------
  /**
   * Calibration values of the variety (table calib: variety rows, key manufacturer|material|color in lowercase), newest 3.
   * @param {{ manufacturer: string, material: string, color: string }} sortKey
   * @returns {any[]} empty for an older database without table calib
   */
  function calibOf(sortKey) {
    const key = [sortKey.manufacturer, sortKey.material, sortKey.color].map((v) => String(v || '').trim().toLowerCase()).join('|');
    try {
      return db.prepare("SELECT nozzle, k, flow, temp FROM calib WHERE kind = 'variety' AND sort_key = ? ORDER BY id DESC LIMIT 3").all(key);
    } catch { return []; } // older database without table calib
  }
  /**
   * Consumption and print success of all spools of a variety from usage_log and prints.
   * @param {number[]} ids spool IDs
   * @returns {{ used: number, prints: { n: number, fail: number, unrated: number } }} used = grams used (positive)
   */
  function usageOf(ids) {
    const placeholders = ids.map(() => '?').join(',');
    const used = -(db.prepare(`SELECT COALESCE(SUM(delta_g), 0) AS g FROM usage_log WHERE ${consumedSql(db)} AND spool_id IN (${placeholders})`).get(...ids).g);
    const prints = db.prepare(`SELECT COUNT(DISTINCT CASE WHEN ${ratedSql('p')} THEN p.id END) AS n, COUNT(DISTINCT CASE WHEN ${failedSql('p')} THEN p.id END) AS fail,
      COUNT(DISTINCT CASE WHEN ${openOutcomeSql('p')} THEN p.id END) AS unrated
      FROM prints p JOIN print_items pi ON pi.print_id = p.id WHERE pi.spool_id IN (${placeholders})`).get(...ids);
    return { used, prints };
  }
  /**
   * Key figures of a variety for the comparison (stock, prices, consumption, failed prints, print values, calibration).
   * @param {string} key variety key
   * @returns {object|null} null if there is no spool of this variety
   */
  function sortStats(key) {
    const list = sortSpools(key);
    if (!list.length) return null;
    const perKg = list.filter((s) => s.price > 0 && s.weight_g > 0 && normalSpool(s)).map((s) => pricePerKg(usedRow(db, s).price, s.weight_g));
    const { used, prints } = usageOf(list.map((s) => s.id));
    const parts = splitKey(key);
    const sort = db.prepare(`SELECT * FROM sorts WHERE ${varietyWhere()}`).get(parts.manufacturer, parts.material, parts.color) || {};
    const calib = calibOf(parts);
    const spools = list.filter((s) => !s.is_sample); // a sample is no bought spool
    const boughtG = spools.reduce((total, s) => total + (s.weight_g || DEFAULT_SPOOL_G), 0);
    return {
      key, ...parts, hex: (list.find((s) => s.color_hex) || {}).color_hex || null, more: (list.find((s) => s.more_colors) || {}).more_colors || null,
      spools: spools.length, in_stock: spools.filter((s) => s.status !== 'empty').length, bought_kg: round2(boughtG / GRAMS_PER_KG),
      per_kg_avg: perKg.length ? round2(sum(perKg) / perKg.length) : null, per_kg_min: perKg.length ? round2(Math.min(...perKg)) : null,
      used_g: Math.round(used), prints: prints.n, unrated: prints.unrated, fails: prints.fail, fail_pct: prints.n ? Math.round((prints.fail / prints.n) * 100) : null,
      nozzle_temp: sort.nozzle_temp || null, bed_temp: sort.bed_temp || null, k_value: sort.k_value || null, flow_ratio: sort.flow_ratio || null,
      td: sort.td ?? null, calib,
      last_bought: list.map((s) => s.purchase_date).filter(Boolean).sort().pop() || null,
    };
  }
  /** All varieties that exist as a spool (for the selection in the comparison). @returns {Array<{ key: string, label: string }>} */
  const sortKeys = () => db.prepare(VARIETIES_SQL).all()
    .map((s) => ({ key: keyOf(s), label: [s.manufacturer, s.material, s.color].filter(Boolean).join(' ') }));

  // ---------- Cleanup hints ----------
  /** Same color, different spelling (case, spaces, umlauts) → most common spelling as the target. @returns {any[]} */
  function duplicateColors() {
    const rows = db.prepare("SELECT manufacturer, material, COALESCE(color, '') AS color, COUNT(*) AS n FROM spools GROUP BY 1, 2, 3").all();
    const groups = [...groupBy(rows, (r) => `${r.manufacturer}|${r.material}|${normalizeSpelling(r.color)}`).values()];
    return groups.filter((group) => group.length > 1).map((group) => {
      const best = [...group].sort((a, b) => b.n - a.n)[0];
      return { manufacturer: best.manufacturer, material: best.material, target: best.color, variants: group.map((row) => ({ color: row.color, n: row.n })) };
    });
  }
  /**
   * Manufacturer in several spellings (hint only).
   * @returns {string[][]} per manufacturer the spellings with spool count
   */
  function duplicateMakers() {
    const rows = db.prepare('SELECT manufacturer, COUNT(*) AS n FROM spools GROUP BY 1').all();
    return [...groupBy(rows, (r) => normalizeSpelling(r.manufacturer).replace(/ /g, '')).values()]
      .filter((group) => group.length > 1).map((group) => group.map((row) => `${row.manufacturer} (${row.n})`));
  }
  /**
   * Cleanup hints: old profiles, empty storage locations, duplicate color and manufacturer spellings.
   * @returns {{ oldSorts: any[], emptyLocs: any[], dupColors: any[], dupMakers: string[][] }}
   */
  function cleanup() {
    const oldSorts = db.prepare(OLD_PROFILES_SQL).all()
      .map((so) => ({ key: keyOf(so), label: [so.manufacturer, so.material, so.color].filter(Boolean).join(' '), min_stock: so.min_stock }));
    const emptyLocs = db.prepare(EMPTY_PLACES_SQL).all();
    return { oldSorts, emptyLocs, dupColors: duplicateColors(), dupMakers: duplicateMakers() };
  }

  // ---------- Price trend ----------
  /**
   * Prices paid per kg over time and – if the variety is on a shopping list – checked offer prices.
   * @param {string} key variety key
   * @returns {object} { manufacturer, material, color, paid, checked }
   */
  function prices(key) {
    const parts = splitKey(key), priced = sortSpools(key).filter((s) => s.price > 0 && s.weight_g > 0 && s.purchase_date);
    const paid = priced.filter(normalSpool)
      .map((s) => ({ date: s.purchase_date, per_kg: round2(pricePerKg(s.price, s.weight_g)), shop: s.shop || '' })).sort((a, b) => a.date.localeCompare(b.date));
    // the shopping list knows no weight: a spool counts as heavy as the one bought last
    const weight = priced.filter(normalSpool).sort((a, b) => b.purchase_date.localeCompare(a.purchase_date))[0]?.weight_g ?? DEFAULT_SPOOL_G;
    const checked = db.prepare(`SELECT price_history.date, MIN(price_history.price / ${HISTORY_PACK_SQL}) AS price FROM price_history
        JOIN shopping sh ON sh.id = price_history.shopping_id WHERE ${varietyWhere('sh')} GROUP BY price_history.date ORDER BY price_history.date`)
      .all(parts.manufacturer, parts.material, parts.color).map((r) => ({ date: r.date, per_kg: round2(pricePerKg(r.price, weight)) }));
    return { ...parts, paid, checked, only_samples: priced.length > 0 && !paid.length };
  }

  /**
   * Delete the profile of a variety – only if there is no spool of it any more.
   * @param {string} key variety key
   * @returns {{ ok: boolean }}
   * @throws {Error} HttpError 400 if there are still spools
   */
  function deleteSort(key) {
    const parts = splitKey(key);
    const hasSpools = db.prepare(`SELECT 1 FROM spools WHERE ${varietyWhere()} AND status <> 'empty' LIMIT 1`)
      .get(parts.manufacturer, parts.material, parts.color);
    if (hasSpools) throw new HttpError(400, 'Von dieser Sorte gibt es noch Rollen');
    mustChange(db.prepare(`DELETE FROM sorts WHERE ${varietyWhere()}`).run(parts.manufacturer, parts.material, parts.color),
      'Sortenprofil nicht gefunden'); return { ok: true };
  }
  /**
   * Spools of the same lot (case-insensitive).
   * @param {string} lotParam lot number from the request
   * @returns {any[]}
   * @throws {Error} HttpError 400 without a lot
   */
  function lotSpools(lotParam) {
    const lot = lotParam.trim();
    if (!lot) throw new HttpError(400, 'Charge fehlt');
    return withLabel(db.prepare('SELECT * FROM spools WHERE namekey(lot) = namekey(?) ORDER BY status, purchase_date').all(lot).map(placedSpool(db)));
  }
  /** Lent spools (not yet empty), return date ascending, without a date last. @returns {any[]} */
  const lentSpools = () => withLabel(db.prepare(`SELECT * FROM spools WHERE COALESCE(lent_to, '') <> '' AND status <> 'empty'
    ORDER BY lent_until IS NULL, lent_until, lent_at`).all());

  /**
   * Routes under /api/stockplus/….
   * @param {string} action path part after stockplus/
   * @param {string} method HTTP method
   * @param {URL} url request URL (search parameters)
   * @param {any} req
   * @param {any} res
   * @returns {Promise<boolean>} true if handled
   */
  async function handle(action, method, url, req, res) {
    /** Search parameter as text. @param {string} name @returns {string} */
    const query = (name) => String(url.searchParams.get(name) || '');
    if (method === 'GET' && action === 'remnants') {
      send(res, 200, leftovers(Math.max(REST_MAX_LOW, Math.min(REST_MAX_HIGH, Number(query('max')) || DEFAULT_REST_MAX_G)))); return true;
    }
    if (method === 'GET' && action === 'sorts') { send(res, 200, sortKeys()); return true; }
    if (method === 'GET' && action === 'compare') { send(res, 200, [sortStats(query('a')), sortStats(query('b'))]); return true; }
    if (method === 'GET' && action === 'tidy') { send(res, 200, cleanup()); return true; }
    if (method === 'GET' && action === 'batch') { send(res, 200, lotSpools(query('lot'))); return true; }
    if (method === 'GET' && action === 'prices') { send(res, 200, prices(query('key'))); return true; }
    if (method === 'GET' && action === 'lent') { send(res, 200, peopleHidden(req.me) ? lentSpools().map(spoolForView) : lentSpools()); return true; }
    if (method === 'DELETE' && action === 'sort') { send(res, 200, deleteSort(query('key'))); return true; }
    return false;
  }
  /**
   * Lent spools whose return date has passed (for the daily reminder).
   * @param {string} day today's date YYYY-MM-DD
   * @returns {any[]}
   */
  const overdueLent = (day) => withLabel(db.prepare(`SELECT * FROM spools WHERE COALESCE(lent_to, '') <> '' AND status <> 'empty'
    AND lent_until IS NOT NULL AND lent_until < ?`).all(day));
  return { handle, leftovers, sortStats, cleanup, prices, overdueLent };
}
