// Query current shop prices.
// Shopify shops (Filament Unger, Sunlu, Polymaker, Biqu, HOZO …) via the official product interface,
// the Bambu Store via the structured product data of the page, other shops via schema.org data.
import { llmChat } from '../ai/llm.js';
import net from 'node:net';
import dns from 'node:dns/promises';
import dnsCb from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream';
import os from 'node:os';
import { round2, jsonOr } from '../util/util.js';
import { tagsFrom, attrFrom, blocksFrom, withoutBlocks, withoutTags } from '../util/html-reader.js';

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

// Shop links come from users: fetch only public addresses (no home network, no localhost – not even
// via a redirect) and limit the response. Otherwise the server could be used as a door opener into the home network.
// Block list of all non-public networks – also IPv4 wrapped in IPv6 (::ffff:…, 64:ff9b::, 6to4 2002::),
// otherwise e.g. http://[::ffff:c0a8:b21e]/ could be sent into the home network
// (two separate lists: Node would otherwise also check IPv4 against the IPv6 rule ::ffff:0:0/96 and then block everything)
/** @type {Array<[string, number]>} non-public IPv4 networks (address, prefix length) */
const PRIVATE_V4_NETS = [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]];
/** @type {Array<[string, number]>} non-public IPv6 networks (address, prefix length) */
const PRIVATE_V6_NETS = [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['::ffff:0:0', 96], ['64:ff9b::', 96],
  ['2002::', 16], ['100::', 64], ['::', 96]];
const BLOCK4 = new net.BlockList(), BLOCK6 = new net.BlockList();
for (const [address, prefix] of PRIVATE_V4_NETS) BLOCK4.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of PRIVATE_V6_NETS) BLOCK6.addSubnet(address, prefix, 'ipv6');
BLOCK6.addSubnet('64:ff9b:1::', 48, 'ipv6'); // local NAT64
// Devices in the home network often have public addresses with IPv6 (GUA): block the own prefix (/56, that is how much providers usually
// hand out) as well – otherwise the home network could be scanned via IPv6
const OWN_V6_PREFIX = 56;
/** Own public IPv6 address (not link-local, not ULA)? @param {import('node:os').NetworkInterfaceInfo} a @returns {boolean} */
const isPublicOwnV6 = (a) => a.family === 'IPv6' && !a.internal && !/^(fe80|fc|fd)/i.test(a.address);

/** Block list with the own IPv6 prefixes (/56) – new on every call, because prefixes can change. @returns {import('node:net').BlockList} */
function ownV6Block() {
  const block = new net.BlockList();
  const addresses = Object.values(os.networkInterfaces()).flatMap((list) => list || []).filter(isPublicOwnV6);
  for (const a of addresses) {
    try { block.addSubnet(a.address, OWN_V6_PREFIX, 'ipv6'); } catch { /* unusual address – then just without this prefix */ }
  }
  return block;
}
/** Non-public address (home network, localhost, own IPv6 network …)? No valid IP counts as private as well. @param {string} ip @returns {boolean} */
const privateIp = (ip) => {
  const address = String(ip).trim();
  if (net.isIPv4(address)) return BLOCK4.check(address, 'ipv4');
  return net.isIPv6(address) ? BLOCK6.check(address, 'ipv6') || ownV6Block().check(address, 'ipv6') : true;
};

/**
 * Allow only http(s) to public addresses (the name is resolved and every address checked).
 * @param {URL} u
 * @returns {Promise<void>}
 * @throws {Error} for another protocol or an address in the home network
 */
async function assertPublic(u) {
  if (!/^https?:$/.test(u.protocol)) throw new Error('Nur http(s)-Links');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((x) => x.address);
  if (!ips.length || ips.some(privateIp)) throw new Error('Link zeigt ins Heimnetz, erlaubt sind nur öffentliche Shops');
}
const MAX_BODY = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 25000;
/** Deadline of one whole fetch including redirects and reading the page: a shop that trickles bytes never trips the idle timeout. */
const REQUEST_TOTAL_MS = 60000;
// Protection against DNS rebinding: the address is resolved and checked on connecting itself – exactly the checked
// IP is also used. (If one first checked and then called fetch(), an attacker DNS could switch to a home network address
// between the two queries.)
/**
 * DNS resolution for http(s).request that rejects private targets with the error EPRIVATE.
 * @param {string} hostname
 * @param {import('node:dns').LookupOptions} opts
 * @param {(err: Error|null, address?: string|object[], family?: number) => void} cb
 * @returns {void}
 */
