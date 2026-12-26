// Shop search: find further shops for an item (and optionally the manufacturer link).
// Searches via DuckDuckGo (HTML version, no account), fetches the price for every hit
// and rates how certain it is the same product (same EAN / name matches / check).
import { PACK_MAX } from './pack-price.js';
import { monoMs } from '../util/clock.js';
import { readWithLimit } from '../printers/adapters/common.js';
import { fetchShopPrice } from './prices.js';
import { sleep } from '../util/util.js';
import { attrFrom, blocksFrom, withoutTags } from '../util/html-reader.js';
import { SKIP_HOST_NAMES, COLORS, VARIANTS } from './word-tables.js';

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const SEARCH_INTERVAL_MS = 2000;   // be polite: at most one search every 2 seconds
const SEARCH_TIMEOUT_MS = 20000;
const PRICE_PARALLEL = 4;          // ask this many shops for the price at the same time
const NO_PRICE_SORT = 1e9;         // hits without a price go to the end
/** this many characters from the top of the page are searched for hints of a query block */
const BLOCK_CHECK_CHARS = 20000;
/** at most this many differing variants are named in the hint */
const MAX_LISTED_VARIANTS = 3;
/** Default: ask at most this many shops per search for the price */
const DEFAULT_MAX_SHOPS = 14;

// no shops: price comparisons, forums, marketplaces with changing merchants, videos (SKIP_HOST_NAMES, VARIANTS and COLORS: shop-words.tsv)
/** Host name contains one of the names as a whole name part (e.g. "www.idealo.de", "geizhals.at") */
const SKIP_HOST = new RegExp(`(^|\\.)(${SKIP_HOST_NAMES.join('|')})\\.`, 'i');
const AMAZON = /(^|\.)amazon\.|amzn\./i;
/**
 * Host name without "www." in lowercase; invalid links give ''.
 * @param {string} u Link
 * @returns {string}
 */
export const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };

const SEARCH_UNREACHABLE = 'Die Websuche ist nicht erreichbar. Versuche es später noch einmal';
const MAX_PAGE_BYTES = 5 * 1024 * 1024;
let lastSearch = -Infinity;
/**
 * Fetch the HTML result page; throws (with blocked: true) when DuckDuckGo is currently showing a query block.
 * @param {string} query search term
 * @returns {Promise<string>}
 * @throws {Error & { blocked?: boolean }}
 */
async function fetchSearchPage(query) {
  const wait = lastSearch + SEARCH_INTERVAL_MS - monoMs();
  if (wait > 0) await sleep(wait);
  lastSearch = monoMs();
  const r = await fetch(`https://html.duckduckgo.com/html/?${new URLSearchParams({ q: query, kl: 'de-de' })}`, {
    headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'de-DE,de;q=0.9' },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });
  const html = (await readWithLimit(r, MAX_PAGE_BYTES, 'Antwort der Websuche')).toString('utf8');
  if (!r.ok || /anomaly|captcha|challenge-form/i.test(html.slice(0, BLOCK_CHECK_CHARS)) && !/result__a/.test(html)) {
    throw Object.assign(new Error(SEARCH_UNREACHABLE), { blocked: true });
  }
  return html;
}
/**
 * Target link of a hit (DuckDuckGo redirects via ?uddg=…) – null for ads and unusable ones.
 * @param {string} rawHref link from the result page
 * @returns {string|null}
 */
function resultTarget(rawHref) {
  let href = rawHref.replace(/&amp;/g, '&');
  const redirectMatch = href.match(/[?&]uddg=([^&]+)/);
  if (redirectMatch) {
    try { href = decodeURIComponent(redirectMatch[1]); } catch { return null; } // one broken link must not end the whole search
  }
  if (/duckduckgo\.com\/y\.js|bing\.com\/aclick/.test(href)) return null; // ads
  if (href.startsWith('//')) href = `https:${href}`;
  return /^https?:\/\//.test(href) ? href : null;
}
/**
 * Title of a hit as text.
 * @param {string} html title as HTML
 * @returns {string}
 */
const resultTitle = (html) => withoutTags(html, '').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').trim();

/** @typedef {{ url: string, title: string }} SearchResult */

/**
 * DuckDuckGo search.
 * @param {string} query search term
 * @returns {Promise<SearchResult[]>}
 */
