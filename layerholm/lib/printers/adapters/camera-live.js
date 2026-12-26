// Printers whose camera image only exists as live video (WebRTC), e.g. Creality K2 / K2 Plus with original firmware:
// the "Video On Demand" page is on port 8000. There is no still image there; Layerholm only detects the case in order to show
// an understandable message instead of "HTTP 404" and to offer opening the page. No WebRTC reception in the server.
// The probe reads the start page (redirects only on the same host and port, at most 2) and the scripts included there
// of the same origin (at most 5), all only on the printer itself (same rule as the camera image) and with an overall deadline.
import { monoMs } from '../../util/clock.js';
import { isOnPrinter } from './common.js';

/** Port of the printer's live page */
export const LIVE_PORT = 8000;
/** how long a probe hit is valid (ms) */
const CACHE_MS = 5 * 60 * 1000;
/** how long a failure is valid (ms): short, so that "test camera" asks again after a short time */
const CACHE_MISS_MS = 60 * 1000;
/** overall deadline of the probe including scripts (ms) */
const TOTAL_TIMEOUT_MS = 5000;
/** read this much of the start page (bytes) */
const PAGE_MAX_BYTES = 256 * 1024;
/** read this much of each script (bytes) */
const SCRIPT_MAX_BYTES = 256 * 1024;
/** load at most this many scripts */
const SCRIPTS_MAX = 5;
/** Status code OK */
const HTTP_OK = 200;
/** Status codes from 300 up to below 400 are redirects */
const REDIRECT_FROM = 300;
const REDIRECT_TO = 400;
/** follow at most this many redirects of the start page */
const REDIRECTS_MAX = 2;
/** marker of a live page (case-insensitive) */
export const LIVE_MARKS = ['webrtc_local', '/call/webrtc', 'RTCPeerConnection', 'go2rtc', 'video-rtc', 'webrtc'];
/** Creality K2 family: K2, K2 Plus, K2 Pro (model, name or host name) */
const K2_FAMILY = /(^|[^a-z0-9])K2([^a-z0-9]|$)|K2[ _-]?(plus|pro)/i;
/** Text for users when no still image is possible */
export const LIVE_ONLY_TEXT = 'Dieser Drucker sendet sein Kamerabild nur als Live-Video. Ein Standbild kann Layerholm daraus nicht holen.';
/** Tip in the status (without address: the status is visible to all roles) */
export const LIVE_TIP_TEXT = 'Live-Bild am Drucker: http://<Drucker>:8000/ im Browser öffnen.';
/** Error messages where the printer answers but gives no image (not: printer off or unreachable) */
const NO_STILL = /^Kamera: (HTTP \d+|kein Bild|kein MJPEG-Bild)/;

/**
 * Error "camera only as live video". kind = live_only, liveUrl = address of the live page (contains the printer address).
 */
export class LiveOnlyError extends Error {
  /** @param {string} liveUrl Address of the live page on the printer */
  constructor(liveUrl) { super(LIVE_ONLY_TEXT); this.kind = 'live_only'; this.liveUrl = liveUrl; }
}

/**
 * Result of a probe of port 8000.
 * @typedef {object} LiveProbe
 * @property {string} url Address of the start page (contains the printer address, never write it into the diagnostics)
 * @property {number|null} status HTTP status of the start page (after redirects), null = unreachable
 * @property {number} length bytes read of the start page
 * @property {string[]} marks markers found (lower case)
 * @property {string[]} scripts Paths of the loaded scripts (without host, without query part)
 * @property {number} redirects redirects followed
 */

/** @type {Map<string, { at: number, probe: LiveProbe }>} Host name → result of the probe */
const cache = new Map();
/** Clear the cache (tests). @returns {void} */
export const resetLiveCache = () => cache.clear();

/**
 * Does the model belong to the Creality K2 family? Model, name and host name are checked as far as known.
 * @param {(string|null|undefined)[]} [hints] Model, printer name, host name from the connection or diagnostics
 * @returns {boolean}
 */
export const isK2Family = (hints = []) => hints.some((h) => K2_FAMILY.test(String(h || '')));

/**
 * Collect chunks of the response body until the limit is reached (the rest is not loaded).
 * @param {AsyncIterable<any>} body Response body
 * @param {number} max Limit in bytes
 * @param {Buffer[]} parts the chunks read end up here
 * @returns {Promise<void>}
 */
