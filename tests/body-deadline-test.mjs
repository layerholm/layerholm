// Time limits when receiving request bodies (external audit 29.11., EXT-2): a stalled body is cut off after the
// idle limit, a trickling JSON body after the deadline; requests without a body and normal JSON requests
// behave as before. The limits are shortened here via environment variable.
import net from 'node:net';
import { ok, startServer } from './helpers.mjs';

const s = await startServer({ env: { BODY_IDLE_MS: '1500', JSON_BODY_DEADLINE_MS: '2500' } });
const port = Number(new URL(s.H).port);
/**
 * Send a raw HTTP request and measure when the server closes the connection.
 * @param {string} head request header
 * @param {(sock: net.Socket) => void} [on] then sends further parts (delayed)
 * @returns {Promise<{ ms: number, answer: string }>}
 */
function raw(head, on = () => {}) {
  return new Promise((resolve) => {
    const start = Date.now(), sock = net.connect(port, '127.0.0.1');
    let answer = '';
    sock.on('data', (d) => { answer += d; });
    sock.on('close', () => resolve({ ms: Date.now() - start, answer: answer }));
    sock.on('error', () => {});
    sock.write(head);
    on(sock);
    setTimeout(() => sock.destroy(), 10000).unref(); // emergency brake; does not keep the script alive for 10 s after the end
  });
}
try {
  const head = (pathLength) => `POST /api/auth/login HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: ${pathLength}\r\n\r\n`;
  // body announced but nothing arrives → cut off after the idle limit (1.5 s)
  const stalls = await raw(head(100) + '{"name":');
  ok(stalls.ms >= 1200 && stalls.ms < 4000, `stockender Körper nach Leerlauf getrennt (${stalls.ms} ms)`);
  // trickling (one character every 0.5 s, so never idle) → cut off after the JSON deadline (2.5 s)
  const drip = await raw(head(200), (sock) => { const t = setInterval(() => { if (!sock.destroyed) sock.write(' '); else clearInterval(t); }, 500); sock.on('close',
    () => clearInterval(t)); });
  ok(drip.ms >= 2000 && drip.ms < 5000, `tröpfelnder JSON-Körper nach der Frist getrennt (${drip.ms} ms)`);
  // normal requests unchanged
  const normal = await fetch(`${s.H}/api/auth/state`);
  ok(normal.status === 200, `GET ohne Körper normal (${normal.status})`);
  const json = await fetch(`${s.H}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.H }, body: JSON.stringify({ name: 'x', password: 'y' }) });
  ok(json.status >= 400 && json.status < 500, `normale JSON-Anfrage beantwortet (${json.status})`);
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  await s.stop();
}
