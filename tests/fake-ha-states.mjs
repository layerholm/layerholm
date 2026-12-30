// Stand-in Home Assistant on 127.0.0.1 that answers GET /api/states. `ha.mode` changes what it does: 'ok', 'hang' (never answers), 401, 500.
import http from 'node:http';

export const FAKE_HA_TOKEN = 'secret-access-key';

/** One state as Home Assistant sends it. @param {string} id @param {string} state @param {Record<string, any>} [attributes] @param {number} [ageMs] @returns {object} */
export function haState(id, state, attributes = {}, ageMs = 0) {
  const at = new Date(Date.now() - ageMs).toISOString();
  return { entity_id: id, state, attributes, last_changed: at, last_updated: at, last_reported: at };
}

/** Answer one request as the mode says. @param {{ mode: any, states: object[], hits: number }} ha @param {http.IncomingMessage} req @param {http.ServerResponse} res */
function answer(ha, req, res) {
  if (req.url !== '/api/states') { res.writeHead(404); res.end(); return; }
  ha.hits += 1;
  if (ha.mode === 'hang') return;
  const refused = req.headers.authorization !== `Bearer ${FAKE_HA_TOKEN}` ? 401 : typeof ha.mode === 'number' ? ha.mode : 0;
  if (refused) { res.writeHead(refused); res.end(); return; }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(ha.states));
}

/** Start the stand-in. @param {object[]} states @returns {Promise<{ url: string, mode: any, states: object[], hits: number, stop: () => void }>} */
export async function startFakeHaStates(states) {
  const ha = { url: '', mode: /** @type {any} */ ('ok'), states, hits: 0, stop };
  const server = http.createServer((req, res) => answer(ha, req, res));
  /** Close with all connections, also a hanging one. */
  function stop() {
    server.closeAllConnections();
    server.close();
  }
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(undefined)));
  ha.url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
  return ha;
}