async function drain(body, max, parts) {
  let sum = 0;
  for await (const piece of body) {
    const b = Buffer.from(piece);
    parts.push(sum + b.length > max ? b.subarray(0, max - sum) : b);
    sum += b.length;
    if (sum >= max) break; // leaving the loop also aborts the download
  }
}

/**
 * Read the response up to the limit; anything larger is cut off.
 * @param {Response} r Response
 * @param {number} max Limit in bytes
 * @returns {Promise<string>} Text of the first max bytes
 */
async function readCut(r, max) {
  if (!r.body) return '';
  /** @type {Buffer[]} */ const parts = [];
  try { await drain(r.body, max, parts); } catch { /* deadline or abort: what was read so far counts */ }
  return Buffer.concat(parts).toString('utf8');
}

/**
 * One request without automatic redirect; errors (unreachable, deadline) give null.
 * @param {string} url Address
 * @param {AbortSignal} signal Overall deadline
 * @returns {Promise<Response|null>}
 */
async function fetchOnce(url, signal) {
  try { return await fetch(url, { signal, redirect: 'manual' }); } catch { return null; /* unreachable or deadline: no page */ }
}

/**
 * Target of a redirect if allowed: same origin (host and port) as the first address, only on the printer itself.
 * @param {string} where Value of Location
 * @param {string} from Address of the response
 * @param {string} first first address of the probe
 * @param {string} base Base URL of the printer
 * @returns {string|null}
 */
function allowedTarget(where, from, first, base) {
  let next;
  try { next = new URL(where, from); } catch { return null; /* not a valid target */ }
  return next.origin === new URL(first).origin && isOnPrinter(next.href, base) ? next.href : null;
}

/**
 * Text of a response; empty on an error status (the body is not loaded).
 * @param {Response} r Response
 * @param {number} max Limit in bytes
 * @returns {Promise<string>}
 */
async function bodyText(r, max) {
  if (r.ok) return readCut(r, max);
  await r.body?.cancel().catch(() => {}); // do not load the rest of the response
  return '';
}

/**
 * Read one page; redirects only up to the limit and only on the same host and port.
 * @param {string} first Address
 * @param {string} base Base URL of the printer
 * @param {{ max: number, redirects: number, signal: AbortSignal }} opt Read limit, allowed redirects, overall deadline
 * @returns {Promise<{ status: number|null, text: string, url: string, redirects: number }>}
 */
async function getPage(first, base, { max, redirects, signal }) {
  let url = first, n = 0;
  for (;;) {
    const r = await fetchOnce(url, signal);
    if (!r) return { status: null, text: '', url, redirects: n };
    const where = r.status >= REDIRECT_FROM && r.status < REDIRECT_TO ? r.headers.get('location') : null;
    if (!where) return { status: r.status, text: await bodyText(r, max), url, redirects: n };
    await r.body?.cancel().catch(() => {}); // do not load the rest of the redirect
    const next = n < redirects ? allowedTarget(where, url, first, base) : null;
    if (!next) return { status: r.status, text: '', url, redirects: n };
    url = next; n++;
  }
}

/**
 * Addresses of the included scripts (same origin as the page only, at most SCRIPTS_MAX, without duplicates).
 * @param {string} html Text of the start page
 * @param {string} pageUrl Address of the start page (after redirects)
 * @param {string} base Base URL of the printer
 * @returns {string[]}
 */
