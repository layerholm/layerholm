// Core › purchasing: price history and shipping costs, shopping list with shop prices, shop search, hints on opening
// and order suggestion (see lib/core/core.js).
import { fetchShopPrice, fetchShipping } from './prices.js';
import { varietyGroupKey } from './varieties.js';
import { nameKey } from '../util/name-key.js';
import { consumedSql } from './spool-facts.js';
import { USE_MIN_DAYS, usePerDay, useWindowSql } from './use-rate.js';
import { discover, hostOf } from './shop-search.js';
import { DEFAULTS as KI_DEFAULTS } from '../ai/ai.js';
import { llmConfig, llmOn } from '../ai/llm.js';
import { DEFAULT_SPOOL_G, errorText, plural } from '../util/util.js';
import { strictNumber, toCents } from '../core/input-values.js';
import { MS_PER_HOUR, MS_PER_DAY } from '../util/time-units.js';
import { mustExist, mustChange } from '../http/http-error.js';
import { lentStillReported, lentStillSeen } from './lent-slot.js';
import { leadForSort, leadNote } from './lead-times.js';
import { cleanPackQty, packFigures, packOf } from './pack-price.js';
import { purchaseIndex } from './purchase-index.js';
import { isOn } from '../core/features.js';
import { addColorNeeds } from './color-alarms.js';
import { dropStopped, withoutStopped } from './order-stopped.js';
import { cutText } from '../../shared/cut-text.js';

/**
 * What createPriceHistory registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CorePriceHistory
 * @property {(id: number, link: number, price: number | string | null,
 *   available: number | null) => void} recordPrice Write the price of a shop link for today into the price history (one value per day).
 * @property {(l: DbRow) => number} linkNo Link number of a found shop link in the price history.
 * @property {() => import("../ai/llm.js").LlmConfig | null} llmOpts Settings of the local AI for the price query, if it is on.
 * @property {(url: string) => Promise<void>} ensureShipping Fetch the shop's shipping costs automatically (at most every 14 days, never for own entries or Amazon).
 * @property {() => DbRow[]} listShipping Shipping costs of all shops that appear in the shopping list.
 * @property {(body: JsonBody) => DbRow[]} saveShipping Enter the shipping costs of a shop or reset them (reset) to automatic.
 */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../core/types.js').JsonBody} JsonBody */
/** @typedef {import('../core/core.js').Core} Core */
/** @typedef {import('../core/core.js').DemandFn} DemandFn */

/** Available at the last check and sold out before? @param {Record<string, any>} l shop link @returns {boolean} */
const soldOutBefore = (l) => l.available === 1 && l.was === 0;
/** The first link that is back. @param {Record<string, any>[]} links @returns {{ back_link: Record<string, any>|null }} */
const backFields = (links) => ({ back_link: links.find(soldOutBefore) || null });
/** German word for a number of days. @param {number} n @returns {string} */
const dayWord = (n) => plural(n, 'Tag', 'Tage');

/**
 * Price history per shop link, further shop links and shipping costs per shop (tables price_history, shop_links, shop_shipping).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPriceHistory(core) {
  const { db, today, round2, HttpError } = core;
  const { getSettings } = core.late; //  const { getSettings } = core.late; // parts that are created only later: looked up at call time

  // Price history: one value per day and shop link
  db.exec(`CREATE TABLE IF NOT EXISTS price_history (
    shopping_id INTEGER NOT NULL, link INTEGER NOT NULL DEFAULT 1, date TEXT NOT NULL, price REAL NOT NULL, available INTEGER,
    PRIMARY KEY (shopping_id, link, date))`);
  forgetOldLinks(db);
  /**
   * Write the price of a shop link for today into the price history (one value per day).
   * @param {number} id shopping list entry
   * @param {number} link 1/2 = own links, 100 + id = found shop link
   * @param {number|string|null} price
   * @param {number|null} available 1 = available, 0 = not, null = unknown
   * @returns {void}
   */
  const recordPrice = (id, link, price, available) => {
    if (price === null || price === undefined || !Number.isFinite(Number(price))) return;
    db.prepare(`INSERT INTO price_history (shopping_id, link, date, price, available) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(shopping_id, link, date) DO UPDATE SET price = excluded.price, available = excluded.available`)
      .run(id, link, today(), round2(Number(price)), available === undefined ? null : available);
  };
  // further shop links (found via the shop search); in the price history as link number 100 + id
  db.exec(`CREATE TABLE IF NOT EXISTS shop_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT, shopping_id INTEGER NOT NULL, url TEXT NOT NULL,
    price REAL, list_price REAL, available INTEGER, prev_available INTEGER, title TEXT, gtin TEXT, error TEXT,
    checked_at TEXT, added_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (shopping_id, url))`);
  if (!db.prepare('PRAGMA table_info(shop_links)').all().some((c) => c.name === 'via')) db.exec('ALTER TABLE shop_links ADD COLUMN via TEXT');
  if (!db.prepare('PRAGMA table_info(shop_links)').all().some((c) => c.name === 'pack_qty')) db.exec('ALTER TABLE shop_links ADD COLUMN pack_qty INTEGER NOT NULL DEFAULT 1');
  /**
   * Link number of a found shop link in the price history.
   * @param {DbRow} l row from shop_links
   * @returns {number}
   */
  const linkNo = (l) => 100 + l.id;
  // local AI (Ollama) as a fallback for shops without a machine-readable price
  /** Settings of the local AI for the price query, if it is on. @returns {import('../ai/llm.js').LlmConfig|null} */
  const llmOpts = () => {
    const st = getSettings();
    if (!Number(st.price_ki ?? 1)) return null;
    const cfg = llmConfig(st, KI_DEFAULTS);
    return llmOn(cfg) ? cfg : null;
  };
  // Shipping costs per shop (domain): detected automatically (source 'auto') or entered by you ('user')
  db.exec(`CREATE TABLE IF NOT EXISTS shop_shipping (
    host TEXT PRIMARY KEY, cost REAL, free_from REAL, source TEXT NOT NULL DEFAULT 'auto', updated_at TEXT)`);
  const shippingFetching = new Set();
  /**
   * Fetch the shop's shipping costs automatically (at most every 14 days, never for own entries or Amazon).
   * @param {string} url product page
   * @returns {Promise<void>}
   */
  async function ensureShipping(url) {
    const h = hostOf(url);
    if (!h || /(^|\.)amazon\./.test(h) || shippingFetching.has(h)) return;
    const row = db.prepare('SELECT * FROM shop_shipping WHERE host = ?').get(h);
    if (row && (row.source === 'user' || (row.updated_at && Date.now() - Date.parse(row.updated_at) < 14 * MS_PER_DAY))) return;
    shippingFetching.add(h);
    try {
      const s = await fetchShipping(url);
      db.prepare(`INSERT INTO shop_shipping (host, cost, free_from, source, updated_at) VALUES (?, ?, ?, 'auto', ?)
        ON CONFLICT(host) DO UPDATE SET cost = COALESCE(excluded.cost, cost), free_from = COALESCE(excluded.free_from, free_from), updated_at = excluded.updated_at
        WHERE source = 'auto'`).run(h, s.cost, s.free_from, new Date().toISOString());
    } finally { shippingFetching.delete(h); }
  }
  /**
   * Shipping costs of all shops that appear in the shopping list.
   * @returns {DbRow[]} rows from shop_shipping (missing ones with empty values)
   */
  function listShipping() {
    const used = new Set();
    for (const r of db.prepare('SELECT url, url2 FROM shopping').all()) { if (r.url) used.add(hostOf(r.url)); if (r.url2) used.add(hostOf(r.url2)); }
    for (const r of db.prepare('SELECT url FROM shop_links WHERE shopping_id IN (SELECT id FROM shopping)').all()) used.add(hostOf(r.url));
    const rows = new Map(db.prepare('SELECT * FROM shop_shipping').all().map((r) => [r.host, r]));
    return [...used].filter((h) => h && !/(^|\.)amazon\./.test(h)).sort()
      .map((h) => rows.get(h) || { host: h, cost: null, free_from: null, source: 'auto', updated_at: null });
  }
  /**
   * Enter the shipping costs of a shop or reset them (reset) to automatic.
   * @param {JsonBody} body host, cost, free_from, reset
   * @returns {DbRow[]} all shops afterwards (listShipping)
   */
  function saveShipping(body) {
    const h = String(body.host || '').trim().toLowerCase();
    if (!h) throw new HttpError(400, 'Shop fehlt');
    if (body.reset) { db.prepare('DELETE FROM shop_shipping WHERE host = ?').run(h); return listShipping(); }
    db.prepare(`INSERT INTO shop_shipping (host, cost, free_from, source, updated_at) VALUES (?, ?, ?, 'user', ?)
      ON CONFLICT(host) DO UPDATE SET cost = excluded.cost, free_from = excluded.free_from, source = 'user', updated_at = excluded.updated_at`)
      // money: "1.234" = 1234 €, before, the thousands dot was read as a comma (F9b-04)
      .run(h, toCents(strictNumber(body.cost, 'Versandkosten', { min: 0 })), toCents(strictNumber(body.free_from, 'Versandfrei ab', { min: 0 })), new Date().toISOString());
    return listShipping();
  }

  Object.assign(core, /** @satisfies {CorePriceHistory} */ ({ recordPrice, linkNo, llmOpts, ensureShipping, listShipping, saveShipping }));
}

