// Network scan of the power page (GET power/scan?ips=..., test run 10 pass 3, a3cd3-02): only private addresses, only expected ports,
// at most 16 addresses, at most 6 scans per minute, every scan and every rejection is in the log. Target is a dummy on 127.0.0.1.
import http from 'node:http';
import { ok, startServer, client, waitUntil } from './helpers.mjs';

let hit = 0;
const stub = http.createServer((req, res) => { hit++; res.writeHead(404); res.end(); });
await new Promise((r) => stub.listen(0, '127.0.0.1', r));
const STUBS_PORT = /** @type {import('node:net').AddressInfo} */ (stub.address()).port;
const PW = 'test-password-123';

/** Start the server with or without an additionally allowed port, create accounts. @param {Record<string, string>} env @returns {Promise<any>} */
async function ready(env) {
  const s = await startServer({ env });
  const call = client(s.H);
  await call('POST', 'auth/setup', { name: 'admin', password: PW }, 'a');
  await call('POST', 'users', { name: 'shop', password: PW, role: 'workshop' }, 'a');
  await call('POST', 'users', { name: 'guest1', password: PW, role: 'view' }, 'a');
  await call('POST', 'auth/login', { name: 'shop', password: PW }, 'w');
  await call('POST', 'auth/login', { name: 'guest1', password: PW }, 'g');
  return { s, call };
}

const A = await ready({});
try {
  const { call } = A;
  /**
   * Trigger a network scan.
   * @param {string} ips addresses
   * @param {string} [who] account
   * @returns {Promise<{ status: number, body: any }>}
   */
  function scan(ips, who = 'a') {
    return call('GET', `power/scan?ips=${encodeURIComponent(ips)}`, undefined, who);
  }
  const r1 = await scan('8.8.8.8');
  ok(r1.status === 400 && /Heimnetz|privat/i.test(JSON.stringify(r1.body)), `öffentliche Adresse wird abgewiesen (${r1.status} ${JSON.stringify(r1.body)})`);
  const r2 = await scan('1.1.1.1:80');
  ok(r2.status === 400, `öffentliche Adresse mit Port 80 auch (${r2.status})`);
  const r3 = await scan(`127.0.0.1:${STUBS_PORT}`);
  ok(r3.status === 400 && /Port/.test(JSON.stringify(r3.body)) && hit === 0,
    `fremder Port auf einer privaten Adresse wird abgewiesen, Attrappe nicht angefragt (${r3.status}, Treffer ${hit})`);
  const r4 = await scan(Array.from({ length: 17 }, (_, i) => `10.0.0.${i + 1}`).join(','));
  ok(r4.status === 400 && /höchstens/.test(JSON.stringify(r4.body)), `mehr als 16 Adressen werden abgewiesen (${r4.status})`);
  ok((await scan('10.0.0.1', 'g')).status === 403, 'Rolle „Ansicht“ bleibt gesperrt');
  const log = JSON.stringify((await call('GET', 'log?limit=200', undefined, 'a')).body);
  ok(/Netzscan/.test(log) && /8\.8\.8\.8/.test(log), 'Abweisungen stehen im Protokoll mit der Adresse');
  ok(/admin/.test(log.match(/Netzscan[^}]*/)?.[0] || ''), 'Protokoll nennt das Konto');
  // Throttle: at most 6 scans per minute (4 already happened)
  const more = [];
  for (let i = 0; i < 4; i++) more.push((await scan('8.8.4.4')).status);
  ok(more.includes(429), `Bremse greift nach 6 Scans je Minute (${more.join(',')})`);
} catch (err) { ok(false, `Fehler: ${err.stack}`); }
await A.s.stop();

const B = await ready({ LAYERHOLM_SCAN_PORTS: String(STUBS_PORT) });
try {
  const { call } = B;
  const r = await call('GET', `power/scan?ips=${encodeURIComponent(`127.0.0.1:${STUBS_PORT}`)}`, undefined, 'w');
  ok(r.status === 200 || r.status === 400, `Gegenprobe: erwarteter Port auf privater Adresse wird abgefragt (${r.status})`);
  ok(await waitUntil(() => hit >= 1, 3000), `Attrappe wurde angefragt (Treffer ${hit})`);
  const log = JSON.stringify((await call('GET', 'log?limit=200', undefined, 'a')).body);
  ok(/Netzscan/.test(log) && /shop/.test(log), 'erlaubter Scan steht ebenfalls im Protokoll, mit dem Konto');
} catch (err) { ok(false, `Fehler B: ${err.stack}`); }
await B.s.stop();
stub.close();
