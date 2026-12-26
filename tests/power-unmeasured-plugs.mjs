// Stand-ins on 127.0.0.1 for sockets with and without power measurement: Home Assistant, Shelly (Gen2 RPC) and Tasmota.
// Used by tests/power-unmeasured-edge-test.mjs and tests/unit/power-unmeasured.test.mjs. Nothing goes to the network.
import http from 'node:http';

/** Start a server on a free port. @param {http.RequestListener} handler @returns {Promise<{ port: number, close: () => void }>} */
async function listen(handler) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  /** Close the server and its connections. */
  const close = () => { server.closeAllConnections(); server.close(); };
  return { port: /** @type {any} */ (server.address()).port, close };
}

/** Answer a request with a JSON body. */
const json = (res, body) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

/**
 * Home Assistant stand-in. `states` maps entity_id → { state, attributes }, service calls change the switch states.
 * @param {Record<string, { state: string, attributes?: object }>} states
 * @returns {Promise<{ url: string, states: Record<string, any>, calls: string[], close: () => void }>}
 */
export async function haFake(states) {
  const calls = [];
  /** Entry of the state list for one entity. */
  const entry = (id) => ({ entity_id: id, attributes: {}, ...states[id] });
  const s = await listen((req, res) => {
    const url = String(req.url);
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      if (url === '/api/states') return json(res, Object.keys(states).map(entry));
      const state = /^\/api\/states\/(.+)$/.exec(url);
      if (state) { if (!states[state[1]]) { res.writeHead(404); return res.end(); } return json(res, entry(state[1])); }
      const service = /^\/api\/services\/(\w+)\/turn_(on|off)$/.exec(url);
      if (!service || req.method !== 'POST') { res.writeHead(404); return res.end(); }
      const id = JSON.parse(body).entity_id;
      calls.push(`${service[1]}.turn_${service[2]} ${id}`);
      states[id] = { ...states[id], state: service[2] };
      return json(res, []);
    });
  });
  return { url: `http://127.0.0.1:${s.port}`, states, calls, close: s.close };
}

/**
 * Shelly stand-in: two relays, one with meter ("aenergy") when `meter` is true. Switch.Set changes "output".
 * @param {{ meter: boolean }} opt
 * @returns {Promise<{ address: string, plug: { output: boolean, meter: boolean, garbled: boolean }, calls: string[], close: () => void }>}
 */
export async function shellyFake({ meter }) {
  const plug = { output: false, meter, garbled: false };
  const calls = [];
  const s = await listen((req, res) => {
    const url = new URL(String(req.url), 'http://x');
    if (url.pathname === '/rpc/Shelly.GetDeviceInfo') return json(res, { mac: 'AA:BB:CC:00:11:22' });
    if (url.pathname === '/rpc/Switch.Set') { plug.output = url.searchParams.get('on') === 'true'; calls.push(url.search); return json(res, {}); }
    if (url.pathname !== '/rpc/Shelly.GetStatus') { res.writeHead(404); return res.end(); }
    if (plug.garbled) return json(res, { sys: {} });
    return json(res, { 'switch:0': { id: 0, output: plug.output, ...(plug.meter ? { apower: 42, aenergy: { total: 1000 } } : {}) } });
  });
  return { address: `127.0.0.1:${s.port}`, plug, calls, close: s.close };
}

/**
 * Tasmota stand-in, with or without energy monitoring.
 * @param {{ meter: boolean }} opt
 * @returns {Promise<{ address: string, plug: { on: boolean, meter: boolean, silent: boolean }, calls: string[], close: () => void }>}
 */
export async function tasmotaFake({ meter }) {
  const plug = { on: false, meter, silent: false };
  const calls = [];
  const s = await listen((req, res) => {
    const command = new URL(String(req.url), 'http://x').searchParams.get('cmnd') || '';
    calls.push(command);
    if (/^Status (8|10)$/.test(command)) return json(res, { StatusSNS: { Time: '2026-01-01T00:00:00', ...(plug.meter ? { ENERGY: { Power: 42, Total: 1 } } : {}) } });
    if (/^Power (On|Off)$/.test(command)) plug.on = command === 'Power On';
    else if (command !== 'Power') return json(res, { Command: 'Unknown' });
    if (plug.silent) return json(res, { WARNING: 'Need user=<username>&password=<password>' });
    return json(res, { POWER: plug.on ? 'ON' : 'OFF' });
  });
  return { address: `127.0.0.1:${s.port}`, plug, calls, close: s.close };
}