function safeLookup(hostname, opts, cb) {
  dnsCb.lookup(hostname, { ...opts, all: true }, (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || addrs.some((a) => privateIp(a.address))) return cb(Object.assign(new Error('Link zeigt ins Heimnetz, erlaubt sind nur öffentliche Shops'),
      { code: 'EPRIVATE' }));
    if (opts && opts.all) return cb(null, addrs);
    return cb(null, addrs[0].address, addrs[0].family);
  });
}
/**
 * A single GET (without redirects) with checked DNS resolution.
 * @param {URL} u
 * @param {string} accept Accept header
 * @param {AbortSignal} signal deadline of the whole fetch
 * @returns {Promise<import('node:http').IncomingMessage>}
 */
function request(u, accept, signal) {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, { method: 'GET', lookup: safeLookup, signal, timeout: REQUEST_TIMEOUT_MS,
      headers: { 'User-Agent': USER_AGENT, Accept: accept, 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.6', 'Accept-Encoding': 'gzip, deflate, br' } }, resolve);
    req.on('timeout', () => req.destroy(new Error('Shop antwortet nicht (Zeitüberschreitung)')));
    req.on('error', reject);
    req.end();
  });
}
/**
 * Fetch with redirects – every target is checked beforehand (a redirect must not lead into the home network either).
 * @param {string} startUrl
 * @param {string} accept Accept header
 * @returns {Promise<{ r: import('node:http').IncomingMessage, u: URL }>} last response and its address
 * @throws {Error} for more than MAX_REDIRECTS redirects or a private target
 */
