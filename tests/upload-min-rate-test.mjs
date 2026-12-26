// Minimum rate and upload slots (server.js bodyMinRate, lib/guests/wish-files.js): trickle uploads are cut off after the
// startup time, even with an up-front buffer sent (sliding window instead of average since the start); the workshop has
// at most one upload at a time (guests upload only via the gateway since M9); a long
// route with a small, fully arrived body is not cut off (restoring a backup).
// Startup time shortened via an environment variable (otherwise 30 s, minimum rate 1 KB/s). Usage: node tests/upload-min-rate-test.mjs
import net from 'node:net';
import crypto from 'node:crypto';
import { ok, startServer, client, waitUntil } from './helpers.mjs';

// start the other server (long route) right away - its start takes a good 2 s, it is only needed later
const longStart = startServer({ env: { BODY_STARTUP_MS: '10' } }); // check interval 10 ms
const s = await startServer({ env: { BODY_STARTUP_MS: '1500' } });
const call = client(s.H);
const port = Number(new URL(s.H).port);
const STL = 'solid teil\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid teil\n';
/**
 * File upload that first sends a buffer and then one byte every 0.3 s; measures when the server cuts off or answers.
 * @param {string} path
 * @param {string} cookie
 * @param {number} [supply] this many bytes at once
 * @returns {Promise<{ ms: number, answer: string }>}
 */
function troepfeln(path, cookie, supply = 0) {
  return new Promise((resolve) => {
    const start = Date.now(), sock = net.connect(port, '127.0.0.1');
    let answer = '';
    sock.on('error', () => {});
    sock.on('data', (d) => { answer += d.toString('latin1'); });
    sock.write(`POST ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nOrigin: ${s.H}\r\nCookie: ${cookie}\r\nContent-Type: application/octet-stream\r\n`
      + 'Content-Length: 1000000\r\n\r\nsolid x\n');
    // buffer only after the start of the measurement (not in the same packet as the headers), then trickle
    setTimeout(() => { if (!sock.destroyed && supply) sock.write(' '.repeat(supply)); }, 200); // the sender under test: what and when it sends
    const t = setInterval(() => { if (!sock.destroyed) sock.write(' '); }, 300);
    // emergency brake after 20 s - cancel on close, otherwise the timer would keep the script alive until then
    const emergencyStop = setTimeout(() => sock.destroy(), 20000); // upper limit only
    sock.on('close', () => { clearInterval(t); clearTimeout(emergencyStop); resolve({ ms: Date.now() - start, answer: answer.split('\r\n')[0] }); });
  });
}
/**
 * Normal upload.
 * @param {string} path
 * @param {string} cookie
 * @returns {Promise<number>} Status
 */
const upload = async (path, cookie) => (await fetch(`${s.H}${path}`, { method: 'POST', headers: { cookie, origin: s.H, 'content-type': 'application/octet-stream' }, body:
  STL })).status;
/**
 * Log in and get the cookie.
 * @param {string} name
 * @param {string} pw
 * @returns {Promise<string>}
 */
async function login(name, pw) {
  const r = await fetch(`${s.H}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.H }, body: JSON.stringify({ name, password: pw }) });
  return (r.headers.get('set-cookie') || '').split(';')[0];
}
try {
  const PW = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  const st = (await call('GET', 'settings')).body;
  await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), wishes: true } } });
  const chef = await login('chef', PW);
  const wAdmin = (await call('POST', 'wishes', { title: 'Halter' })).body;
  const w2 = (await call('POST', 'wishes', { title: 'Clip' })).body;
  const path = (id) => `/api/wishes/${id}/file?name=part.stl`;

  // ---- Trickle with buffer: earlier ~1 s delay per KB of buffer, now cut off in the sliding window ----
  const withSupply = await troepfeln(path(wAdmin.id), chef, 20000);
  ok(withSupply.ms < 9000, `Tröpfeln nach 20 KB Vorrat getrennt nach ${withSupply.ms} ms (vorher ≈ 20 s und mehr)`);

  // ---- Workshop: at most one upload at a time; afterwards the slot is free again ----
  // no fixed pause: a busy machine needs longer to take the first upload. A probe that gets ahead of it takes the slot itself and
  // the trickling upload is turned away – then start over.
  let running, second = 0, lost = true;
  for (let n = 0; n < 5 && lost; n++) {
    lost = false;
    running = troepfeln(path(wAdmin.id), chef);
    running.then((r) => { if (/ 429/.test(r.answer)) lost = true; });
    await waitUntil(async () => lost || (second = await upload(path(w2.id), chef)) === 429, 5000, 200);
  }
  ok(second === 429, `zweiter gleichzeitiger Upload der Werkstatt: ${second}`);
  const g = await running;
  ok(g.ms < 9000, `Tröpfel-Upload getrennt nach ${g.ms} ms`);
  ok(await upload(path(w2.id), chef) !== 429, 'danach ist der Platz wieder frei');

  // simulate "voll" (full): limit just above the free space (larger than the whole disk no longer works since F9d-04)
  await call('PUT', 'settings', { storage_min_free_mb: Math.ceil((await call('GET', 'storage')).body.free / 1048576) + 100 });
  const full = await upload(path(wAdmin.id), chef);
  ok(full === 507, `Platte (laut Einstellung) voll: Upload abgelehnt (${full})`);
  await call('PUT', 'settings', { storage_min_free_mb: 300 });

  // ---- long route with a small body "{}": is not cut off although it counts longer than the startup time ----
  const long = await longStart;
  try {
    const c2 = client(long.H);
    await c2('POST', 'auth/setup', { name: 'chef', password: PW });
    for (let i = 0; i < 300; i++) await c2('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: `Farbe ${i}`, weight_g: 1000, notes: 'x'.repeat(2000) });
    const backupList = (await c2('POST', 'backups', {})).body; // list of the backups, newest first
    const t0 = Date.now();
    const r = await c2('POST', `backups/${encodeURIComponent(backupList[0].name)}/restore`, {});
    const duration = Date.now() - t0;
    ok(r.status === 200, `Zurückspielen mit Körper „{}“: ${r.status} nach ${duration} ms`);
    ok(duration > 30, `die Route lief länger als drei Prüftakte (${duration} ms) – sonst bewiese der Test nichts`);
  } finally { long.stop(); }
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  await s.stop();
  for (const p of [longStart]) await (await p).stop(); // already ended: harmless
}