/**
 * What createShoppingList registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreShoppingList
 * @property {number} PRICE_EPSILON prices count as equal if they differ by less than half a cent (rounding)
 * @property {number} DEFAULT_SHIPPING_EUR estimated shipping costs if nothing is known for a shop and nothing is set
 * @property {() => object[]} listShopping Shopping list with price comparison: previous purchases, shop links including shipping, cheapest link, traffic light, price history.
 */
/**
 * What createPriceCheck registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CorePriceCheck
 * @property {({ id, onlyStale }?: { id?: number | null; onlyStale?: boolean; }) => Promise<{ checked: number; }>} checkPrices Check shop prices (one or all entries,
 *   one after another with a pause).
 */
/** Purchases with a price: 0 is the column default and means "not entered". @param {any[]} rows @returns {any[]} */
const pricedOnly = (rows) => rows.filter((r) => r.price > 0);
const CENTS = 100;
/**
 * Priced purchases of the variety, otherwise of another color; the color value also comes from purchases without a price.
 * @param {ReturnType<typeof purchaseIndex>} index
 * @param {string[]} args manufacturer, material, color
 * @returns {{ hist: any[], scope: string|null, color_hex: string|null, more_colors: string|null }}
 */
function pricedHistory(index, args) {
  const same = index.same(args);
  let hist = pricedOnly(same);
  let scope = hist.length ? 'same' : null;
  const similar = hist.length ? [] : index.similar(args);
  if (pricedOnly(similar).length) { hist = pricedOnly(similar); scope = `andere Farbe (${hist[0].color || '–'})`; }
  const color = (same.length ? same : similar).find((h) => h.color_hex);
  return { hist, scope, color_hex: color ? color.color_hex : null, more_colors: color?.more_colors || null };
}

/**
 * What an entry costs and brings, from the same fields everywhere (price of one pack, packs, rolls per pack), never from the rounded price per roll.
 * @param {DbRow} item entry of the shopping list
 * @param {Record<string, any>|null} best cheapest link (packs and pack_qty), null without a price
 * @param {Record<string, any>[]} links all links of the entry
 * @returns {{ line_total: number|null, buy_qty: number, set_size: number }} price of the whole entry, rolls that arrive, rolls per pack
 */
function purchaseFigures(item, best, links) {
  const wanted = Math.max(1, Number(item.qty) || 1);
  if (item.price !== null) return { line_total: Math.round(item.price * wanted * CENTS) / CENTS, buy_qty: wanted, set_size: 1 };
  const setSize = packOf((best ?? links[0])?.pack_qty);
  const total = best ? Math.round(best.price * best.packs * CENTS) / CENTS : null;
  return { line_total: total, buy_qty: Math.ceil(wanted / setSize) * setSize, set_size: setSize };
}

