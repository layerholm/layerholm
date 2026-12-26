// Fake WLED lamp for tests: collects the JSON bodies posted to /json/state.
import http from 'node:http';

/**
 * Start a fake lamp on a free local port.
 * @returns {Promise<{ port: number, srv: http.Server, got: Record<string, any>[] }>} `got` holds the state bodies in the order they arrived
 */
export function startFakeWled() {
  return new Promise((resolve) => {
    const fake = { port: 0, srv: http.createServer(), got: /** @type {Record<string, any>[]} */ ([]) };
    fake.srv.on('request', (req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        if (req.method === 'POST' && req.url === '/json/state') fake.got.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        res.setHeader('content-type', 'application/json');
        res.end('{"success":true}');
      });
    });
    fake.srv.listen(0, '127.0.0.1', () => { fake.port = /** @type {any} */ (fake.srv.address()).port; resolve(fake); });
  });
}

/**
 * Colour of a state body as "r,g,b", or "off".
 * @param {Record<string, any>|undefined} body
 * @returns {string}
 */
export function colorOf(body) {
  if (!body) return 'none';
  return body.on === false ? 'off' : body.seg[0].col[0].join(',');
}
