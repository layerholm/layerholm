/* Layerholm – Read offline (feature "offline").
   Network first, always; only if the server is unreachable does the last seen state come from the storage
   of the device (with marker x-layerholm-offline so that the app shows "Offline"). Changes do not go through here:
   the app queues them itself and replays them later (public/offline.js, offlineQueue).
   Own namespace (service worker, not in index.html); type check via tools/type-check/tsconfig.sw.json. */
// Every other cache of this address is one of an earlier version (different name, e.g. after renaming files and paths): deleted on activation.
const CACHE = 'lh-offline-v2';
// Only these read-only endpoints are cached (allowlist) – never users, log, notification,
// printer or Home Assistant configuration, backups or exports. Pages/scripts of the app (without /api/) always.
const ALLOW = new RegExp('^/api/(spools|locations|own_kinds|sorts|suggest|settings|ams_units|spool_tare|printer/list|emptyspools|shopping|prints|projects|parts'
  + '|planned|queue/fit|incoming|purchases|expenses|maintenance|calib|forecast|version|changelog|auth/state|stockplus/|printplus/|sales/board'
  + '|sales/calendar|wishes)(/|\\?|$)');
/** Never cache large files (videos, models, backups, exports). */
const NEVER_SAVE = /\.(mp4|3mf|stl|gcode|zip|db|csv|pdf)$/i;
/** Response when neither network nor a cached state is available. */
const OFFLINE_TEXT = JSON.stringify({ error: 'Offline: Diese Seite wurde auf diesem Gerät noch nicht geöffnet' });

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('message', (e) => { if (e.data === 'clear') e.waitUntil(caches.delete(CACHE)); });

/**
 * Should the service worker handle this request at all? Only GET of the own site, for /api/ only the allowlist.
 * @param {Request} req request
 * @returns {boolean}
 */
function swHandles(req) {
  if (req.method !== 'GET') return false;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin) return false;
  if (u.pathname.startsWith('/api/') && !ALLOW.test(u.pathname)) return false;
  return !NEVER_SAVE.test(u.pathname);
}

/**
 * Remember a network response for later (with timestamp x-layerholm-cached-at); errors while storing do not matter.
 * @param {FetchEvent} e event (keeps the worker alive until stored)
 * @param {Request} req request
 * @param {Response} res response from the network
 * @returns {void}
 */
function swRemember(e, req, res) {
  const ct = res.headers.get('content-type') || '';
  if (!res.ok || res.type !== 'basic' || ct.includes('event-stream')) return;
  const copy = res.clone();
  e.waitUntil((async () => {
    const h = new Headers(copy.headers);
    h.set('x-layerholm-cached-at', new Date().toISOString());
    const c = await caches.open(CACHE);
    await c.put(req, new Response(await copy.blob(), { status: copy.status, headers: h }));
  })().catch(() => {})); // storage full or similar: then simply without an offline state
}

/**
 * Without network: deliver the last stored state (for a page load, if need be the start page), otherwise 503.
 * @param {Request} req request
 * @returns {Promise<Response>}
 */
async function swFromStorage(req) {
  const c = await caches.open(CACHE);
  let hit = await c.match(req);
  if (!hit && req.mode === 'navigate') hit = await c.match('/');
  if (hit) {
    const h = new Headers(hit.headers);
    h.set('x-layerholm-offline', '1');
    return new Response(await hit.blob(), { status: hit.status, headers: h });
  }
  return new Response(OFFLINE_TEXT, { status: 503, headers: { 'content-type': 'application/json', 'x-layerholm-offline': '1' } });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (!swHandles(req)) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      swRemember(e, req, res);
      return res;
    } catch {
      return swFromStorage(req);
    }
  })());
});