/**
 * Shopping list with shop prices: price comparison per entry, shipping, traffic light (the price query is done by createPriceCheck).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createShoppingList(core) {
  const { db, round2, linkNo, getSettings, safeJson } = core;

  // ---------- Shopping list with shop prices ----------
  /**
   * Is the entry a Bambu spool (link or manufacturer)?
   * @param {DbRow} it entry of the shopping list
   * @returns {boolean}
   */
  const isBambu = (it) => /bambulab\.com/i.test(it.url || '') || /bambu/i.test(it.manufacturer || '');
  /** Prices count as equal if they differ by less than half a cent (rounding) */
  const PRICE_EPSILON = 0.005;
  /** estimated shipping costs if nothing is known for a shop and nothing is set */
  const DEFAULT_SHIPPING_EUR = 4.95;
  /**
   * further shop links per shopping entry
   * @returns {Map<number, DbRow[]>} shopping entry → rows from shop_links
   */
  function extraLinksByItem() {
    const byItem = new Map();
    for (const link of db.prepare('SELECT * FROM shop_links ORDER BY id').all()) {
      if (!byItem.has(link.shopping_id)) byItem.set(link.shopping_id, []);
      byItem.get(link.shopping_id).push(link);
    }
    return byItem;
  }
  // Previous purchases: spools of the same variety (otherwise same manufacturer/material, other color), accessories via the expenses
  /**
   * Previous purchases of a spool variety (otherwise same manufacturer/material in another color) and stock.
   * @param {object} item entry of the shopping list (manufacturer, material, color)
   * @param {ReturnType<typeof purchaseIndex>} index
   * @returns {{hist: object[], scope: string|null, in_stock: number, color_hex: string|null}}
   */
  function spoolPurchaseHistory(item, index) {
    const args = [item.manufacturer || '', item.material || '', item.color || ''];
    return { ...pricedHistory(index, args), in_stock: index.stock(args) };
  }
  /**
   * Previous purchases: spools of the same variety, accessories via the expenses.
   * @param {object} item entry of the shopping list
   * @param {ReturnType<typeof purchaseIndex>} index
   * @returns {{hist: object[], scope: string|null, in_stock: number|null, color_hex: string|null, more_colors?: string|null}}
   */
  function purchaseHistory(item, index) {
    if (item.kind === 'spool') return spoolPurchaseHistory(item, index);
    if (!item.description) return { hist: [], scope: null, in_stock: null, color_hex: null };
    const hist = index.expenses(item.description);
    return { hist, scope: hist.length ? 'same' : null, in_stock: null, color_hex: null };
  }
  // Bambu volume discount: price of the tier reached and what is missing for the next one (all Bambu spools on the list count together)
  /**
   * Discount tier of the Bambu shop for the total quantity.
   * @param {DbRow} item entry of the shopping list
   * @param {{ min: number, price: number }[]|null} tiers discount tiers of the shop
   * @param {number} bambuQty Bambu spools on the list
   * @returns {{ tierPrice: number|null, nextTier: { min: number, price: number, missing: number }|null }}
   */
  function bambuTier(item, tiers, bambuQty) {
    if (!tiers || !tiers.length || !isBambu(item)) return { tierPrice: null, nextTier: null };
    const qty = Math.max(1, bambuQty);
    const current = [...tiers].filter((t) => t.min <= qty).pop();
    const next = tiers.find((t) => t.min > qty);
    return { tierPrice: current ? current.price : null, nextTier: next ? { min: next.min, price: next.price, missing: next.min - bambuQty } : null };
  }
  /**
   * All shop links of an entry (own links 1 and 2, found ones from 100) with price and availability.
   * @param {DbRow} item entry of the shopping list
   * @param {Map<number, DbRow[]>} extraLinks from extraLinksByItem
   * @param {number|null} tierPrice price of the tier reached
   * @returns {Record<string, any>[]} per link n, url, host, price, list_price, available, error …
   */
  function shoppingLinks(item, extraLinks, tierPrice) {
    /**
     * Shop name from an address (otherwise the address itself).
     * @param {string} u address
     * @returns {string}
     */
    const host = (u) => hostOf(u) || u || '';
    const links = [];
    if (item.url) links.push({ n: 1, url: item.url, host: host(item.url), price: tierPrice ?? item.shop_price ?? null, list_price: item.shop_list_price,
      available: item.shop_available, error: item.shop_error, title: item.shop_title, pack_qty: packOf(item.pack_qty), was: item.prev_available });
    if (item.url2) links.push({ n: 2, url: item.url2, host: host(item.url2), price: item.shop2_price ?? null, list_price: item.shop2_list_price,
      available: item.shop2_available, error: item.shop2_error, title: item.shop2_title, pack_qty: packOf(item.pack_qty2), was: item.shop2_prev_available });
    for (const l of extraLinks.get(item.id) || []) {
      links.push({ n: linkNo(l), id: l.id, extra: true, url: l.url, host: host(l.url), price: l.price ?? null, list_price: l.list_price, available: l.available,
        error: l.error, title: l.title, via: l.via, pack_qty: packOf(l.pack_qty), was: l.prev_available });
    }
    return links;
  }
  // Shipping per shop: free from order value, otherwise known costs, otherwise estimate from the settings
  /**
   * Apply the shipping costs per shop to the links and form the total price.
   * @param {Record<string, any>[]} links shop links (get ship, ship_known, total …)
   * @param {number} qty quantity
   * @param {Map<string, DbRow>} shipRows shop → shipping costs
   * @param {number} defaultShipping estimate in €
   * @param {number|null} [weightG] weight of a spool of the variety (for the kilo price)
   * @returns {void}
   */
  function applyShipping(links, qty, shipRows, defaultShipping, weightG = null) {
    for (const link of links) {
      const known = shipRows.get(link.host);
      link.ship_cost = known ? known.cost : null;
      link.free_from = known ? known.free_from : null;
      if (link.price === null) continue;
      const subtotal = link.price * Object.assign(link, packFigures(link.price, link.pack_qty, qty, weightG)).packs;
      if (link.free_from !== null && subtotal >= link.free_from - PRICE_EPSILON) { link.ship = 0; link.ship_known = true; }
      else if (link.ship_cost !== null) { link.ship = link.ship_cost; link.ship_known = true; }
      else { link.ship = defaultShipping; link.ship_known = false; }
      link.total = round2(subtotal + link.ship);
    }
  }
  /**
   * Returns the cheapest link (gets best = true if there are several)
   * @param {Record<string, any>[]} links Shop-Links samt total
   * @returns {Record<string, any>|null} cheapest link (gets best = true if there are several)
   */
  function bestLink(links) {
    const priced = links.filter((l) => l.price !== null);
    const pool = priced.some((l) => l.available !== 0) ? priced.filter((l) => l.available !== 0) : priced;
    const best = pool.length ? pool.reduce((a, b) => (b.total < a.total ? b : a)) : null;
    if (best) best.best = links.length > 1;
    return best;
  }
  // Traffic light against the last purchase, spool against spool: green = not more expensive, yellow = at most list price, red = more expensive
  /**
   * Traffic light for the price compared with the last purchase (cheaper, equal, more expensive).
   * @param {number|null} effective current price
   * @param {Record<string, any>|null} last last purchase (price, list_price)
   * @returns {'green'|'yellow'|'red'|null} null = no price or no last purchase
   */
  function priceSignal(effective, last) {
    if (effective === null || !last) return null;
    const lastList = last.list_price ?? last.price;
    if (effective <= last.price + PRICE_EPSILON) return 'green';
    return effective <= lastList + PRICE_EPSILON ? 'yellow' : 'red';
  }
  /**
   * One row of the shopping list with price comparison, shipping, traffic light and price history.
   * @param {DbRow} item entry of the shopping list
   * @param {{ index: ReturnType<typeof purchaseIndex>, bambuQty: number, extraLinks: Map<number, DbRow[]>, shipRows: Map<string, DbRow>, defaultShipping: number }}
   *   rowContext data shared by all rows
   * @returns {Record<string, any>}
   */
  function shoppingRow(item, rowContext) {
    const { index, bambuQty, extraLinks, shipRows, defaultShipping } = rowContext;
    const priceStats = index.histStat(item.id);
    const { hist, scope, in_stock, color_hex, more_colors } = purchaseHistory(item, index);
    const last = hist[0] || null, minPrice = hist.length ? Math.min(...hist.map((h) => h.price)) : null;
    const tiers = safeJson(item.shop_tiers, null);
    const { tierPrice, nextTier } = bambuTier(item, tiers, bambuQty);
    const links = shoppingLinks(item, extraLinks, tierPrice);
    applyShipping(links, Math.max(1, Number(item.qty) || 1), shipRows, defaultShipping, item.kind === 'spool' && hist[0] ? hist[0].weight_g : null);
    const best = bestLink(links);
    // One price for every comparison (traffic light, wished price, history, hints): per spool, a set divided by its size. The total is line_total.
    const shopEffective = best ? best.per_spool : null, effective = item.price ?? shopEffective;
    const targetHit = item.target_price !== null && effective !== null && effective <= item.target_price + PRICE_EPSILON;
    return {
      ...item, in_stock, color_hex, more_colors, tiers, tier_price: tierPrice, next_tier: nextTier, bambu_qty: isBambu(item) ? bambuQty : null,
      shop_effective: shopEffective, effective_price: effective, ...purchaseFigures(item, best, links), signal: priceSignal(effective, last),
      target_hit: targetHit,
      links, ...backFields(links), best_url: best ? best.url : (links[0] ? links[0].url : null), best_available: best ? best.available : item.shop_available,
      best_host: best ? best.host : null, best_ship: best ? best.ship : null, best_ship_known: best ? best.ship_known : null,
      best_free_from: best ? best.free_from : null, best_ship_cost: best ? best.ship_cost : null, default_shipping: defaultShipping,
      last_price: last ? last.price : null, last_list_price: last ? (last.list_price ?? null) : null,
      last_date: last ? last.purchase_date : null, last_shop: last ? last.shop : null, last_scope: scope, min_price: minPrice,
      hist_low: priceStats.days ? priceStats.low : null, hist_high: priceStats.days ? priceStats.high : null, hist_days: priceStats.days || 0,
    };
  }
  /** Shopping list with price comparison: previous purchases, shop links including shipping, cheapest link, traffic light, price history. @returns {object[]} */
  function listShopping() {
    const items = db.prepare(`SELECT * FROM shopping ORDER BY kind DESC, sortkey(material), sortkey(manufacturer), sortkey(color), sortkey(description)`).all();
    const rowContext = {
      index: purchaseIndex(db),
      bambuQty: items.filter((i) => i.kind === 'spool' && isBambu(i)).reduce((s, i) => s + (i.qty || 1), 0),
      shipRows: new Map(db.prepare('SELECT * FROM shop_shipping').all().map((r) => [r.host, r])),
      defaultShipping: Number(getSettings().default_shipping ?? DEFAULT_SHIPPING_EUR) || 0,
      extraLinks: extraLinksByItem(),
    };
    return items.map((item) => shoppingRow(item, rowContext));
  }

  Object.assign(core, /** @satisfies {CoreShoppingList} */ ({ PRICE_EPSILON, DEFAULT_SHIPPING_EUR, listShopping }));
}

