// Test server and port (cause of the flaky tests long-term and diagnosis under load): freePort() releases the port before the start.
// If another process takes it in between (e.g. the fake of a simultaneous test), the server fails with EADDRINUSE,
// but fetch reaches the stranger. startServer reported "ready" and the test talked to the fake (response 200 with { result: {} }
// to everything). Now: ready only with its own start line for exactly this port; on EADDRINUSE a new port.
import http from 'node:http';
import { ok, startServer, client, freePort } from './helpers.mjs';

/** Foreign process like the Moonraker fake: answers everything with 200. @returns {Promise<{ port: number, hits: string[], close: () => void }>} */
async function foreignStart() {
  const hits = [];
  const srv = http.createServer((req, res) => { hits.push(`${req.method} ${req.url}`); res.setHeader('content-type', 'application/json'); res.end('{"result":{}}'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(undefined)));
  return { port: /** @type {import('node:net').AddressInfo} */ (srv.address()).port, hits, close: () => srv.close() };
}

// 1. fixed port on which a stranger is already listening: not "ready", and the stranger gets no requests from the test
const foreign = await foreignStart();
const fixed = await startServer({ port: foreign.port });
ok(!/läuft auf/.test(fixed.log()), 'Fremder auf dem Port: Server meldet sich nicht als gestartet');
ok(foreign.hits.length === 0, `Fremder bekam keine Anfrage des Testrahmens (${foreign.hits.join(', ')})`);
await fixed.stop();

// 2. self-chosen port that a stranger takes in between: second attempt with a new port, responses come from the Layerholm server
const offered = [foreign.port];
const s = await startServer({ ports: async () => offered.length ? /** @type {number} */ (offered.shift()) : freePort() });
const call = client(s.H);
const setup = await call('POST', 'auth/setup', { name: 'chef', password: 'secret123' });
ok(s.port !== foreign.port && s.log().includes(`:${s.port}`), `neuer Port nach EADDRINUSE (${s.port} statt ${foreign.port})`);
ok(setup.status === 200 && setup.body.user && setup.body.user.name === 'chef', `Antwort kommt vom Layerholm-Server (${setup.status})`);
ok(foreign.hits.length === 0, `Fremder bekam auch dann keine Anfrage (${foreign.hits.join(', ')})`);
await s.stop();
foreign.close();