async function searchDuckDuckGo(query) {
  const html = await fetchSearchPage(query);
  const out = [];
  // links by tag search instead of /<a[^>]+…[^>]+href=…/ (ran cubic with many open tags, check run 5, A2-03)
  for (const b of blocksFrom(html, 'a').filter((x) => /\sclass="result__a"/.test(x.tag))) {
    const url = attrFrom(b.tag, 'href') && resultTarget(attrFrom(b.tag, 'href'));
    if (url) out.push({ url, title: resultTitle(b.content) });
  }
  return out;
}

// ---------- Matching whether it is the same product ----------
const MANUFACTURER_FILLER = ['lab', 'gmbh', '3d'];
const MATCH_RANK = { 'sure': 0, 'fits': 1, 'check': 2, 'other': 3 };
/**
 * Text for comparing: lowercase, umlauts spelled out, numbers merged ("1,75" → "175", "1 kg" → "1kg").
 * @param {unknown} s text
 * @returns {string}
 */
const normalize = (s) => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/(\d),(\d)/g, '$1$2').replace(/(\d)\.(\d)/g, '$1$2').replace(/\+/g, ' plus ').replace(/(?<!\d)(\d+)\s*(kg|g|mm)\b/g, '$1$2');
/**
 * Words of a text (after normalize).
 * @param {unknown} s text
 * @returns {Set<string>}
 */
const words = (s) => new Set(normalize(s).split(/[^a-z0-9]+/).filter(Boolean));

/**
 * Number of the color group of a word, -1 if not a color.
 * @param {string} w word
 * @returns {number}
 */
const colorGroup = (w) => COLORS.findIndex((g) => g.includes(w));

/**
 * All color groups that occur in the words.
 * @param {Set<string>} wordSet words
 * @returns {Set<number>}
 */
const colorGroups = (wordSet) => new Set([...wordSet].map(colorGroup).filter((i) => i >= 0));

/**
 * Does the manufacturer occur in the title of the hit (also as a word start)?
 * @param {string} manufacturer manufacturer
 * @param {Set<string>} candWords words of the hit
 * @returns {boolean}
 */
function manufacturerFound(manufacturer, candWords) {
  const manufacturerWords = [...words(manufacturer)].filter((w) => !MANUFACTURER_FILLER.includes(w));
  return !manufacturerWords.length || manufacturerWords.some((w) => candWords.has(w) || [...candWords].some((c) => c.startsWith(w)));
}
/**
 * Does the material occur in the title of the hit (also written together, e.g. "PLA+")?
 * @param {string} material material
 * @param {Set<string>} candWords words of the hit
 * @returns {boolean}
 */
function materialFound(material, candWords) {
  const materialKey = normalize(material).replace(/[^a-z0-9]/g, '');
  return !materialKey || candWords.has(materialKey) || [...candWords].join(' ').replace(/ /g, '').includes(materialKey);
}

/**
 * @typedef {object} SearchRef what is being searched for
 * @property {string} manufacturer
 * @property {string} material
 * @property {string} color
 * @property {string} name
 * @property {string|null} gtin
 * @property {object|null} src price query of the manufacturer link including url and host
 */

/** "4 x 1 kg", "5er Pack", "3 Rollen", "pack of 2", "Bundle" – the price then belongs to several spools */
const MULTI_PACK_RE = new RegExp(String.raw`(?<![\d.,])([2-9]|[1-9]\d)\s*(?:[x×]\s*\d+(?:[.,]\d+)?\s*(?:kg|g)\b|er[\s-]*(?:pack|set|bundle)`
  + String.raw`|[\s-]*(?:pack|rollen|spulen|spools)\b)|pack of\s*([2-9]|[1-9]\d)\b|\b(bundle|multi-?pack|spar-?(?:set|paket))\b`, 'i');
/** Number (or word) of a multi pack in a text, '' = single. @param {string|undefined} text @returns {string} */
const multiPack = (text) => { const m = MULTI_PACK_RE.exec(text || ''); return m ? String(m.slice(1).find(Boolean)).toLowerCase() : ''; };

/**
 * How certain is the hit the same product?
 * @param {SearchRef} ref article searched for
 * @param {{ title?: string, vendor?: string|null, gtin?: string|null }} cand hit
 * @returns {{ level: 'sure'|'fits'|'check'|'other', note: string, differs?: boolean }} differs: variant, pack or EAN are not the same
 */