/** Columns a price check fills per own link of an entry (link number in the price history → columns). */
const CHECKED_COLUMNS = {
  1: ['url', 'shop_price', 'shop_list_price', 'shop_available', 'prev_available', 'shop_title', 'shop_error', 'shop_tiers', 'shop_checked_at'],
  2: ['url2', 'shop2_price', 'shop2_list_price', 'shop2_available', 'shop2_prev_available', 'shop2_title', 'shop2_error', 'shop_checked_at'],
};
/** Pack size field that belongs to each own link */
const LINK_PACKS = { url: 'pack_qty', url2: 'pack_qty2' };
/**
 * A new link is a new offer: without a pack size in the same save it counts as one spool.
 * @param {Record<string, any>} rec fields about to be written (is adjusted)
 * @param {Record<string, any>} existing entry as stored
 * @returns {void}
 */
export function newLinkPack(rec, existing) {
  for (const [url, pack] of Object.entries(LINK_PACKS)) if (url in rec && (rec[url] || '') !== (existing[url] || '')) rec[pack] ??= 1;
}

/**
 * An entry that was added a second time goes into the one on the list. Only a new link changes a pack size: the window of a new
 * entry always sends 1.
 * @param {Core['db']} db
 * @param {Record<string, any>} rec the second entry
 * @param {Record<string, any>} existing entry as stored
 * @returns {void}
 */
export function addToShoppingEntry(db, rec, existing) {
  const links = /** @type {Record<string, any>} */ ({ url: rec.url ?? existing.url, url2: rec.url2 ?? existing.url2 });
  newLinkPack(links, existing);
  const [pack, pack2] = Object.values(LINK_PACKS).map((field) => (links[field] ? rec[field] ?? links[field] : null)); // null = keep
  db.prepare(`UPDATE shopping SET qty = qty + ?, url = ?, url2 = ?, price = COALESCE(?, price), notes = COALESCE(?, notes),
    pack_qty = COALESCE(?, pack_qty), pack_qty2 = COALESCE(?, pack_qty2) WHERE id = ?`)
    .run(rec.qty, links.url, links.url2, rec.price ?? null, rec.notes ?? null, pack, pack2, existing.id);
  if (rec.price === null || rec.price === undefined) return;
  db.prepare('UPDATE shopping SET vat_mode = ?, vat_pct = ?, price_net = ? WHERE id = ?')
    .run(rec.vat_mode ?? null, rec.vat_pct ?? null, rec.price_net ?? null, existing.id);
}

/**
 * A changed or removed link loses the price, title, availability and history of the old shop, whatever way changed it.
 * @param {Core['db']} db
 * @returns {void}
 */
