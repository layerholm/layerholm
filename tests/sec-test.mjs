// Security probes: CSRF (foreign origin), throttling on failed attempts, protective headers, zip bomb in the 3MF upload.
// Formerly run against a test server started by hand on port 3092 – now the test starts its own server
// (free port, empty data folder, account "chef" is created).
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { checkModelFile } from '../layerholm/lib/library/model-check.js';
import { client, ok, startServer } from './helpers.mjs';

const app = await startServer();
const B = app.H;
const call = client(app.H);
try {
  ok((await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') })).status === 200, 'Testkonto angelegt');

  // ---- CSRF: foreign origin ----
  const csrfOrigin = (await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'text/plain' },
    body: '{"name":"x","password":"y"}' })).status;
  ok(csrfOrigin === 403, `POST mit fremdem Origin abgewiesen (${csrfOrigin})`);
  const csrfSfs = (await fetch(`${B}/api/labels/cap.3mf?count=1`, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status;
  ok(csrfSfs === 403, `GET mit Sec-Fetch-Site: cross-site abgewiesen (${csrfSfs})`);
  const sameOrigin = (await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { Origin: B, 'Content-Type': 'application/json' },
    body: '{"name":"niemand","password":"falsch12"}' })).status;
  ok(sameOrigin === 401, `eigene Herkunft, falsches Passwort → 401 (${sameOrigin})`);

  // ---- Throttling: 7 failed attempts for one name ----
  const codes = [];
  for (let i = 0; i < 7; i++) {
    const r = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'bruteprobe', password: `falsch${i}xx` }) });
    codes.push(r.status);
  }
  ok(codes[0] === 401 && codes.at(-1) === 429, `Fehlversuche werden gebremst: ${codes.join(',')}`);

  // ---- protective headers ----
  const h = (await fetch(`${B}/`)).headers;
  ok(h.get('x-content-type-options') === 'nosniff', `X-Content-Type-Options: ${h.get('x-content-type-options')}`);
  ok(h.get('x-frame-options') === 'SAMEORIGIN', `X-Frame-Options: ${h.get('x-frame-options')}`);
  const csp = h.get('content-security-policy') || '';
  ok(/default-src 'self'/.test(csp) && !/script-src[^;]*'unsafe-inline'/.test(csp), `CSP ohne Inline-Skripte: ${csp.slice(0, 90)}`);

  // ---- Zip bomb: entry declares 1000 bytes but contains 200 MB of zeros ----
  const big = zlib.deflateRawSync(Buffer.alloc(200 * 1024 * 1024));
  const name = Buffer.from('3D/3dmodel.model');
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(0, 14); local.writeUInt32LE(big.length, 18); local.writeUInt32LE(1000, 22); local.writeUInt16LE(name.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(8, 10);
  cen.writeUInt32LE(big.length, 20); cen.writeUInt32LE(1000, 24); cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(0, 42);
  const lp = Buffer.concat([local, name, big]);
  const cd = Buffer.concat([cen, name]);
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(lp.length, 16);
  const t0 = Date.now(), m0 = process.memoryUsage().rss;
  let bomb = 'accepted';
  try { await checkModelFile(Buffer.concat([lp, cd, eocd]), 'bomb.3mf'); } catch (e) { bomb = `rejected: ${e.message.slice(0, 80)}`; }
  const ms = Date.now() - t0, mb = Math.round((process.memoryUsage().rss - m0) / 1048576);
  ok(bomb.startsWith('rejected') && ms < 5000 && mb < 150, `Zip-Bombe ${bomb} (${ms} ms, +${mb} MB)`);
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  app.stop();
}