function judge(ref, cand) {
  if (ref.gtin && cand.gtin && ref.gtin === cand.gtin) return { level: 'sure', note: 'gleiche EAN' };
  const refWords = words(ref.name), candWords = words(`${cand.title} ${cand.vendor || ''}`);
  const notes = [];
  let ok = true;
  if (ref.manufacturer && !manufacturerFound(ref.manufacturer, candWords)) { ok = false; notes.push(`Hersteller ${ref.manufacturer} nicht erkannt`); }
  if (ref.material && !materialFound(ref.material, candWords)) { ok = false; notes.push(`Material ${ref.material} nicht erkannt`); }
  const refColors = colorGroups(refWords), candColors = colorGroups(candWords);
  const sameColor = [...refColors].some((c) => candColors.has(c));
  if (refColors.size && !sameColor && candColors.size) { ok = false; notes.push('andere Farbe'); }
  else if (refColors.size && !sameColor) notes.push('Farbe im Titel nicht genannt');
  const extra = VARIANTS.filter((v) => candWords.has(v) !== refWords.has(v));
  if (extra.length) notes.push(`Abweichung: ${extra.slice(0, MAX_LISTED_VARIANTS).join(', ')}`);
  const otherPack = multiPack(cand.title) !== multiPack(ref.name);
  if (otherPack) notes.push('andere Packungsgröße');
  const otherGtin = !!(ref.gtin && cand.gtin);
  if (otherGtin) notes.push('andere EAN');
  if (!ok) return { level: 'other', note: notes.join(' · ') };
  if (notes.length) return { level: 'check', note: notes.join(' · '), differs: extra.length > 0 || otherPack || otherGtin };
  return { level: 'fits', note: 'Name passt' };
}

/**
 * Reference from the shopping list entry and optional manufacturer link.
 * @param {any} item entry from the shopping list
 * @param {string|null} srcUrl manufacturer link
 * @returns {Promise<SearchRef>}
 */
async function buildRef(item, srcUrl) {
  const ref = {
    manufacturer: item.manufacturer || '', material: item.material || '', color: item.color || '',
    name: item.kind === 'spool' ? [item.manufacturer, item.material, item.color].filter(Boolean).join(' ') : (item.description || ''),
    gtin: null, src: null, spool: item.kind === 'spool',
  };
  if (srcUrl) {
    const shopPrice = await fetchShopPrice(srcUrl);
    ref.src = { url: srcUrl, host: hostOf(srcUrl), ...shopPrice };
    if (shopPrice.gtin) ref.gtin = shopPrice.gtin;
    if (!ref.name && shopPrice.title) ref.name = shopPrice.title;
    if (!ref.manufacturer && shopPrice.vendor) ref.manufacturer = shopPrice.vendor;
  }
  return ref;
}

/**
 * Search queries: EAN (if known), name with "buy", possibly the title of the manufacturer page.
 * @param {object} item entry from the shopping list
 * @param {SearchRef} ref article searched for
 * @returns {string[]}
 */
function searchQueries(item, ref) {
  const queries = [];
  if (ref.gtin) queries.push(ref.gtin);
  if (item.kind === 'spool') queries.push(`${ref.name} filament 1kg kaufen`, `${ref.name} 1,75mm filament shop`);
  else queries.push(`${ref.name} kaufen`);
  if (ref.src && ref.src.title && normalize(ref.src.title) !== normalize(ref.name)) queries.push(`${ref.src.title} kaufen`);
  return queries;
}

/**
 * Take over hits of a search: per shop only the first one, known shops and non-shops are dropped.
 * @param {Map<string, object>} hits host → hit (is extended)
 * @param {SearchResult[]} found hits of the search
 * @param {boolean} fromGtin does the search come from the EAN?
 * @param {Set<string>} known already known shops
 * @returns {void}
 */
function addHits(hits, found, fromGtin, known) {
  for (const hit of found) {
    const host = hostOf(hit.url);
    if (!host || SKIP_HOST.test(host) || known.has(host) || hits.has(host)) continue;
    hits.set(host, { ...hit, host, fromGtin });
  }
}

/**
 * Run all searches. A failed search is remembered and skipped; on a block it stops entirely.
 * @param {string[]} queries search queries
 * @param {SearchRef} ref article searched for
 * @param {Set<string>} known already known shops
 * @returns {Promise<{ hits: Map<string, object>, searchErr: Error|null }>}
 */
async function collectHits(queries, ref, known) {
  const hits = new Map(); // host -> hit
  let searchErr = null;
  for (const query of queries) {
    const { found, error } = await searchOrError(query);
    if (error) searchErr = error;
    if (error && error.blocked) break;
    addHits(hits, found, query === ref.gtin, known); // after an error found is empty
  }
  return { hits, searchErr };
}

