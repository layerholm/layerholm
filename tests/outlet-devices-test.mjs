// A Shelly, a Tasmota and a FRITZ!DECT outlet through the running app: entered, read, assigned, left alone when the outlet feature is off.
// All three are stand-ins on 127.0.0.1; nothing is searched for in the network.
import crypto from 'node:crypto';
import http from 'node:http';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { shellyFake, tasmotaFake } from './power-unmeasured-plugs.mjs';

const CHALLENGE = '1234567z', SID = '0123456789abcdef';
const fritzCalls = [];
const fritz = http.createServer((req, res) => {
  const url = new URL(String(req.url), 'http://x'), q = url.searchParams;
  if (url.pathname === '/login_sid.lua') {
    const right = `${CHALLENGE}-${crypto.createHash('md5').update(Buffer.from(`${CHALLENGE}-s3cret`, 'utf16le')).digest('hex')}`;
    return res.end(`<SessionInfo><SID>${q.get('response') === right ? SID : '0000000000000000'}</SID><Challenge>${CHALLENGE}</Challenge></SessionInfo>`);
  }
  if (q.get('sid') !== SID) { res.statusCode = 403; return res.end(); }
  fritzCalls.push(q.get('switchcmd'));
  const answers = { getswitchlist: '11657', getswitchstate: '1', getswitchpower: '23000', getswitchenergy: '500', getswitchname: 'Drucker', getswitchpresent: '1' };
  return res.end(`${answers[q.get('switchcmd')] ?? ''}\n`);
});
await new Promise((r) => fritz.listen(0, '127.0.0.1', () => r(undefined)));
const shelly = await shellyFake({ meter: true });
const tasmota = await tasmotaFake({ meter: true });
const s = await startServer();
const call = client(s.H);
/** What the app shows of the outlets. */
const view = async () => (await call('GET', 'power/config')).body;
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { power_meter: true });
  await call('PUT', 'settings', { fritz_host: `127.0.0.1:${/** @type {any} */ (fritz.address()).port}`, fritz_user: 'app', fritz_pass: 's3cret' });
  const strips = [shelly.address, `tasmota:${tasmota.address}`, 'fritz:11657'];
  await call('PUT', 'power/config', { strips: strips.join('\n'), map: { [`${strips[2]}#0`]: 'dryer' } });
  await waitUntil(async () => (await view()).outlets.length === 3, 40000);
  const read = (await view()).outlets.map((o) => `${o.ip.split(':')[0]} ${o.w} W ${o.on}`);
  ok(read.join(', ') === '127.0.0.1 42 W false, tasmota 42 W false, fritz 23 W true', `all three read (${read.join(', ')})`);
  ok((await view()).outlets[2].role === 'dryer', 'the assignment is kept');
  ok(!(await view()).errors.length, `no errors (${JSON.stringify((await view()).errors)})`);
  await setFeatures(call, { power_meter: false });
  await new Promise((r) => setTimeout(r, 2000)); // a query that was already on its way
  const before = fritzCalls.length + tasmota.calls.length;
  await new Promise((r) => setTimeout(r, 32000)); // two query intervals of 15 s: that nothing is asked is what is tested
  const after = fritzCalls.length + tasmota.calls.length;
  ok(after === before, `with the outlet feature off no device is asked (${after - before} more requests)`);
} finally { await s.stop(); shelly.close(); tasmota.close(); fritz.close(); }