async function requestFollowingRedirects(startUrl, accept) {
  const signal = AbortSignal.timeout(REQUEST_TOTAL_MS);
  let u = new URL(startUrl);
  for (let hop = 0; ; hop++) {
    await assertPublic(u);
    const r = await request(u, accept, signal);
    const isRedirect = r.statusCode >= 300 && r.statusCode < 400 && r.headers.location;
    if (!isRedirect) return { r, u };
    r.resume();
    if (hop >= MAX_REDIRECTS) throw new Error('Zu viele Weiterleitungen');
    u = new URL(r.headers.location, u);
  }
}
/** Unpack the response (gzip/deflate/br). @param {import('node:http').IncomingMessage} r @returns {import('node:stream').Readable} */
function decodedBody(r) {
  const enc = String(r.headers['content-encoding'] || '').toLowerCase();
  const unpack = { gzip: zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[enc];
  if (!unpack) return r;
  // pipeline, not pipe: an aborted response must also end the unpacked stream, otherwise reading it waits for ever
  const out = unpack();
  pipeline(r, out, () => {});
  return out;
}
/**
 * Collect chunks until MAX_BODY is exceeded (then the connection is closed).
 * @param {import('node:http').IncomingMessage} r response (for aborting)
 * @param {AsyncIterable<Buffer>} body unpacked content
 * @param {Buffer[]} chunks target; stays filled with what was read so far on an error
 * @returns {Promise<void>}
 */
async function collectChunks(r, body, chunks) {
  let n = 0;
  for await (const c of body) {
    n += c.length;
    if (n > MAX_BODY) { r.destroy(); return; }
    chunks.push(c);
  }
}

/**
 * Read at most MAX_BODY; if the connection breaks off midway, what was read so far counts.
 * @param {import('node:http').IncomingMessage} r
 * @param {AsyncIterable<Buffer>} body
 * @returns {Promise<string>}
 * @throws {Error} only if the very first chunk fails
 */
async function readLimitedText(r, body) {
  const chunks = [];
  try { await collectChunks(r, body, chunks); } catch (e) { if (!chunks.length) throw e; } // then what was read counts
  return Buffer.concat(chunks).toString('utf8');
}
/**
 * GET on a public shop address (protection against home network access, size limit).
 * @param {string} url
 * @param {string} [accept] Accept header
 * @returns {Promise<{ status: number, url: string, headers: { get: (k: string) => string|null }, text: () => Promise<string>, json: () => Promise<any> }>}
 */
async function get(url, accept = 'text/html,application/json;q=0.9,*/*;q=0.8') {
  const { r, u } = await requestFollowingRedirects(url, accept);
  const status = r.statusCode;
  if (status === 429 || status === 403) { r.resume(); throw new Error('Shop blockiert die Abfrage, nächster Versuch später'); }
  if (status < 200 || status >= 300) { r.resume(); throw new Error(`Shop antwortet mit Fehler ${status}`); }
  const body = decodedBody(r);
  const text = () => readLimitedText(r, body);
  const headers = { get: (k) => { const v = r.headers[String(k).toLowerCase()]; return v === undefined ? null : Array.isArray(v) ? v.join(', ') : v; } };
  return { status, url: u.href, headers, text, json: async () => JSON.parse(await text()) };
}

/**
 * @typedef {object} ShopPrice result of a price query
 * @property {number} [price]
 * @property {number|null} [list_price] crossed-out price
 * @property {0|1|null} [available]
 * @property {string|null} [title]
 * @property {Array<{ min: number, price: number }>|null} [tiers] quantity tiers
 * @property {string|null} [gtin]
 * @property {string|null} [vendor]
 * @property {string} [via] 'ki' if the AI read the price
 * @property {string} [error]
 * @property {boolean} [unsupported]
 * @property {boolean} [readable] page was readable, only without a price
 */

/**
 * Matching fetch route per shop: Bambu Store, Shopify (/products/…), otherwise schema.org data.
 * @param {URL} u
 * @param {string} host host name in lower case
 * @returns {Promise<ShopPrice>}
 */
async function fetchByShopType(u, host) {
  if (/(^|\.)bambulab\.com$/.test(host)) return bambu(u);
  const m = u.pathname.match(/^(.*?\/products\/)([^/?#]+)/);
  // no Shopify shop or interface blocked → general route via the page
  const viaShopify = m ? await shopify(u, m[1], m[2]).catch(() => null) : null; // error → null, see above
  if (viaShopify) return viaShopify;
  return generic(u);
}

/**
 * Convert an error during the fetch into a result; if the page is readable and an AI is set up, it reads the price.
 * @param {Error & { html?: string, title?: string }} e
 * @param {object|null} llm AI connection
 * @returns {Promise<ShopPrice>}
 */
async function priceAfterError(e, llm) {
  if (!(e.html && llm)) {
    return { error: e.name === 'TimeoutError' ? 'Shop hat nicht rechtzeitig geantwortet' : (e.message || 'Preis nicht abrufbar'), title: e.title || null, readable: !!e.html };
  }
  const r = await llmPrice(e.html, e.title, llm);
  if (r.price !== undefined) return r;
  return { error: `Kein Preis lesbar (${r.error})`, title: e.title || null };
}

/**
 * Query the current price of a shop link. Never fails – errors are in the field error.
 * @param {string} rawUrl
 * @param {{ llm?: object|null }} [options] llm: AI connection – then for unreadable pages the AI reads the price
 * @returns {Promise<ShopPrice>}
 */
export async function fetchShopPrice(rawUrl, { llm = null } = {}) {
  let u;
  try { u = new URL(rawUrl); } catch { return { error: 'Ungültiger Link' }; }
  const host = u.hostname.toLowerCase();
  if (/(^|\.)amazon\./.test(host) || host === 'amzn.to' || host === 'amzn.eu') {
    return { error: 'Amazon erlaubt keine automatische Preisabfrage', unsupported: true };
  }
  try {
    return await fetchByShopType(u, host);
  } catch (e) {
    return priceAfterError(e, llm);
  }
}

/** "free shipping from 49 €" and similar statements; group 1 = threshold in euros */
const FREE_SHIPPING_FROM_RE = new RegExp(
  String.raw`(?:versandkostenfrei|versandkostenfreie lieferung|kostenlose[rn]?\s+(?:standard)?(?:versand|lieferung)|gratis[\s-]*versand|free shipping)`
  + String.raw`[^.!€\d]{0,40}?(?:ab|über|from|over)\s*(?:einem\s+(?:bestellwert|warenwert)\s+von\s+)?`
  + String.raw`(?:€|eur)?\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:€|eur|euro)?`, 'gi');
/** "free shipping to Germany" without a threshold */
const FREE_SHIPPING_ALWAYS_RE = new RegExp(String.raw`(?:kostenlose[rn]?|gratis)\s+versand\s+`
  + String.raw`(?:in\s+(?:die\s+meisten\s+)?(?:europa|eu|deutschland|de)|nach\s+deutschland|innerhalb\s+deutschlands)`, 'i');
// only plausible thresholds for "free shipping from" count (euros)
const FREE_SHIPPING_MIN_EUR = 10;
const FREE_SHIPPING_MAX_EUR = 300;

/**
 * Read the shipping costs from the product page: amount from the structured data (rare),
 * "free shipping from …" from the page text (common).
 * @param {string} rawUrl
 * @returns {Promise<{ cost: number|null, free_from: number|null }>} null = unknown
 */
export async function fetchShipping(rawUrl) {
  let html;
  try { html = await (await get(rawUrl)).text(); } catch { return { cost: null, free_from: null }; } // page not fetchable: unknown
  let cost = null;
  const rate = shippingObjects(html).map((o) => o.match(/"shippingRate"\s*:\s*\{[^}]*?"value"\s*:\s*"?([\d.]+)"?[^}]*?"currency"\s*:\s*"EUR"/)
    || o.match(/"shippingRate"\s*:\s*\{[^}]*?"currency"\s*:\s*"EUR"[^}]*?"value"\s*:\s*"?([\d.]+)"?/)).find(Boolean);
  if (rate && Number.isFinite(Number(rate[1]))) cost = round2(Number(rate[1]));
  const text = withoutTags(withoutBlocks(html, ['script', 'style']))
    .replace(/&euro;/gi, '€').replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  let free = null;
  const found = [...text.matchAll(FREE_SHIPPING_FROM_RE)].map((m) => Number(m[1].replace(',', '.')))
    .filter((n) => n >= FREE_SHIPPING_MIN_EUR && n <= FREE_SHIPPING_MAX_EUR);
  if (found.length) free = Math.min(...found);
  else if (FREE_SHIPPING_ALWAYS_RE.test(text)) free = 0;
  if (free === 0) cost = cost ?? 0;
  return { cost, free_from: free };
}

const CENTS_PER_EURO = 100; // Shopify returns prices in cents

/**
 * Price via the product interface of a Shopify shop (<handle>.js).
 * @param {URL} u product page (?variant=… selects the variant)
 * @param {string} prefix path up to and including /products/
 * @param {string} handle product identifier
 * @returns {Promise<ShopPrice|null>} null if the response has no variants
 */
async function shopify(u, prefix, handle) {
  const r = await get(`${u.origin}${prefix}${handle}.js`, 'application/json');
  const p = await r.json();
  if (!p || !Array.isArray(p.variants)) return null;
  const variantId = u.searchParams.get('variant');
  const v = variantId ? p.variants.find((x) => String(x.id) === variantId) : p.variants.find((x) => x.available) || p.variants[0];
  // the linked variant is gone: another variant's price would be a wrong price
  if (!v) return variantId ? { error: VARIANT_GONE, title: p.title || null, readable: true } : null;
  const currency = await shopifyCurrency(u);
  if (foreignCurrency(currency)) return { error: foreignMessage(currency), title: p.title || null, readable: true };
  return {
    price: round2(v.price / CENTS_PER_EURO),
    list_price: v.compare_at_price ? round2(v.compare_at_price / CENTS_PER_EURO) : null,
    available: v.available ? 1 : 0,
    title: `${p.title}${v.title && v.title !== 'Default Title' ? ` (${v.title})` : ''}`,
    tiers: null,
    gtin: gtinOf(v.barcode),
    vendor: p.vendor || null,
  };
}

/**
 * Currency a Shopify shop quotes in (<locale>/cart.js); the product interface gives amounts only.
 * @param {URL} u product page
 * @returns {Promise<string|null>} null if the shop does not say
 */
async function shopifyCurrency(u) {
  const locale = u.pathname.match(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/)/i);
  try {
    const cart = await (await get(`${u.origin}${locale ? locale[0] : ''}/cart.js`, 'application/json')).json();
    return (cart && cart.currency) || null;
  } catch { return null; } // no cart interface: the currency stays unknown
}

const VARIANT_GONE = 'Die verlinkte Variante gibt es im Shop nicht mehr';
/** Is a currency named that is not euro? Nothing named counts as euro. @param {unknown} code @returns {boolean} */
const foreignCurrency = (code) => !!code && !/^(eur|€)$/i.test(String(code).trim());
/** Letters of an ISO currency code. */
const CURRENCY_CODE_LENGTH = 3;
/** Error text for a price in another currency. @param {unknown} code @returns {string} */
const foreignMessage = (code) => `Der Shop nennt den Preis in ${String(code).trim().toUpperCase().slice(0, CURRENCY_CODE_LENGTH)}, nicht in Euro`;
/** Throw for a price in another currency. @param {unknown} code @returns {void} */
const requireEuro = (code) => { if (foreignCurrency(code)) throw new Error(foreignMessage(code)); };
/** Currency of an offer. @param {any} offer @returns {unknown} */
const currencyOf = (offer) => offer.priceCurrency || (offer.priceSpecification && offer.priceSpecification.priceCurrency);

/** One separator kind, one or two decimals (or more than three: cannot be a thousands group) */
const PLAIN_PRICE_RE = /^\d+(?:[.,](?:\d{1,2}|\d{4,}))?$/;
/** German ("1.234,50") or English ("1,234.50") writing with thousands groups and decimals */
const GROUPED_PRICE_RE = /^\d{1,3}(?:(?:\.\d{3})+,\d{1,2}|(?:,\d{3})+\.\d{1,2})$/;
/**
 * Price text as a number. "1.234" can mean one thousand or one euro: no price rather than a wrong one.
 * @param {unknown} value number or text
 * @returns {number} NaN if not unambiguous
 */
function parsePriceText(value) {
  if (typeof value === 'number') return value;
  const t = String(value ?? '').trim();
  if (PLAIN_PRICE_RE.test(t)) return Number(t.replace(',', '.'));
  if (!GROUPED_PRICE_RE.test(t)) return NaN;
  const decimal = t[Math.max(t.lastIndexOf('.'), t.lastIndexOf(','))];
  return Number(t.replace(decimal === ',' ? /\./g : /,/g, '').replace(',', '.'));
}

/** Paths that are no product page: start page, login, account, listing */
const NO_PRODUCT_PATH_RE = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?)?$|\/(?:login|anmelden|signin|account|challenge|search)(?:\/|$)|\/collections\/[^/]+\/?$/i;
/**
 * Page of a product link; a redirect to the start, login or listing page is no product page (its prices belong to other things).
 * @param {URL} u
 * @returns {Promise<string>}
 */
