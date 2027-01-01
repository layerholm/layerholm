// Data for the tiles of the dashboard page (lib/core/glance.js). Every loader reads what the app already holds (database,
// cached printer state); none of them asks a printer or any other device.
import { usedPrice, vatConfig } from '../inventory/vat-price.js';
import { decidesPickup, wishesWaiting } from '../guests/wish-attention.js';
import { lowLimit } from '../util/util.js';
import { openOutcomeSql } from '../db/open-print.js';
import { productStock } from '../inventory/product-stock.js';
import { varietyLabel } from '../inventory/varieties.js';
/** At most this many entries per tile */
export const MAX_PER_TILE = 5;
/** A spool counts as nearly empty below this many grams unless the notification settings say otherwise */
const DEFAULT_TIGHT_G = 150;
/** Days of the "this week" list, today included */
const WEEK_DAYS = 7;
const SECONDS_PER_HOUR = 3600, TENTH = 10, CENTS = 100;

/**
 * @typedef {object} TileDeps
 * @property {import('./types.js').Db} db
 * @property {(s: Record<string, any>) => number|null} effRemaining remaining grams of a spool
 * @property {(s: Record<string, any>) => string} spoolLabel
 * @property {() => Record<string, any>} notifyConfig
 * @property {() => Array<Record<string, any>>} maintenanceList
 * @property {() => Array<Record<string, any>>} printers active printers with live state (cached, no device query)
 * @property {() => { items: Array<Record<string, any>> }} orderSuggest
 * @property {() => string} today local date YYYY-MM-DD
 * @property {(date: string, days: number) => string} addDays
 * @property {(k: string) => boolean} [featOn]
 * @property {(me: any) => Record<string, any>} [waiting] the list „Wartet auf dich“ (lib/core/waiting.js)
 */

/**
 * Loaders for the tiles of the database.
 * @param {TileDeps} deps
 * @returns {Record<string, (me?: any) => any>} tile id → loader (the reader counts for the wishes)
 */
export function createTileLoaders(deps) {
  const { db, effRemaining, spoolLabel, notifyConfig } = deps;
  /** Nearly empty spools, fewest grams first. @returns {Record<string, any>} */
  function lowSpools() {
    const limit = Number(notifyConfig().low_g) || DEFAULT_TIGHT_G;
    const all = db.prepare("SELECT * FROM spools WHERE status <> 'empty' AND IFNULL(is_sample, 0) = 0").all().map((s) => ({ s, rest: effRemaining(s) }));
    const low = all.filter((x) => x.rest !== null && x.rest <= lowLimit(x.s.weight_g, limit))
      .sort((a, b) => (a.rest ?? 0) - (b.rest ?? 0)).map(({ s, rest }) => ({ id: s.id, label: spoolLabel(s), rest: Math.round(rest ?? 0), color_hex: s.color_hex || null,
        more_colors: s.more_colors || null }));
    return { limit, count: low.length, items: low.slice(0, MAX_PER_TILE), unknown: all.filter((x) => x.rest === null).length };
  }
  /** Last print with its cost. @returns {Record<string, any>} */
  const lastPrint = () => ({ print: db.prepare(`SELECT id, name, date, grams, duration_s, cost_total, success, mark, ${openOutcomeSql('prints')} AS unrated FROM prints
      ORDER BY date DESC, id DESC LIMIT 1`).get() || null });
  /** Due maintenance tasks over all printers. @returns {Record<string, any>} */
  function maintenance() {
    // no catch: a failing source is an error of the tile (lib/core/glance.js), never "nothing due"
    const tasks = deps.maintenanceList().flatMap((d) => (d.tasks || []).map((/** @type {any} */ t) => ({ ...t, printer: d.printer.name }))).filter((t) => t.due);
    const due = tasks.map((t) => ({ printer: t.printer, title: t.title || t.name || 'Wartung' }));
    return { count: due.length, items: due.slice(0, MAX_PER_TILE) };
  }
  /** Print wishes: not yet accepted, and waiting for this reader (the number in the menu). @param {any} [me] @returns {Record<string, any>} */
  const wishes = (me) => ({ count: db.prepare("SELECT COUNT(*) AS n FROM wishes WHERE status IN ('new', 'changed', 'query')").get()?.n ?? 0,
    waiting: wishesWaiting(db, (deps.featOn?.('guest_gateway_pickup') ?? false) && decidesPickup(me)) });
  /** Queue: open entries and their print hours. @returns {Record<string, any>} */
  function queue() {
    const sql = `SELECT COUNT(*) AS n, COALESCE(SUM(COALESCE(duration_s, 0) * COALESCE(qty, 1)), 0) AS s FROM planned_prints WHERE COALESCE(done, 0) = 0`;
    const row = db.prepare(sql).get() || { n: 0, s: 0 };
    const next = db.prepare('SELECT id, name, qty FROM planned_prints WHERE COALESCE(done, 0) = 0 ORDER BY priority DESC, COALESCE(position, id), id LIMIT ?').all(MAX_PER_TILE);
    return { count: row.n, hours: Math.round((row.s / SECONDS_PER_HOUR) * TENTH) / TENTH, items: next };
  }
  /** Project deadlines today and in the next days (project name and date only, no customer or price). @returns {Record<string, any>} */
  function appointments() {
    const from = deps.today(), to = deps.addDays(from, WEEK_DAYS - 1);
    const rows = db.prepare(`SELECT id, name, due_date AS date FROM projects WHERE due_date >= ? AND due_date <= ? AND COALESCE(closed, 0) = 0
      AND COALESCE(stage, '') <> 'delivered' ORDER BY due_date, id`).all(from, to);
    return { today: rows.filter((r) => r.date === from), week: rows.filter((r) => r.date !== from).slice(0, MAX_PER_TILE) };
  }
  /** „Wartet auf dich“: the first entries and the number. @param {any} [me] @returns {Record<string, any>} */
  function waiting(me) {
    const list = deps.waiting?.(me) ?? { items: [], count: 0, failed: [] };
    return { count: list.count, failed: list.failed, items: list.items.slice(0, MAX_PER_TILE) };
  }
  return { waiting, low_spools: lowSpools, last_print: lastPrint, maintenance, wishes, queue, appointments, ...createStockLoaders(deps) };
}

