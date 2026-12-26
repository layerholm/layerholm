// Addresses that only an admin enters (Home Assistant, PV, humidity, outlets, ntfy, webhook, AI): a redirect to another server never takes
// tokens, keys or the message along, and only admins may enter them. Stand-ins on 127.0.0.1: "first" redirects everything, "other" records.
import http from 'node:http';
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

/** requests that reached the other server */
const arrived = [];
/** requests that reached the first server, with their headers */
const asked = [];
/** Read a request body. @param {http.IncomingMessage} req @returns {Promise<string>} */
const bodyOf = async (req) => { let text = ''; for await (const c of req) text += c; return text; };
/** Listen on a free port. @param {http.Server} server @returns {Promise<string>} origin */
const listen = async (server) => {
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
};

const other = http.createServer(async (req, res) => {
  arrived.push({ url: req.url, headers: req.headers, body: await bodyOf(req) });
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end('{}');
});
const otherUrl = await listen(other);
const first = http.createServer(async (req, res) => {
  asked.push({ url: req.url, headers: req.headers, body: await bodyOf(req) });
  res.writeHead(307, { location: `${otherUrl}${req.url}` });
  res.end();
});
const firstUrl = await listen(first);

const S = await startServer();
const call = client(S.H);
/** Random password. @returns {string} */
const pw = () => crypto.randomBytes(9).toString('hex');

/**
 * Trigger a request of the app and check that the first server was asked and the other one got nothing.
 * @param {string} name
 * @param {() => Promise<any>} trigger
 * @returns {Promise<string>} the answer of the app as text
 */
async function stays(name, trigger) {
  const before = asked.length;
  const r = await trigger();
  const answer = JSON.stringify(r.body);
  ok(asked.length > before, `${name}: the entered address was asked`);
  ok(arrived.length === 0, `${name}: nothing reached the other server (${arrived.map((x) => x.url).join(' ')})`);
  arrived.length = 0;
  return answer;
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: pw() });
  for (const [name, role, who] of [['worker', 'workshop', 'w'], ['viewer', 'view', 'v']]) {
    const password = pw();
    await call('POST', 'users', { name, password, role });
    await call('POST', 'auth/login', { name, password }, who);
  }
  await setFeatures(call, { pv: true, humidity: true, power_meter: true, notify: true, api_keys: true, homeassistant: true });

  // --- Home Assistant: PV, humidity, outlets, export ---
  const token = `ha-${crypto.randomBytes(8).toString('hex')}`;
  await call('PUT', 'settings', { ha_url: firstUrl, ha_token: token, ha_grid_entity: 'sensor.grid', pv_enabled: 1 });
  const pv = await stays('PV test', () => call('POST', 'pv/test', {}));
  ok(/leitet weiter/.test(pv), `PV test says why (${pv})`);
  ok(asked.at(-1).headers.authorization === `Bearer ${token}`, 'the entered address itself gets the token');
  await stays('PV test with an address from the form', () => call('POST', 'pv/test', { url: firstUrl, token: 'form-token', entity: 'sensor.grid' }));
  const humid = await stays('humidity sensor', () => call('PUT', 'humidity/sensors', { location: 'Box', entity: 'sensor.box', max_rh: 40 }));
  ok(/leitet weiter/.test(humid), `humidity says why (${humid})`);
  await stays('outlet list from Home Assistant', () => call('GET', 'power/ha-outlets'));
  await call('PUT', 'homeassistant', { enabled: true, mode: 'rest' });
  const exported = await stays('Home Assistant connection test', () => call('POST', 'homeassistant/test'));
  ok(/leitet weiter/.test(exported), `the connection test says why (${exported})`);

  // --- notification: the topic works like a password ---
  await call('PUT', 'notify/config', { channel: 'ntfy', ntfy_server: firstUrl, ntfy_topic: 'secret-topic-4711' });
  const note = await stays('ntfy test message', () => call('POST', 'notify/test', {}));
  ok(/leitet weiter/.test(note), `ntfy says why (${note})`);

  // --- webhook and AI ---
  const hook = (await call('POST', 'interface/hooks', { name: 'x', url: `${firstUrl}/hook` })).body;
  await stays('webhook test', () => call('POST', `interface/hooks/${hook.id}/test`, {}));
  // fetch refuses an address with a login in it, so the message would fail every time
  const withLogin = firstUrl.replace('//', '//name:word@');
  for (const [method, route, body] of [['POST', 'interface/hooks', { name: 'l', url: withLogin }], ['PUT', `interface/hooks/${hook.id}`, { url: withLogin }],
    ['PUT', 'notify/config', { ntfy_server: withLogin }]]) {
    const r = await call(method, route, body);
    ok(r.status === 400 && /ohne Benutzer und Passwort/.test(r.body.error), `${method} ${route}: an address with a login is refused with the reason (${r.status})`);
  }
  await call('PUT', 'ai/settings', { ai_provider: 'openai', ai_api_url: firstUrl, ai_api_key: 'sk-test-key' });
  await stays('AI connection test', () => call('GET', 'ai/test'));

  // --- only an admin enters addresses ---
  const writes = [
    ['PUT', 'settings', { ha_url: otherUrl }], ['PUT', 'notify/config', { ntfy_server: otherUrl }], ['PUT', 'ai/settings', { ai_api_url: otherUrl }],
    ['PUT', 'printer/config', { camera_url: `${otherUrl}/snap` }], ['POST', 'interface/hooks', { name: 'y', url: otherUrl }],
    ['PUT', 'power/config', { strips: ['127.0.0.1:9'], map: {} }], ['PUT', 'homeassistant', { host: '127.0.0.1' }],
    ['POST', 'pv/test', { url: otherUrl, token: 't' }], ['POST', 'power/cloud', { server: 'shelly-1-eu.shelly.cloud' }],
  ];
  for (const who of ['w', 'v']) {
    for (const [method, route, body] of writes) {
      const r = await call(method, route, body, who);
      ok(r.status === 403, `${who === 'w' ? 'workshop' : 'view only'}: ${method} ${route} refused (${r.status})`);
    }
  }
  ok(arrived.length === 0, 'no refused request reached the other server');
  ok(!/TypeError|ReferenceError|SyntaxError/.test(S.log()), 'no programming errors in the log');
} catch (e) { ok(false, e.stack); }
await S.stop();
first.closeAllConnections(); first.close(); other.closeAllConnections(); other.close();