async function productPage(u) {
  const r = await get(u.href);
  if (NO_PRODUCT_PATH_RE.test(new URL(r.url).pathname) && !NO_PRODUCT_PATH_RE.test(u.pathname)) {
    throw new Error('Der Link führt nicht mehr zum Produkt, der Shop leitet auf eine andere Seite um');
  }
  return r.text();
}

/** EAN/GTIN: only real numbers (8–14 digits), no article numbers of the shop. @param {unknown} v @returns {string|null} */
const gtinOf = (v) => {
  const s = String(v ?? '').replace(/\D/g, '');
  return /^\d{8,14}$/.test(s) && String(v).replace(/[\s-]/g, '').length === s.length ? s.replace(/^0+(?=\d{12})/, '') : null;
};

/** at most this much text belongs to one "shippingRate" object */
const SHIPPING_OBJECT_MAX = 2000;
/**
 * The "shippingRate" objects of a page, each up to the first "}" and at most SHIPPING_OBJECT_MAX characters – the patterns then run only
 * over short pieces instead of over the whole page (check run 5, A2-03).
 * @param {string} html
 * @returns {string[]}
 */
function shippingObjects(html) {
  const out = [];
  for (let a = html.indexOf('"shippingRate"'); a >= 0 && out.length < 50; a = html.indexOf('"shippingRate"', a + 1)) {
    const piece = html.slice(a, a + SHIPPING_OBJECT_MAX), e = piece.indexOf('}');
    out.push(e < 0 ? piece : piece.slice(0, e + 1));
  }
  return out;
}
/** All schema.org objects from the ld+json blocks of the page (lists and @graph resolved). @param {string} html @returns {object[]} */
function ldJsonBlocks(html) {
  return blocksFrom(html, 'script').filter((b) => /application\/ld\+json/i.test(b.tag))
    .map((b) => jsonOr(b.content.trim(), null)) // broken block: skip
    .filter(Boolean)
    .flatMap((j) => (Array.isArray(j) ? j : j['@graph'] ? j['@graph'] : [j]));
}
const MAX_LD_DEPTH = 6; // deeper is not searched (limits the recursion)
/** keys below which there are offers or other products (listings, "similar products"), never the product of the page */
const OTHER_THINGS = new Set(['offers', 'itemListElement', 'isRelatedTo', 'isSimilarTo', 'isAccessoryOrSparePartFor', 'relatedProduct']);
/** All product objects, also nested ones (some shops put them in WebPage/ItemPage). @param {string} html @returns {object[]} */
function ldProducts(html) {
  const out = [];
  /** Collect product objects recursively (do not search offers themselves). @param {any} o @param {number} depth @returns {void} */
  const walk = (o, depth) => {
    if (depth > MAX_LD_DEPTH || !o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach((x) => walk(x, depth + 1)); return; }
    if (/Product/.test(String(o['@type'] || ''))) out.push(o);
    for (const [k, v] of Object.entries(o)) if (!OTHER_THINGS.has(k) && typeof v === 'object') walk(v, depth + 1);
  };
  walk(ldJsonBlocks(html), 0);
  return out;
}
/** Does a variant or offer belong to the variant id of the link? @param {any} x @param {string} id @returns {boolean} */
const isVariant = (x, id) => String(x.sku) === id
  || [x.url, x['@id'], offerList(x.offers)[0]?.url].some((v) => new RegExp(`[?&]variant=${id.replace(/\D/g, '')}(?!\\d)`).test(String(v || '')));
