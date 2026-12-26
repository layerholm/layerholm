// Guest gateway and port (same gap as with startServer, see start-port-test.mjs): start() gets the ports from freePort(), which releases them before the start.
// If someone takes them in between, the gateway fails with EADDRINUSE. The gateway must then not count as started, and start() picks new ports.
// The stranger here listens deterministically on the first offered guest port (instead of waiting for a coincidence under load).
// Counter-check: with the old start() (one attempt, no comparison of the ports) 'laeuft' is false and the test red.
import http from 'node:http';
import fs from 'node:fs';
import { ok, freePort, tempDir } from './helpers.mjs';
import { run, start } from './gateway-helpers.mjs';

const hits = /** @type {string[]} */ ([]);
const foreign = http.createServer((req, res) => { hits.push(`${req.method} ${req.url}`); res.end('{}'); });
await new Promise((r) => foreign.listen(0, '127.0.0.1', () => r(undefined)));
const taken = /** @type {import('node:net').AddressInfo} */ (foreign.address()).port;

const data = tempDir('lh-gateway-port-');
run(data, {}, '--create-key');
const offered = [taken];
const g = await start(data, {}, undefined, async () => (offered.length ? /** @type {number} */ (offered.shift()) : freePort()));
try {
  const guestPort = Number(new URL(g.G).port);
  ok(g.p.exitCode === null && guestPort !== taken, `Pforte läuft nach EADDRINUSE auf neuen Ports (Gäste-Port ${guestPort} statt ${taken})`);
  ok(g.log().includes(`Gäste-Port ${guestPort},`), 'Startzeile des eigenen Prozesses nennt den neuen Gäste-Port');
  ok(hits.length === 0, `der Fremde bekam keine Anfrage (${hits.join(', ')})`);
} finally {
  await g.stop();
  foreign.close();
  fs.rmSync(data, { recursive: true, force: true });
}