function scriptUrls(html, pageUrl, base) {
  /** @type {string[]} */ const found = [];
  const origin = new URL(pageUrl).origin;
  for (const m of html.matchAll(/<script\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const [, quoted, single, bare] = m;
    const src = (quoted ?? single ?? bare ?? '').trim();
    if (!src) continue;
    let u;
    try { u = new URL(src, pageUrl); } catch { continue; /* not a valid link */ }
    u.hash = '';
    if (u.origin !== origin || !isOnPrinter(u.href, base) || found.includes(u.href)) continue; // foreign origin: do not load
    found.push(u.href);
    if (found.length >= SCRIPTS_MAX) break;
  }
  return found;
}

/**
 * Marker in the text (case-insensitive).
 * @param {string} text
 * @returns {string[]} markers found, lower case
 */
const marksIn = (text) => { const t = text.toLowerCase(); return LIVE_MARKS.map((x) => x.toLowerCase()).filter((x) => t.includes(x)); };

/**
 * Read port 8000 of the printer and check for markers (without cache).
 * @param {string} base Base URL of the printer
 * @param {{ totalMs?: number }} [opt] Overall deadline (only tests change it)
 * @returns {Promise<LiveProbe|null>} Result; null for an invalid address or a foreign host
 */
export async function probeNow(base, { totalMs = TOTAL_TIMEOUT_MS } = {}) {
  let url;
  try { const u = new URL(base); u.port = String(LIVE_PORT); u.pathname = '/'; u.search = ''; u.hash = ''; url = u.href; } catch { return null; } // not a valid address
  if (!isOnPrinter(url, base)) return null;
  const signal = AbortSignal.timeout(totalMs);
  const page = await getPage(url, base, { max: PAGE_MAX_BYTES, redirects: REDIRECTS_MAX, signal });
  const marks = new Set(marksIn(page.text));
  /** @type {string[]} */ const scripts = [];
  if (page.status === HTTP_OK) {
    const urls = scriptUrls(page.text, page.url, base);
    const texts = await Promise.all(urls.map(async (u) => {
      const r = await getPage(u, base, { max: SCRIPT_MAX_BYTES, redirects: 0, signal });
      return { u, ...r };
    }));
    for (const t of texts) { scripts.push(new URL(t.u).pathname); marksIn(t.text).forEach((x) => marks.add(x)); }
  }
  return { url: page.url, status: page.status, length: Buffer.byteLength(page.text), marks: [...marks], scripts, redirects: page.redirects };
}

/**
 * Probe with cache (hit 5 minutes, failure 1 minute).
 * @param {string} base Base URL of the printer
 * @returns {Promise<LiveProbe|null>}
 */
async function probe(base) {
  let key;
  try { key = new URL(base).hostname; } catch { return null; /* not a valid address */ }
  const hit = cache.get(key);
  if (hit && monoMs() - hit.at < (hit.probe.marks.length ? CACHE_MS : CACHE_MISS_MS)) return hit.probe;
  const p = await probeNow(base);
  if (p) cache.set(key, { at: monoMs(), probe: p });
  return p;
}

/**
 * Is it a live page? Marker found, or: K2 family, still image without image and the page answers with 200.
 * @param {LiveProbe|null} p Result of the probe
 * @param {boolean} k2 Printer belongs to the K2 family
 * @returns {boolean}
 */
const isLive = (p, k2) => !!p && (p.marks.length > 0 || (k2 && p.status === HTTP_OK));

/**
 * Address of the live page if the printer offers its image only that way (result is remembered).
 * It is only called after a still image without image; the K2 family then suffices with "page answers 200".
 * @param {string} base Base URL of the printer
 * @param {(string|null|undefined)[]} [hints] Model, name, host name (for the K2 family)
 * @returns {Promise<string|null>} Address or null
 */
export async function liveVideoUrl(base, hints = []) {
  const p = await probe(base);
  return p && isLive(p, isK2Family(hints)) ? p.url : null;
}

/**
 * Turn a camera error into the matching one: if the printer answers without image and has a live page, the hint.
 * If the probe recognizes nothing, the error stays; for the K2 family it carries `liveTip` (address of the page to open yourself).
 * @param {Error} e Error of the still image request
 * @param {string} base Base URL of the printer
 * @param {(string|null|undefined)[]} [hints] Model, name, host name
 * @returns {Promise<Error>} LiveOnlyError or the original error
 */
export async function liveOnlyOr(e, base, hints = []) {
  if (!NO_STILL.test(String(e && e.message))) return e;
  const k2 = isK2Family(hints), p = await probe(base);
  if (isLive(p, k2)) return new LiveOnlyError(/** @type {LiveProbe} */ (p).url);
  if (k2 && p) Object.assign(e, { liveTip: p.url });
  return e;
}

/**
 * Record the probe for the diagnostics recording: status, length, markers, script paths. No page content, no address.
 * @param {string} base Base URL of the printer
 * @param {(base: string, path: string, answer: any) => void} report where the answer goes (listener of the diagnostics)
 * @returns {Promise<void>}
 */
export async function recordLiveProbe(base, report) {
  const p = await probeNow(base);
  // null: printer on this host or invalid address, the rule "only on the printer itself" then allows no probe
  report(base, 'camera/live-probe', p ? { status: p.status, length: p.length, marks: p.marks, scripts: p.scripts, redirects: p.redirects }
    : { status: null, length: 0, marks: [], scripts: [], redirects: 0, not_checked: true });
}