/**
 * Run a search; an error is returned instead of thrown (the remaining searches continue).
 * @param {string} query search term
 * @returns {Promise<{ found: SearchResult[], error: (Error & { blocked?: boolean })|null }>}
 */
async function searchOrError(query) {
  try { return { found: await searchDuckDuckGo(query), error: null }; } catch (e) {
    // the user sees this text: no "fetch failed" or "aborted due to timeout"
    return { found: [], error: e.blocked ? e : new Error(SEARCH_UNREACHABLE) };
  }
}

/**
 * Fetch the price of a hit (Amazon only as a link).
 * @param {object} hit hit with url, host, title
 * @returns {Promise<object>} hit with price data
 */
async function priceOfHit(hit) {
  if (AMAZON.test(hit.host)) return { ...hit, price: null, error: 'Amazon: nur Link, Preis wird nicht automatisch geprüft', unsupported: true };
  const shopPrice = await fetchShopPrice(hit.url);
  return { ...hit, ...shopPrice, title: shopPrice.title || hit.title };
}
/**
 * Fetch the prices of the hits, PRICE_PARALLEL at a time.
 * @param {object[]} list hits
 * @returns {Promise<object[]>} in the same order
 */
async function fetchPrices(list) {
  const results = [];
  for (let i = 0; i < list.length; i += PRICE_PARALLEL) results.push(...await Promise.all(list.slice(i, i + PRICE_PARALLEL).map(priceOfHit)));
  return results;
}

/** Spools per pack of a hit for a filament entry, from its title ("4 x 1 kg", "3 Rollen"); 1 if single or unknown. @param {any} ref @param {string} title */
const hitPack = (ref, title) => (ref.spool ? Math.min(PACK_MAX, Number(multiPack(title)) || 1) : 1);

/**
 * Row for the UI including the rating.
 * @param {SearchRef} ref article searched for
 * @param {object} r hit with price data
 * @returns {object}
 */
export function resultRow(ref, r) {
  const verdict = judge(ref, r);
  // hit of the EAN search without its own EAN on the page: probably the same, unless something differs
  if (r.fromGtin && verdict.level === 'check' && !verdict.differs) { verdict.level = 'fits'; verdict.note = `über EAN gefunden · ${verdict.note}`; }
  return {
    url: r.url, host: r.host, title: r.title || '', price: r.price ?? null, list_price: r.list_price ?? null,
    available: r.available ?? null, gtin: r.gtin || null, error: r.error || null, unsupported: !!r.unsupported, readable: !!r.readable,
    match: verdict.level, note: verdict.note, pack_qty: hitPack(ref, r.title),
  };
}

/**
 * Find further shops for an item, fetch prices and sort by fit and price.
 * @param {object} item entry from the shopping list
 * @param {{ srcUrl?: string|null, knownUrls?: string[], max?: number }} [options] manufacturer link, already known shop links, maximum number
 * @returns {Promise<{ ref: object, results: object[], warning: string|null }>}
 * @throws {Error} without name and EAN, or if every search failed and nothing was found
 */
export async function discover(item, { srcUrl = null, knownUrls = [], max = DEFAULT_MAX_SHOPS } = {}) {
  const ref = await buildRef(item, srcUrl);
  if (!ref.name && !ref.gtin) throw new Error('Zum Suchen fehlt ein Name oder ein Herstellerlink');
  const known = new Set(knownUrls.filter(Boolean).map(hostOf));
  if (srcUrl) known.add(hostOf(srcUrl));
  const { hits, searchErr } = await collectHits(searchQueries(item, ref), ref, known);
  if (!hits.size && searchErr) throw searchErr;
  const results = await fetchPrices([...hits.values()].slice(0, max));
  const out = results.map((r) => resultRow(ref, r)).filter((r) => r.match !== 'other')
    .sort((a, b) => (MATCH_RANK[a.match] - MATCH_RANK[b.match]) || ((a.price ?? NO_PRICE_SORT) - (b.price ?? NO_PRICE_SORT)));
  const src = ref.src ? { host: ref.src.host, title: ref.src.title || '', price: ref.src.price ?? null, error: ref.src.error || null } : null;
  return {
    ref: { name: ref.name, gtin: ref.gtin, src },
    results: out,
    warning: searchErr ? searchErr.message : null,
  };
}