/**
 * Loaders for stock value, drying box humidity, scale and order suggestions.
 * @param {TileDeps} deps
 * @returns {Record<string, () => any>} tile id → loader
 */
function createStockLoaders(deps) {
  const { db, effRemaining, spoolLabel } = deps;
  /** Stock in total: spool count, value and remaining material. @returns {Record<string, any>} */
  function stockTotal() {
    const spools = db.prepare("SELECT * FROM spools WHERE status <> 'empty' AND IFNULL(is_sample, 0) = 0").all(); // samples are no stock
    const rest = spools.reduce((sum, s) => sum + (effRemaining(s) || 0), 0);
    const net = vatConfig(db).net;
    const value = spools.reduce((sum, s) => sum + (Number(usedPrice(s, net)) || 0), 0);
    const unknown = spools.filter((s) => effRemaining(s) === null).length; // their weight is missing in rest_g
    return { count: spools.length, value: Math.round(value * CENTS) / CENTS, rest_g: Math.round(rest), unknown };
  }
  /** Humidity per storage place from the log of the last poll. @returns {Record<string, any>} */
  function humidity() {
    const sensors = db.prepare('SELECT location, max_rh FROM loc_sensors ORDER BY location').all();
    const last = db.prepare('SELECT rh, temp, ts FROM humidity_log WHERE location = ? ORDER BY ts DESC LIMIT 1');
    return { items: sensors.map((s) => {
      const l = last.get(s.location);
      return { location: s.location, rh: l ? l.rh : null, temp: l ? l.temp : null, ts: l ? l.ts : null, max_rh: s.max_rh ?? null, over: !!(l && s.max_rh && l.rh > s.max_rh) };
    }) };
  }
  /** Last weighings of the scale. @returns {Record<string, any>} */
  function scale() {
    const spool = db.prepare('SELECT * FROM spools WHERE id = ?');
    const rows = db.prepare('SELECT id, ts, grams, net, spool_id, booked FROM scale_log ORDER BY id DESC LIMIT ?').all(MAX_PER_TILE);
    return { items: rows.map((r) => { const s = r.spool_id ? spool.get(r.spool_id) : null; return { ts: r.ts, grams: r.grams, net: r.net, booked: !!r.booked,
      spool_id: r.spool_id || null, label: s ? spoolLabel(s) : null }; }) };
  }
  /** Reorders that are due (minimum stock or reach). @returns {Record<string, any>} */
  function reorders() {
    const { items, used_up: usedUp = [] } = /** @type {Record<string, any>} */ (deps.orderSuggest());
    return { used_up: usedUp.length, count: items.length, items: items.slice(0, MAX_PER_TILE).map((i) => ({ label: varietyLabel(i),
      need: i.need, reason: (i.reasons || [])[0] || '', color_hex: i.color_hex || null,
      more_colors: i.more_colors || null })) };
  }
  /** Finished products below their minimum (free pieces count). @returns {Record<string, any>} */
  function finishedLow() {
    const low = productStock(db).flatMap((p) => p.variants.filter((/** @type {any} */ v) => v.low)
      .map((/** @type {any} */ v) => ({ label: [p.name, v.name].filter(Boolean).join(' · '), free: v.free, min: v.min_stock, color_hex: v.color_hex || null })));
    return { count: low.length, items: low.slice(0, MAX_PER_TILE) };
  }
  /** Printers with state and remaining time from the cached live state. @returns {Record<string, any>} */
  const printers = () => ({ items: deps.printers() });
  return { stock_total: stockTotal, humidity, scale, reorders, printers, finished_low: finishedLow };
}