/** Offers as a list. @param {any} o @returns {any[]} */
const offerList = (o) => (Array.isArray(o) ? o : o ? [o] : []);
/** Price of one variant or offer, for comparing. @param {any} x @returns {unknown} */
const rawPrice = (x) => (offerList(x.offers)[0] || x).price;
/** Smallest quantity an offer is for (schema.org eligibleQuantity), 1 if it names none. @param {any} x @returns {number} */
const minQuantity = (x) => Math.max(1, Number((x?.eligibleQuantity ?? x?.priceSpecification?.eligibleQuantity)?.minValue) || 1);

/**
 * The entry of a list of variants or offers that the link points to (?variant=…), otherwise the first (euro preferred).
 * Offers only for larger quantities come after the price for one piece.
 * @param {any[]} list
 * @param {URL} u
 * @returns {any}
 * @throws {Error} if the linked variant is not in the list and the prices differ
 */
function chosenOf(list, u) {
  const id = u.searchParams.get('variant');
  const forOne = [...list].sort((a, b) => minQuantity(a) - minQuantity(b));
  const match = id && /^\d+$/.test(id) ? forOne.find((x) => isVariant(x, id)) : null;
  if (match) return match;
  if (id && new Set(list.map((x) => String(rawPrice(x)))).size > 1) throw new Error(VARIANT_GONE);
  return forOne.find((x) => !foreignCurrency(currencyOf(x))) || forOne[0];
}
/** The offer that counts (offers can be an object or a list). @param {any} o @param {URL} u @returns {any} */
const offerOf = (o, u) => chosenOf(offerList(o), u) || {};
/** Price of an offer; a range ("from … to …") is no price. @param {any} offer @returns {number} */
function offerPrice(offer) {
  if (offer.price !== undefined && offer.price !== null) return parsePriceText(offer.price);
  const low = parsePriceText(offer.lowPrice);
  return offer.highPrice === undefined || parsePriceText(offer.highPrice) === low ? low : NaN;
}

