// Preloader for tests/camera-live-test.mjs: replaces fetch in the test server with dummies for printers in the test network 192.0.2.x
// (no packet ever leaves). Every access to port 8000 appears as "LIVEPROBE <address>" in the server log.
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(900, 7)]);
const LIVE_PAGE = '<html><title>Video On Demand</title><script>fetch("/call/webrtc_local")</script></html>';
/** JSON response. @param {any} o @param {number} [status] @returns {Response} */
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const real = globalThis.fetch;
/** Image response. @returns {Response} */
const jpeg = () => new Response(JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } });
/** Connection refused. @returns {Promise<never>} */
const refused = () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));
/**
 * Port 8000: live page on the K2 (.10, .13), page without marker with 200 (.16), otherwise 404; every access appears in the log.
 * @param {string} host host name
 * @param {number} last last part of the address
 * @returns {Response}
 */
function livePort(host, last) {
  process.stderr.write(`LIVEPROBE ${host}\n`);
  if (last === 16) return new Response('<html><title>Drucker</title></html>', { status: 200, headers: { 'content-type': 'text/html' } });
  return [10, 13].includes(last) ? new Response(LIVE_PAGE, { status: 200, headers: { 'content-type': 'text/html' } }) : new Response('nope', { status: 404 });
}
/** Moonraker (port 7125): camera list depending on the printer. @param {string} p path @param {number} last @returns {Response} */
function moonraker(p, last) {
  if (p !== '/server/webcams/list') return json({ result: {} });
  if (last === 12) return json({ result: { webcams: [{ enabled: true, snapshot_url: 'http://192.0.2.12/cam.jpg' }] } });
  return last === 11 ? json({ error: 'x' }, 404) : json({ result: { webcams: [] } });
}
/** Replacement for fetch: printers in the test network 192.0.2.x, everything else as before. @param {any} input @param {any} init @returns {Promise<Response>} */
globalThis.fetch = async (input, init) => {
  const u = new URL(typeof input === 'string' ? input : input.url || String(input));
  if (!u.hostname.startsWith('192.0.2.')) return real(input, init);
  const last = Number(u.hostname.split('.')[3]), p = u.pathname;
  if (u.port === '8000') return livePort(u.hostname, last);
  if (u.port === '8080') return last === 14 ? new Response(JPEG, { status: 200 }) : refused();
  if (u.port === '7125') return moonraker(p, last);
  if (p === '/cam.jpg' || (p === '/webcam/' && last === 11)) return jpeg();
  return new Response('not found', { status: 404 });
};