function forgetOldLinks(db) {
  for (const [link, [url, ...filled]] of Object.entries(CHECKED_COLUMNS)) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS shopping_new_link${link} AFTER UPDATE OF ${url} ON shopping WHEN IFNULL(OLD.${url},'') <> IFNULL(NEW.${url},'')
      BEGIN UPDATE shopping SET ${filled.map((c) => `${c} = NULL`).join(', ')} WHERE id = NEW.id;
      DELETE FROM price_history WHERE shopping_id = NEW.id AND link = ${link}; END`);
  }
}

/**
 * Price check of the shopping list: query all shop links one after another (with a pause), catch up on shipping costs,
 * in the background every 30 minutes the outdated entries.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPriceCheck(core) {
  const { db, recordPrice, linkNo, llmOpts, ensureShipping, getSettings } = core;
  const { checkPriceAlerts } = core.late; //  const { checkPriceAlerts } = core.late; // part that is created only later: looked up at call time

  // Pause between two queries in the same run – shops should not take us for an attack
  const PRICE_REQUEST_GAP_MS = 400;
  const PRICE_CHECK_DEFAULT_HOURS = 6;
  /** Short pause between two shop queries. @returns {Promise<void>} */
  const pricePause = () => new Promise((ok) => setTimeout(ok, PRICE_REQUEST_GAP_MS));
  /** A failed query says nothing about list and tier prices: the stored ones stay. @param {{ error?: string|null }} res @returns {number} */
  const failed = (res) => (res.error ? 1 : 0);
  /**
   * undefined (shop says nothing) → null, otherwise 0/1
   * @param {{ available?: number|null }} res result of the price query
   * @returns {number|null}
   */
  const availOrNull = (res) => (res.available === undefined ? null : res.available);
  /**
   * Shopping entries with a shop link that are to be checked.
   * @param {number|null} id only this entry
   * @param {boolean} onlyStale only entries whose last check is older than the setting "at most every … hours"
   * @returns {object[]}
   */
  function priceCheckRows(id, onlyStale) {
    const maxAge = Number(getSettings().price_check_hours || PRICE_CHECK_DEFAULT_HOURS) * MS_PER_HOUR;
    return db.prepare(`SELECT * FROM shopping WHERE (url IS NOT NULL AND url <> '') OR (url2 IS NOT NULL AND url2 <> '')
      OR id IN (SELECT shopping_id FROM shop_links)`).all()
      .filter((r) => (id ? r.id === id : true))
      .filter((r) => !onlyStale || !r.shop_checked_at || Date.now() - Date.parse(r.shop_checked_at) > maxAge);
  }
  /**
   * Check the main link (url) of an entry; without a link only note "checked".
   * @param {DbRow} r shopping entry
   * @param {string} now time of the check (ISO)
   * @param {object|null} llm AI settings for shops without a machine-readable price
   * @returns {Promise<void>}
   */
  async function checkMainLink(r, now, llm) {
    if (!r.url) { db.prepare('UPDATE shopping SET shop_checked_at = ? WHERE id = ?').run(now, r.id); return; }
    const res = await fetchShopPrice(r.url, { llm });
    const done = db.prepare(`UPDATE shopping SET shop_checked_at = ?, shop_error = ?, shop_price = COALESCE(?, shop_price),
      shop_list_price = CASE WHEN ? THEN shop_list_price ELSE ? END, prev_available = shop_available, shop_available = COALESCE(?, shop_available),
      shop_tiers = CASE WHEN ? THEN shop_tiers ELSE ? END, shop_title = COALESCE(?, shop_title) WHERE id = ? AND url = ?`)
      .run(now, res.error || null, res.price ?? null, failed(res), res.list_price ?? null,
        availOrNull(res), failed(res), res.tiers ? JSON.stringify(res.tiers) : null, res.title || null, r.id, r.url);
    if (done.changes) recordPrice(r.id, 1, res.price, res.available);
    await pricePause();
  }
  /**
   * Check the second link (url2) of an entry.
   * @param {DbRow} r shopping entry
   * @param {object|null} llm AI settings
   * @returns {Promise<void>}
   */
  async function checkSecondLink(r, llm) {
    if (!r.url2) return;
    const res = await fetchShopPrice(r.url2, { llm });
    const done = db.prepare(`UPDATE shopping SET shop2_error = ?, shop2_price = COALESCE(?, shop2_price),
      shop2_list_price = CASE WHEN ? THEN shop2_list_price ELSE ? END,
      shop2_prev_available = shop2_available, shop2_available = COALESCE(?, shop2_available), shop2_title = COALESCE(?, shop2_title) WHERE id = ? AND url2 = ?`)
      .run(res.error || null, res.price ?? null, failed(res), res.list_price ?? null, availOrNull(res), res.title || null, r.id, r.url2);
    if (done.changes) recordPrice(r.id, 2, res.price, res.available);
    await pricePause();
  }
  /**
   * Check further shop links of an entry (not Amazon: there only the link).
   * @param {object} r shopping entry
   * @param {string} now time of the check (ISO)
   * @param {object|null} llm AI settings
   * @returns {Promise<void>}
   */
  async function checkExtraLinks(r, now, llm) {
    for (const l of db.prepare('SELECT * FROM shop_links WHERE shopping_id = ?').all(r.id)) {
      if (/(^|\.)amazon\.|amzn\./i.test(hostOf(l.url))) continue;
      const rl = await fetchShopPrice(l.url, { llm });
      db.prepare(`UPDATE shop_links SET checked_at = ?, error = ?, price = COALESCE(?, price), list_price = CASE WHEN ? THEN list_price ELSE ? END,
        prev_available = available, available = COALESCE(?, available), title = COALESCE(?, title), gtin = COALESCE(?, gtin),
        via = CASE WHEN ? IS NOT NULL THEN ? ELSE via END WHERE id = ?`)
        .run(now, rl.error || null, rl.price ?? null, failed(rl), rl.list_price ?? null, availOrNull(rl),
          rl.title || null, rl.gtin || null, rl.price ?? null, rl.via || 'shop', l.id);
      recordPrice(r.id, linkNo(l), rl.price, rl.available);
      await pricePause();
    }
  }
  /**
   * Check one shopping entry: shipping costs of the shops, then all links one after another.
   * @param {object} r shopping entry
   * @returns {Promise<void>}
   */
  async function checkShoppingItem(r) {
    const now = new Date().toISOString();
    const llm = llmOpts();
    for (const u of [r.url, r.url2, ...db.prepare('SELECT url FROM shop_links WHERE shopping_id = ?').all(r.id).map((l) => l.url)]) {
      // shipping costs are only a bonus – if fetching fails, the estimate from the settings applies
      if (u) await ensureShipping(u).catch(() => {}); // then the estimate applies
    }
    await checkMainLink(r, now, llm);
    await checkSecondLink(r, llm);
    await checkExtraLinks(r, now, llm);
  }
  let checking = null;
  /**
   * Check shop prices (one or all entries, one after another with a pause).
   * @param {{id?: number|null, onlyStale?: boolean}} [opts]
   * @returns {Promise<{checked: number}>}
   */
  async function checkPrices({ id = null, onlyStale = false } = {}) {
    // a check is already running: wait; if it was about a specific entry, check it specifically afterwards
    // (the background check takes only outdated entries – otherwise it would say "checked" without it having been its turn)
    if (checking) { const r = await checking; return id ? checkPrices({ id, onlyStale }) : r; }
    checking = (async () => {
      const rows = priceCheckRows(id, onlyStale);
      for (const r of rows) await checkShoppingItem(r);
      return { checked: rows.length };
    })();
    try { return await checking; } finally { checking = null; }
  }

  // Price check in the background, also when the app is not open (interval: setting "at most every … hours")
  /** Timer of the price check: fetch outdated prices again one after another. @returns {Promise<void>} */
  async function priceTick() {
    try {
      if (!Number(getSettings().price_check_enabled ?? 1) || !isOn(getSettings(), 'shopping')) return; // shopping off: no visit to any shop
      const r = await checkPrices({ onlyStale: true });
      if (r.checked) { console.log(`Preisprüfung: ${r.checked} ${plural(r.checked, 'Eintrag', 'Einträge')} geprüft`); await checkPriceAlerts(); }
    } catch (e) { console.error('Preisprüfung fehlgeschlagen:', errorText(e)); }
  }
  setTimeout(priceTick, 2 * 60 * 1000).unref();
  setInterval(priceTick, 30 * 60 * 1000).unref();

  Object.assign(core, /** @satisfies {CorePriceCheck} */ ({ checkPrices }));
}

/**
 * Sort shop hits, attach links to an article and save.
 * Returns: shipSearchResults, addLinks.
 * @param {{ db: Core['db'], PRICE_EPSILON: Core['PRICE_EPSILON'], round2: Core['round2'], getRow: Core['getRow'], transaction: Core['transaction'],
 *   recordPrice: Core['recordPrice'], linkNo: Core['linkNo'] }} deps what is needed from the main part
 */
export function createShopLinks(deps) {
  const { db, PRICE_EPSILON, round2, getRow, transaction, recordPrice, linkNo } = deps;
  /**
   * Shipping and total price per hit of the shop search (free from order value, known costs, otherwise estimate).
   * @param {object[]} results hits (are supplemented: free_from, ship, ship_known, total)
   * @param {number} qty quantity
   * @param {number} defaultShipping estimate
   * @returns {void}
   */
  function shipSearchResults(results, qty, defaultShipping) {
    for (const r of results) {
      const s = db.prepare('SELECT * FROM shop_shipping WHERE host = ?').get(r.host);
      r.free_from = s ? s.free_from : null;
      if (r.price === null) continue;
      const sub = r.price * Math.ceil(qty / (r.pack_qty || 1));
      if (r.free_from !== null && sub >= r.free_from - PRICE_EPSILON) { r.ship = 0; r.ship_known = true; }
      else if (s && s.cost !== null) { r.ship = s.cost; r.ship_known = true; }
      else { r.ship = defaultShipping; r.ship_known = false; }
      r.total = round2(sub + r.ship);
    }
  }
  /**
   * Adopt found shop links (at most 30, own links and already existing ones stay).
   * @param {number} id shopping entry
   * @param {JsonBody} body links: hits of the shop search
   * @returns {{ added: number }}
   */
  function addLinks(id, body) {
    const it = mustExist(getRow('shopping', id), 'Nicht gefunden');
    const list = (Array.isArray(body.links) ? body.links : []).filter((l) => l && /^https?:\/\//i.test(String(l.url || ''))).slice(0, 30);
    const ins = db.prepare(`INSERT INTO shop_links (shopping_id, url, price, list_price, available, title, gtin, error, checked_at, pack_qty)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(shopping_id, url) DO NOTHING`);
    let added = 0;
    transaction(() => {
      for (const l of list) {
        const url = cutText(String(l.url).trim(), 1000);
        if (url !== it.url && url !== it.url2 && insertShopLink(ins, id, url, l)) added++;
      }
    });
    return { added };
  }
  /** Number to 2 decimal places, empty/invalid = null. @param {any} v @returns {number|null} */
  const numOrNull = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : round2(Number(v)));
  /**
   * Create a found shop link (already existing ones stay unchanged) and write its price into the history.
   * @param {import('../core/types.js').DbStatement} ins prepared INSERT … ON CONFLICT DO NOTHING
   * @param {number} id shopping entry
   * @param {string} url cleaned link
   * @param {DbRow} l hit of the shop search (price, list_price, available, title, gtin, error)
   * @returns {boolean} true if newly created
   */
  function insertShopLink(ins, id, url, l) {
    const price = numOrNull(l.price);
    const info = ins.run(id, url, price, numOrNull(l.list_price), l.available === 0 || l.available === 1 ? l.available : null,
      l.title ? cutText(String(l.title), 300) : null, l.gtin ? cutText(String(l.gtin), 20) : null,
      l.error ? cutText(String(l.error), 200) : null, price !== null || l.error ? new Date().toISOString() : null, packOf(l.pack_qty));
    if (!info.changes) return false;
    const row = db.prepare('SELECT id FROM shop_links WHERE shopping_id = ? AND url = ?').get(id, url);
    if (price !== null) recordPrice(id, linkNo(row), price, l.available ?? null);
    return true;
  }

  return { shipSearchResults, addLinks };
}

/**
 * What createShopSearch registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreShopSearch
 * @property {(id: number, body: JsonBody) => Promise<{ ref: object; results: Record<string, any>[]; warning: string | null; qty?: number;
 *   }>} findShops Search further shops for an entry of the shopping list; hits including shipping, reliable and cheap ones first.
 * @property {(id: number, body: JsonBody) => { added: number; }} addLinks Adopt found shop links (at most 30, own links and already existing ones stay).
 * @property {(id: number, linkId: number) => { ok: boolean; }} removeLink Delete a found shop link including its price history.
 * @property {(id: number, linkId: number, body: JsonBody) => { ok: boolean, pack_qty: number }} setLinkPack Change the pack size (set) of a found shop link.
 * @property {() => Promise<{ deals: Record<string, any>[]; back_in_stock: Record<string, any>[]; warranties: DbRow[]; lent_still: object[]; }>} getAlerts Hints on opening: offers,
 *   back in stock, expiring warranties – immediately from the saved state.
 * @property {(id: number) => { ok: boolean; }} snooze Hide the price hint of an entry until tomorrow.
 * @property {(id: number) => { ok: boolean; }} dismiss Hide the price hint until the price changes.
 * @property {(id: number) => { ok: boolean; }} dismissWarranty Hide the warranty hint of an expense.
 * @property {(id: number) => { ok: boolean; }} seenLent The notice about a lent spool was shown.
 */
/**
 * Shop search: find further shops for an entry, add and remove links.
 * Also the hints on opening the app (warranty, price alert …).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createShopSearch(core) {
  const {
    getRow, HttpError, db, round2, transaction, today, recordPrice, linkNo, ensureShipping, addDays, getSettings, PRICE_EPSILON, DEFAULT_SHIPPING_EUR, listShopping,
    checkPrices,
  } = core;

  // ---------- Shop search ----------
  /**
   * Search further shops for an entry of the shopping list; hits including shipping, reliable and cheap ones first.
   * @param {number} id shopping entry
   * @param {JsonBody} body url = manufacturer link (optional)
   * @returns {Promise<{ ref: object, results: Record<string, any>[], warning: string|null, qty?: number }>}
   */
  async function findShops(id, body) {
    const it = mustExist(getRow('shopping', id), 'Nicht gefunden');
    const src = String(body.url || '').trim() || null;
    if (src && !/^https?:\/\//i.test(src)) throw new HttpError(400, 'Der Herstellerlink muss mit https:// oder http:// beginnen');
    const known = [it.url, it.url2, ...db.prepare('SELECT url FROM shop_links WHERE shopping_id = ?').all(id).map((l) => l.url)];
    /** @type {{ ref: object, results: Record<string, any>[], warning: string|null, qty?: number }} */ let out;
    try {
      out = await discover(it, { srcUrl: src, knownUrls: known });
    } catch (e) { throw new HttpError(502, e.message || 'Suche fehlgeschlagen'); }
    // add shipping so that the total price is comparable (if fetching fails, the estimate applies)
    await Promise.all(out.results.filter((r) => r.price !== null).map((r) => ensureShipping(r.url).catch(() => {}))); // then the estimate applies
    const qty = Math.max(1, Number(it.qty) || 1);
    shipSearchResults(out.results, qty, Number(getSettings().default_shipping ?? DEFAULT_SHIPPING_EUR) || 0);
    out.results.sort((a, b) => (MATCH_RANK[a.match] - MATCH_RANK[b.match]) || ((a.total ?? 1e9) - (b.total ?? 1e9)));
    out.qty = qty;
    return out;
  }
  // Shop search hits: reliable before "fits" before "check"
  const MATCH_RANK = { sure: 0, fits: 1, check: 2 };
  const { shipSearchResults, addLinks } = createShopLinks({ db, PRICE_EPSILON, round2, getRow, transaction, recordPrice, linkNo });
  /**
   * Delete a found shop link including its price history.
   * @param {number} id shopping entry
   * @param {number} linkId row in shop_links
   * @returns {{ ok: boolean }}
   */
  function removeLink(id, linkId) {
    const info = db.prepare('DELETE FROM shop_links WHERE id = ? AND shopping_id = ?').run(linkId, id);
    if (!info.changes) throw new HttpError(404, 'Link nicht gefunden');
    db.prepare('DELETE FROM price_history WHERE shopping_id = ? AND link = ?').run(id, 100 + linkId);
    return { ok: true };
  }

  /**
   * Change the pack size of a found shop link (set with several spools).
   * @param {number} id shopping entry
   * @param {number} linkId row in shop_links
   * @param {JsonBody} body pack_qty: spools per pack
   * @returns {{ ok: boolean, pack_qty: number }}
   */
  function setLinkPack(id, linkId, body) {
    const packQty = cleanPackQty(body.pack_qty, 'pack_qty', HttpError);
    if (!db.prepare('UPDATE shop_links SET pack_qty = ? WHERE id = ? AND shopping_id = ?').run(packQty, linkId, id).changes) throw new HttpError(404, 'Link nicht gefunden');
    return { ok: true, pack_qty: packQty };
  }

  // ---------- Hints on opening ----------
  /**
   * Hints on opening: offers, back in stock, expiring warranties – immediately from the saved state.
   * Outdated prices are only triggered in the background (before, the answer waited up to 45 s for them, and
   * the app hung on opening). New hits appear on the next opening or arrive as a message via checkPriceAlerts.
   * @returns {Promise<{ deals: Record<string, any>[], back_in_stock: Record<string, any>[], warranties: DbRow[], lent_still: object[] }>}
   */
  async function getAlerts() {
    const st = getSettings();
    if (Number(st.price_check_enabled ?? 1)) checkPrices({ onlyStale: true }).catch((e) => console.error('Preisprüfung fehlgeschlagen:', errorText(e)));
    const t = today();
    const deals = [], back = [];
    for (const it of listShopping()) {
      if (it.snooze_until && it.snooze_until > t) continue;
      const eff = it.effective_price;
      if (it.dismissed_price !== null && eff !== null && Math.abs(it.dismissed_price - eff) < 0.005) continue;
      if (it.signal === 'green' || it.target_hit) deals.push(it);
      else if (it.back_link) back.push(it);
    }
    const dismissed = new Set(db.prepare("SELECT key FROM alert_state WHERE key LIKE 'w:%'").all().map((r) => r.key));
    const warranties = db.prepare(`SELECT id, description, date, warranty_until, order_no, shop FROM expenses
      WHERE warranty_until IS NOT NULL AND warranty_until >= ? AND warranty_until <= ? ORDER BY warranty_until`).all(t, addDays(t, 30))
      .filter((w) => !dismissed.has(`w:${w.id}:${w.warranty_until}`));
    return { deals, back_in_stock: back, warranties, lent_still: lentStillReported(db) };
  }
  /**
   * Hide the price hint of an entry until tomorrow.
   * @param {number} id shopping entry
   * @returns {{ ok: boolean }}
   */
  function snooze(id) {
    mustChange(db.prepare('UPDATE shopping SET snooze_until = ? WHERE id = ?').run(addDays(today(), 1), id), 'Nicht gefunden');
    return { ok: true };
  }
  /**
   * Hide the price hint until the price changes.
   * @param {number} id shopping entry
   * @returns {{ ok: boolean }}
   */
  function dismiss(id) {
    const it = mustExist(listShopping().find((x) => x.id === id), 'Nicht gefunden');
    db.prepare('UPDATE shopping SET dismissed_price = ? WHERE id = ?').run(it.effective_price, id);
    return { ok: true };
  }
  /**
   * Hide the warranty hint of an expense.
   * @param {number} id expense
   * @returns {{ ok: boolean }}
   */
  function dismissWarranty(id) {
    const e = mustExist(getRow('expenses', id), 'Nicht gefunden');
    db.prepare('INSERT OR REPLACE INTO alert_state (key, value) VALUES (?, ?)').run(`w:${id}:${e.warranty_until}`, today());
    return { ok: true };
  }

  /** The notice about a lent spool the printer still reports was shown. @param {number} id spool */
  const seenLent = (id) => lentStillSeen(db, id);
  Object.assign(core, /** @satisfies {CoreShopSearch} */ ({ findShops, addLinks, removeLink, setLinkPack, getAlerts, snooze, dismiss, dismissWarranty, seenLent }));
}

/**
 * What createOrderSuggestion registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreOrderSuggestion
 * @property {() => { lead_days: number; items: object[]; stopped: object[]; used_up: object[]; }} orderSuggest Order suggestion: what is missing, where bought
 *   last/cheapest; stopped = varieties nobody wants to buy again (order-stopped.js).
 */
/**
 * First spool per variety in the given order (same spelling rule as varietyWhere in SQL: namekey of each field, no trimming).
 * @param {DbRow[]} spools
 * @returns {(manufacturer: unknown, material: unknown, color: unknown) => DbRow|undefined}
 */
function firstByVariety(spools) {
  /** Key of manufacturer, material and color as SQL compares them. @param {unknown[]} parts */
  const key = (...parts) => JSON.stringify(parts.map(nameKey)), map = new Map();
  for (const s of spools.filter((x) => x.manufacturer !== null && x.material !== null)) {
    const own = key(s.manufacturer, s.material, s.color ?? '');
    if (!map.has(own)) map.set(own, s);
  }
  return (manufacturer, material, color) => map.get(key(manufacturer, material, color));
}

/**
 * Delivery time of a variety, the profiles read once.
 * @param {import('../core/types.js').Db} db
 * @param {{ suppliersFor: (row: any) => any[], shopText: unknown, fallback: number }} rest
 * @returns {(label: any) => { days: number, source: string }}
 */
function leadLookup(db, { suppliersFor, shopText, fallback }) {
  const sortOf = firstByVariety(db.prepare('SELECT manufacturer, material, color, lead_days FROM sorts ORDER BY id').all());
  return (label) => leadForSort(suppliersFor, label, { shopText, fallback, sort: sortOf(label.manufacturer, label.material, label.color) });
}

/** Days a used-up variety without a minimum stock is offered for buying again. */
const USED_UP_DAYS = 90;
/**
 * Varieties whose last spool was used up lately and that have no minimum stock: they raise no suggestion, yet the way back to buying them is shown.
 * A minimum of 0 (special variety) keeps them away, as do stock, goods on the way and the shopping list (`covered`).
 * @param {import('../core/types.js').Db} db
 * @param {{ has: (key: string) => boolean }[]} covered
 * @returns {(Record<string, any> & { key: string })[]} newest first
 */
function usedUpVarieties(db, covered) {
  const decided = new Set(db.prepare('SELECT manufacturer, material, color FROM sorts WHERE min_stock IS NOT NULL').all().map(varietyGroupKey));
  const rows = db.prepare(`SELECT manufacturer, material, color, color_hex, more_colors FROM spools WHERE status = 'empty' AND COALESCE(is_sample, 0) = 0
    AND emptied_at >= date('now', local_offset(), '-${USED_UP_DAYS} days') ORDER BY emptied_at DESC, id DESC`).all();
  const found = new Map();
  for (const s of rows) {
    const key = varietyGroupKey(s);
    if (!found.has(key) && !decided.has(key) && !covered.some((set) => set.has(key))) found.set(key, { key, ...s, color: s.color || '' });
  }
  return [...found.values()];
}

/**
 * Order suggestion: what is missing, where bought last/cheapest.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createOrderSuggestion(core) {
  const { db, effRemaining, getSettings } = core;
  // ---------- Order suggestion: what is missing, where bought last/cheapest ----------
  // Need = minimum stock not reached or range tight; what is already in inbound or on the shopping list is subtracted.
  const ORDER_LEAD_DEFAULT_DAYS = 21, ORDER_LEAD_MIN_DAYS = 3;
  // Consumption per day: estimate after 14 days of history at the earliest, count at most the last 90 days
  const SUPPLIER_HISTORY_LIMIT = 40;
  /**
   * Key of a spool variety (lowercase).
   * @param {any} manufacturer
   * @param {any} material
   * @param {any} color
   * @returns {string} „hersteller|material|farbe“
   */
  const sortKey3 = (manufacturer, material, color) => varietyGroupKey({ manufacturer, material, color });
  /**
   * Variety key of a spool (manufacturer|material|color).
   * @param {DbRow} s spool
   * @returns {string}
   */
  const spoolSortKey = (s) => sortKey3(s.manufacturer, s.material, s.color);
  /**
   * Add a number up in a map.
   * @param {Map<string, number>} map
   * @param {string} key
   * @param {number} n
   * @returns {Map<string, number>} the same Map
   */
  const addTo = (map, key, n) => map.set(key, (map.get(key) || 0) + n);
  // Stock per variety: spools in total, of which new, remainder in grams (unknown remainder counts as half a spool)
  /**
   * Stock per variety: number of spools, of which new, and remaining amount.
   * @param {DbRow[]} active non-empty spools
   * @returns {{ have: Map<string, number>, haveNew: Map<string, number>, remaining: Map<string, number> }}
   */
  function stockBySort(active) {
    const have = new Map(), haveNew = new Map(), remaining = new Map();
    for (const s of active) {
      const key = spoolSortKey(s);
      addTo(have, key, 1);
      if (s.status === 'new') addTo(haveNew, key, 1);
      addTo(remaining, key, effRemaining(s) ?? (s.weight_g || DEFAULT_SPOOL_G) / 2);
    }
    return { have, haveNew, remaining };
  }
  // already on the way (inbound)
  /**
   * Returns variety → spools in inbound.
   * @returns {Map<string, number>} variety → spools in inbound
   */
  function incomingBySort() {
    const incoming = new Map();
    let rows = /** @type {Record<string, any>[]} */ ([]);
    try { rows = db.prepare('SELECT draft FROM incoming').all(); } catch { /* table missing (incoming never used) */ }
    for (const row of rows) {
      let draft;
      try { draft = JSON.parse(row.draft); } catch { continue; } // a broken draft does not count
      const spools = ((draft && draft.items) || []).filter((it) => it.kind === 'spool');
      for (const it of spools) addTo(incoming, sortKey3(it.manufacturer, it.material, it.color), Math.max(1, Math.round(Number(it.qty) || 1)));
    }
    return incoming;
  }
  // already on the shopping list (without wish list)
  /**
   * Returns variety → spools on the shopping list.
   * @returns {Map<string, number>} variety → spools on the shopping list
   */
  function onListBySort() {
    const onList = new Map();
    for (const it of db.prepare("SELECT * FROM shopping WHERE kind = 'spool' AND COALESCE(wish, 0) = 0").all()) addTo(onList, sortKey3(it.manufacturer, it.material,
      it.color), it.qty || 1);
    return onList;
  }
  // Consumption per variety in g/day, without samples (empty as long as the history is younger than 14 days); rate as in use-rate.js
  /**
   * Returns variety → grams per day.
   * @returns {Map<string, number>} variety → grams per day
   */
  function usagePerDayBySort() {
    const firstLog = db.prepare('SELECT MIN(date) AS d FROM usage_log').get().d, used = new Map();
    if (!firstLog || (Date.now() - Date.parse(firstLog)) / MS_PER_DAY < USE_MIN_DAYS) return used;
    for (const u of db.prepare(`SELECT s.manufacturer, s.material, COALESCE(s.color,'') AS color, -SUM(u.delta_g) AS g, MIN(u.date) AS first FROM usage_log u
      JOIN spool_facts s ON s.id = u.spool_id WHERE ${consumedSql(db, 'u.')} AND s.is_sample IS NOT 1 AND ${useWindowSql('u.date')} GROUP BY 1,2,3`).all()) {
      const key = sortKey3(u.manufacturer, u.material, u.color), sum = used.get(key) || { g: 0, first: u.first };
      used.set(key, { g: sum.g + u.g, first: u.first < sum.first ? u.first : sum.first }); // two spellings add up
    }
    return new Map([...used].map(([key, u]) => [key, usePerDay(u.g, u.first)]));
  }
  // Suppliers per variety from the purchase history: shop, last price, cheapest price
  /**
   * Returns cheapest last price first.
   * @param {Record<string, any>} row variety (manufacturer, material, color)
   * @param {ReturnType<typeof purchaseIndex>} [index] shared by the rows of one request
   * @returns {{ shop: string, last_price: number, last_date: string, min_price: number, n: number }[]} cheapest last price first
   */
  function suppliersFor(row, index = purchaseIndex(db)) {
    const hist = index.same([row.manufacturer, row.material, row.color || '']).filter((h) => h.price > 0).slice(0, SUPPLIER_HISTORY_LIMIT);
    const shops = new Map();
    for (const h of hist) {
      const shop = h.shop || 'unbekannt';
      const entry = shops.get(shop) || { shop, last_price: h.price, last_date: h.purchase_date, min_price: h.price, n: 0 };
      entry.n++;
      entry.min_price = Math.min(entry.min_price, h.price);
      shops.set(shop, entry);
    }
    return [...shops.values()].sort((a, b) => a.last_price - b.last_price);
  }
  /**
   * Need from the minimum stock per variety.
   * @param {DemandFn} add
   * @param {ReturnType<typeof stockBySort>} stock
   * @param {Map<string, number>} incoming
   * @param {Map<string, number>} onList
   * @returns {void}
   */
  function addMinStockNeeds(add, stock, incoming, onList) {
    for (const sort of db.prepare('SELECT * FROM sorts WHERE min_stock IS NOT NULL AND min_stock > 0').all()) {
      const key = sortKey3(sort.manufacturer, sort.material, sort.color);
      const count = (stock.have.get(key) || 0) + (incoming.get(key) || 0) + (onList.get(key) || 0);
      if (count >= sort.min_stock) continue;
      add(key, { manufacturer: sort.manufacturer, material: sort.material, color: sort.color || '' }, sort.min_stock - count,
        `Mindestbestand ${sort.min_stock}, da sind ${stock.have.get(key) || 0}`);
    }
  }
  /**
   * Need from the range: varieties that would be empty before the next delivery, without a new spool and with nothing inbound or on the list.
   * @param {DemandFn} add
   * @param {{ bySort: Map<string, DbRow>, stock: ReturnType<typeof stockBySort>, incoming: Map<string, number>, onList: Map<string, number>, lead: any }} ctx
   * @returns {void}
   */
  function addRangeNeeds(add, { bySort, stock, incoming, onList, lead: leadOf }) {
    const latest = firstByVariety(db.prepare('SELECT manufacturer, material, color FROM spools ORDER BY id DESC').all());
    for (const [key, gramsPerDay] of usagePerDayBySort()) {
      if (gramsPerDay <= 0) continue;
      const days = Math.round((stock.remaining.get(key) || 0) / gramsPerDay);
      const [manufacturer, material, color] = key.split('|');
      const lead = leadOf({ manufacturer, material, color });
      if (days > lead.days || (stock.haveNew.get(key) || 0) > 0 || (incoming.get(key) || 0) > 0 || (onList.get(key) || 0) > 0) continue;
      const spool = bySort.get(key) || latest(manufacturer, material, color);
      if (!spool) continue;
      add(key, { manufacturer: spool.manufacturer, material: spool.material, color: spool.color || '' }, 1,
        `reicht nur noch ~${days} ${dayWord(days)} (${Math.round(gramsPerDay * 7)} g/Woche)${leadNote(lead)}`, { days, lead_days: lead.days, lead_source: lead.source });
    }
  }
  /**
   * Order suggestion: what is missing, where bought last/cheapest. Need = minimum stock not reached or range tight, minus inbound and shopping list.
   * @returns {{ lead_days: number, items: object[], stopped: object[], used_up: object[] }}
   */
  function orderSuggest() {
    const leadDays = Math.max(ORDER_LEAD_MIN_DAYS, Number(getSettings().order_lead_days) || ORDER_LEAD_DEFAULT_DAYS);
    const active = db.prepare("SELECT * FROM spools WHERE status <> 'empty' AND COALESCE(is_sample, 0) = 0").all();
    const stock = stockBySort(active), incoming = incomingBySort(), onList = onListBySort();
    const bySort = new Map(active.toReversed().map((s) => [spoolSortKey(s), s])); // first spool of each variety, once: a search per variety is slow
    const rows = new Map();
  /** Record the need of a variety (largest need wins; extra = further fields of the row, e.g. days). @type {DemandFn} */
    const add = (key, label, need, reason, extra = {}) => {
      const row = rows.get(key) || { key, ...label, need: 0, reasons: [] };
      row.need = Math.max(row.need, need);
      row.reasons.push(reason);
      Object.assign(row, extra);
      rows.set(key, row);
    };
    addMinStockNeeds(add, stock, incoming, onList);
    const index = purchaseIndex(db);
    const lead = leadLookup(db, { suppliersFor: (row) => suppliersFor(row, index), shopText: getSettings().shop_lead_days, fallback: leadDays });
    addRangeNeeds(add, { bySort, stock, incoming, onList, lead }); addColorNeeds({ db, settings: getSettings(), active, rows: dropStopped(db, rows), effRemaining, add });
    const items = [...rows.values()].map((row) => {
      const suppliers = suppliersFor(row, index);
      return { ...row, suppliers, best: suppliers[0] || null, color_hex: bySort.get(row.key)?.color_hex || row.color_hex || null, more_colors: bySort.get(row.key)?.more_colors };
    });
    return { lead_days: leadDays, ...withoutStopped(db, items.sort((a, b) => (a.best ? a.best.shop : '~').localeCompare(b.best ? b.best.shop : '~'))),
      used_up: withoutStopped(db, usedUpVarieties(db, [rows, stock.have, incoming, onList])).items };
  }
  Object.assign(core, /** @satisfies {CoreOrderSuggestion} */ ({ orderSuggest }));
}