/**
 * GTIN from product or offer.
 * @param {object} p product
 * @param {object} offer offer
 * @returns {string|null}
 */
const gtinFrom = (p, offer) => gtinOf(p.gtin13 ?? p.gtin ?? p.gtin14 ?? p.gtin12 ?? p.gtin8 ?? p.ean ?? offer.gtin13 ?? offer.gtin);

/** Available according to schema.org availability: 1, 0 or null (not given). @param {unknown} v @returns {0|1|null} */
const inStock = (v) => (v ? /InStock|LimitedAvailability|PreOrder/i.test(String(v)) ? 1 : 0 : null);

/**
 * Bambu Store: ProductGroup with variants (selection via ?id=<sku>), otherwise a single Product.
 * @param {string} html
 * @param {string|null} sku
 * @returns {{ variant: object|null, groupName: string }}
 */
function bambuVariant(html, sku) {
  let variant = null;
  for (const b of ldJsonBlocks(html)) {
    if (b['@type'] === 'ProductGroup' && Array.isArray(b.hasVariant)) {
      return { variant: sku ? b.hasVariant.find((v) => String(v.sku) === sku) || null : b.hasVariant[0], groupName: b.name || '' };
    }
    if (b['@type'] === 'Product' && !variant) variant = b;
  }
  return { variant, groupName: '' };
}

const MAX_TIERS = 12;
const TIER_BLOCK_GAP = 400; // characters between two tier steps – more means: another block of the page
const TIER_BASE_LOOKAHEAD = 3000;
/**
 * Quantity tiers (internal page data): factors relative to the price of the reference variant.
 * @param {string} html
 * @param {number} price price of the chosen variant
 * @returns {Array<{ min: number, price: number }>|null}
 */
function bambuTiers(html, price) {
  const flat = html.replace(/\\"/g, '"');
  const tierRe = /"gradientDiscountPrice":([\d.]+),"thresholdValue":(\d+)/g;
  const found = [];
  let match;
  while ((match = tierRe.exec(flat)) && found.length < MAX_TIERS) {
    if (found.length && match.index - found[found.length - 1].idx > TIER_BLOCK_GAP) break; // only the first contiguous block
    found.push({ price: Number(match[1]), min: Number(match[2]), idx: match.index });
  }
  if (!found.length) return null;
  const lastIdx = found[found.length - 1].idx;
  const base = flat.slice(lastIdx, lastIdx + TIER_BASE_LOOKAHEAD).match(/"id":"(\d+)","price":([\d.]+)/);
  const basePrice = base ? Number(base[2]) : null;
  if (!basePrice) return null;
  return [{ min: 1, price: round2(price) }, ...found.map((t) => ({ min: t.min, price: round2(price * (t.price / basePrice)) }))]
    .sort((a, b) => a.min - b.min);
}

/**
 * Price from the Bambu Store.
 * @param {URL} u
 * @returns {Promise<ShopPrice>}
 * @throws {Error} if there is no price on the page
 */
async function bambu(u) {
  const html = await productPage(u);
  const { variant, groupName } = bambuVariant(html, u.searchParams.get('id'));
  if (!variant) throw new Error('Preis auf der Seite nicht gefunden');
  const offer = offerOf(variant.offers, u);
  requireEuro(currencyOf(offer));
  const price = offerPrice(offer);
  if (!Number.isFinite(price) || price <= 0) throw new Error('Preis auf der Seite nicht gefunden');
  const tiers = bambuTiers(html, price);
  return {
    price: round2(price),
    list_price: null,
    available: inStock(offer.availability),
    title: variant.name || groupName,
    tiers,
    gtin: gtinOf(variant.gtin13 ?? variant.gtin),
    vendor: 'Bambu Lab',
  };
}

/** Brand of a product (text or object with name). @param {object} p @returns {string|null} */
const brandOf = (p) => (typeof p.brand === 'string' ? p.brand : p.brand && p.brand.name) || null;

/** Page title from og:title or <title>. @param {string} html @returns {string} */
const metaTitle = (html) => {
  const og = tagsFrom(html, 'meta').find((t) => String(attrFrom(t, 'property')).toLowerCase() === 'og:title' && attrFrom(t, 'content'));
  const title = og ? attrFrom(og, 'content') : (blocksFrom(html, 'title')[0] || { content: '' }).content.split('<')[0];
  return title ? title.replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').trim() : '';
};

/**
 * Price via schema.org product data of the page. Only the first named product of the page counts: further ones are accessories
 * or "similar products", their price would be a wrong one.
 * @param {string} html
 * @param {URL} u
 * @returns {ShopPrice|null} null if the data carry no price
 * @throws {Error} for another currency or a linked variant that is not offered
 */
function ldPrice(html, u) {
  let mainName = null;
  for (const b of ldProducts(html)) {
    const variants = b['@type'] === 'ProductGroup' && Array.isArray(b.hasVariant);
    const prod = variants ? chosenOf(b.hasVariant, u) : b;
    if (!prod) continue;
    mainName ??= b.name || null;
    if (mainName && b.name && b.name !== mainName) continue;
    const offer = offerOf(prod.offers, u);
    const price = offerPrice(offer);
    if (!Number.isFinite(price) || price <= 0) continue;
    requireEuro(currencyOf(offer));
    return { price: round2(price), list_price: null, available: inStock(offer.availability), title: prod.name || b.name || metaTitle(html), tiers: null,
      gtin: gtinFrom(prod, offer) || gtinFrom(b, {}), vendor: brandOf(prod) || brandOf(b) };
  }
  return null;
}

/** Currency named in the meta data of a page. @param {string} html @returns {string|null} */
function metaCurrency(html) {
  const tag = tagsFrom(html, 'meta').find((t) => CURRENCY_META.has(String(attrFrom(t, 'property') || attrFrom(t, 'itemprop')).toLowerCase()));
  return tag ? attrFrom(tag, 'content') : null;
}
/** Meta data that name the currency */
const CURRENCY_META = new Set(['product:price:currency', 'og:price:currency', 'pricecurrency']);

/**
 * Price via schema.org product data or meta data of any shop page.
 * @param {URL} u
 * @returns {Promise<ShopPrice>}
 * @throws {Error & { html?: string, title?: string }} without a price – with the page, so that the AI can try
 */
async function generic(u) {
  const html = await productPage(u);
  const found = ldPrice(html, u);
  if (found) return found;
  const n = parsePriceText(metaPrice(html));
  if (Number.isFinite(n) && n > 0) {
    requireEuro(metaCurrency(html));
    return { price: round2(n), list_price: null, available: null, title: metaTitle(html), tiers: null, gtin: null, vendor: null };
  }
  throw Object.assign(new Error('Für diesen Shop ist keine automatische Preisabfrage möglich'), { title: metaTitle(html), html });
}

/** Meta data that carry a price */
const PRICE_META = new Set(['product:price:amount', 'og:price:amount', 'price']);
/**
 * Price from <meta property/itemprop="…price…" content="12,34"> or a tag with itemprop="price" content="…" – by tag search
 * instead of nested patterns (check run 5, A2-03: /<meta[^>]+…[^>]+content=…/ ran cubic).
 * @param {string} html
 * @returns {string|null}
 */
function metaPrice(html) {
  const number = (t) => { const c = attrFrom(t, 'content'); return c && /^[\d.,]+$/.test(c) ? c : null; };
  const meta = tagsFrom(html, 'meta').find((t) => PRICE_META.has(String(attrFrom(t, 'property') || attrFrom(t, 'itemprop')).toLowerCase()) && number(t));
  if (meta) return number(meta);
  for (let a = html.indexOf('itemprop="price"'); a >= 0; a = html.indexOf('itemprop="price"', a + 1)) {
    const m = /^itemprop="price"[^>]*content="([\d.,]+)"/i.exec(html.slice(a, a + 2000));
    if (m) return m[1];
  }
  return null;
}

// ---------- Fallback: local AI (Ollama) reads the price from the page text ----------
/** Visible text of a page (without scripts, styles, tags; entities resolved). @param {string} html @returns {string} */
const pageText = (html) => withoutTags(withoutBlocks(html, ['script', 'style', 'noscript'])).replace(/&euro;/gi, '€').replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/g, '&')
  .replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');
// a price is read as a whole: not "234,50" out of "1.234,50"
const SHOWN_NUMBER = String.raw`(?<!\d)(?<!\d[.,])(?:\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+[.,]\d{2})(?!\d)`;
const PRICE_RE = new RegExp(String.raw`(?:€\s*${SHOWN_NUMBER}|${SHOWN_NUMBER}\s*(?:€|EUR))`, 'g');
const MAX_PRICE_DISTANCE_CHARS = 1500; // this far behind the product heading the first price must stand
const EXCERPT_AFTER_PRICE_CHARS = 700; // this much text after the first price is given to the AI
const LLM_TIMEOUT_MS = 240000;         // local AI on weak hardware takes a long time
const LLM_MAX_TOKENS = 80;             // the answer is only a small JSON object
const LLM_PRICE_SCHEMA = {
  type: 'object', properties: { price: { type: ['number', 'null'] }, available: { type: ['boolean', 'null'] } }, required: ['price', 'available'],
};

/**
 * Text excerpts around price statements (the AI is not interested in the rest of the page).
 * @param {string} html
 * @param {string} [title]
 * @returns {{ title: string, body: string }} body empty if no unambiguous area was found
 */
function priceExcerpt(html, title) {
  // main product: the area right after the product heading (h1) – the actual price almost always stands there
  const h1 = blocksFrom(html, 'h1')[0];
  if (h1) {
    const after = pageText(html.slice(h1.start));
    const head = pageText(h1.content).trim();
    const firstPrice = after.search(PRICE_RE);
    if (firstPrice >= 0 && firstPrice < MAX_PRICE_DISTANCE_CHARS) {
      return { title: head || title || '', body: after.slice(0, Math.min(after.length, firstPrice + EXCERPT_AFTER_PRICE_CHARS)).trim() };
    }
  }
  // without a product heading there are mostly only prices from the menu and "similar products" in the text – better no price than a wrong one
  return { title: title || '', body: '' };
}
/** Price statement from the page text as a number ("€ 1.234,50"). @param {string} s @returns {number} */
const parseShownPrice = (s) => parsePriceText(String(s).replace(/[^\d.,]/g, ''));

/**
 * Request to the AI: page excerpt and exact question about the price of this one product.
 * @param {{ title: string, body: string }} excerpt
 * @returns {string}
 */
const pricePrompt = (excerpt) => `Das ist Text von der Produktseite eines Online-Shops.
Produkt: ${excerpt.title}

${excerpt.body}

Aufgabe: Wie viel kostet genau dieses Produkt (1 Stück) jetzt in Euro inkl. MwSt.?
Nicht gemeint sind: durchgestrichene Preise, UVP, Versandkosten, Grundpreise pro kg/m, Preise anderer Produkte oder Zubehör.
Antworte nur mit JSON: {"price": Zahl oder null, "available": true, false oder null}`;

/**
 * Fallback: the AI reads the price from the page text; only prices that stand on the page like that count.
 * @param {string} html
 * @param {string} title
 * @param {object} cfg AI connection (see llm.js)
 * @param {number} [timeoutMs]
 * @returns {Promise<ShopPrice>} with price or error
 */
async function llmPrice(html, title, cfg, timeoutMs = LLM_TIMEOUT_MS) {
  const excerpt = priceExcerpt(html, title);
  if (!excerpt.body) return { error: 'Preis auf der Seite nicht eindeutig zu finden' };
  const prompt = pricePrompt(excerpt);
  let answerText;
  try {
    const chatRequest = { messages: [{ role: 'user', content: prompt }], json: true, schema: LLM_PRICE_SCHEMA, maxTokens: LLM_MAX_TOKENS, timeoutMs };
    answerText = await llmChat(cfg, chatRequest);
  } catch (e) { return { error: e.message }; }
  let answer;
  try { answer = JSON.parse(answerText); } catch { return { error: 'KI-Antwort nicht lesbar' }; } // report as a result instead of throwing
  const price = Number(answer && answer.price);
  if (!Number.isFinite(price) || price <= 0) return { error: 'KI hat keinen Preis gefunden' };
  // protection against invented values: the price must stand on the page like that
  const seen = [...excerpt.body.matchAll(PRICE_RE)].map((m) => round2(parseShownPrice(m[0])));
  if (!seen.includes(round2(price))) return { error: 'KI-Preis steht so nicht auf der Seite, verworfen' };
  const available = answer.available === true ? 1 : answer.available === false ? 0 : null;
  return { price: round2(price), list_price: null, available, title: excerpt.title, tiers: null, gtin: null, vendor: null, via: 'ki' };
}
