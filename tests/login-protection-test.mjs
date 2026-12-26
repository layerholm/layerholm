// Login and keys: a two-factor account does not reveal whether the password is right; an API key must not switch on the
// idle shutdown (socket); HSTS and Secure cookie only over HTTPS (also behind the own proxy).
import crypto from 'node:crypto';
import { ok, startServer, client, totp, setFeatures } from './helpers.mjs';

const app = await startServer();
const call = client(app.H);
const PW = crypto.randomBytes(9).toString('hex');

try {
  const ADMIN_PW = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password: ADMIN_PW }, 'a');
  ok((await call('POST', 'users', { name: 'maker', password: PW, role: 'workshop' }, 'a')).status < 300, 'account "maker" created');
  await call('POST', 'auth/login', { name: 'maker', password: PW }, 'w');
  const setup = (await call('POST', 'auth/2fa/setup', {}, 'w')).body;
  const an = await call('POST', 'auth/2fa/enable', { password: PW, code: totp(setup.secret) }, 'w');
  ok(an.status === 200, `two-factor switched on for "maker" (${an.status})`);

  // ---- password right or wrong: without a code the same answer; with a code the same error message ----
  const right = await call('POST', 'auth/login', { name: 'maker', password: PW }, 'x');
  const wrong = await call('POST', 'auth/login', { name: 'maker', password: 'wrong-wrong' }, 'x');
  ok(right.status === 401 && wrong.status === 401 && JSON.stringify(right.body) === JSON.stringify(wrong.body) && right.body.need_code,
    `without a code the same answer: ${JSON.stringify(wrong.body)}`);
  const wrongWithCode = await call('POST', 'auth/login', { name: 'maker', password: 'wrong-wrong', code: '000000' }, 'x');
  const rightWrongCode = await call('POST', 'auth/login', { name: 'maker', password: PW, code: '000000' }, 'x');
  ok(JSON.stringify(wrongWithCode.body) === JSON.stringify(rightWrongCode.body) && wrongWithCode.status === 401,
    `with a code the same answer: ${JSON.stringify(rightWrongCode.body)}`);

  // ---- API key with write right: not the idle shutdown, reading yes ----
  await setFeatures(call, { api_keys: true }, 'a');
  const key = (await call('POST', 'interface/keys', { name: 'script', rights: 'write' }, 'a')).body.key;
  const withKey = (m, body) => fetch(`${app.H}/api/idle`, { method: m, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined });
  const put = await withKey('PUT', { off: true, off_min: 10 });
  ok(put.status === 403, `PUT idle with API key rejected (${put.status})`);
  ok((await withKey('GET')).status === 200, 'GET idle with API key allowed');

  // ---- HSTS / Secure cookie ----
  const http = await fetch(`${app.H}/`);
  ok(!http.headers.get('strict-transport-security'), 'plain HTTP: no HSTS (no lock-out in the home network)');
  const proxy = await fetch(`${app.H}/`, { headers: { 'x-forwarded-proto': 'https' } });
  ok(/max-age=\d+/.test(proxy.headers.get('strict-transport-security') || ''), `behind the own HTTPS proxy: HSTS ${proxy.headers.get('strict-transport-security')}`);
  const login = (proto) => fetch(`${app.H}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: app.H, ...proto },
    body: JSON.stringify({ name: 'chef2', password: PW }) });
  await call('POST', 'users', { name: 'chef2', password: PW, role: 'view' }, 'a');
  ok(/;\s*Secure/i.test((await login({ 'x-forwarded-proto': 'https' })).headers.get('set-cookie') || ''), 'cookie over the HTTPS proxy with "Secure"');
  ok(!/;\s*Secure/i.test((await login({})).headers.get('set-cookie') || ''), 'cookie over plain HTTP without "Secure" (otherwise the login would not work)');
  const httpCookie = (await login({})).headers.get('set-cookie') || '';
  ok(/HttpOnly/i.test(httpCookie) && /SameSite=Lax/i.test(httpCookie) && /Max-Age=\d+/i.test(httpCookie),
    'cookie over HTTP: HttpOnly, SameSite=Lax, Max-Age (phone in the home network)');

  // ---- test run 5, A1-H1: in the home network a storm of failed attempts on one account does not lock the other accounts of the same address ----
  const loginAs = async (name, password) => (await fetch(`${app.H}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: app.H },
    body: JSON.stringify({ name, password }) })).status;
  await call('POST', 'users', { name: 'reader', password: PW, role: 'view' }, 'a');
  for (let i = 0; i < 6; i++) await loginAs('chef2', 'wrong-wrong');
  ok(await loginAs('chef2', PW) === 429, 'home network: account slowed down after failed attempts');
  ok(await loginAs('reader', PW) === 200, 'home network: another account from the same address still gets in (A1-H1)');

  // ---- test run 5, A1-H3: wrong API and scale keys are slowed down ----
  const wrongKey = `lh_${'x'.repeat(40)}`;
  const apiStatuses = [];
  for (let i = 0; i < 11; i++) apiStatuses.push((await fetch(`${app.H}/api/idle`, { headers: { authorization: `Bearer ${wrongKey}` } })).status);
  ok(apiStatuses.slice(0, 10).every((x) => x === 401) && apiStatuses[10] === 429, `API key: 10 × wrong → 401, then 429 (${apiStatuses.join(',')})`);
  // test run 8, A8a-03: the valid key (Home Assistant, MCP …) from the same address still gets through
  ok((await withKey('GET')).status === 200, 'valid API key allowed despite the blocked address');
  await setFeatures(call, { scale: true }, 'a');
  const scalesKey = (await call('GET', 'scale/config', undefined, 'a')).body.key;
  ok(typeof scalesKey === 'string' && scalesKey.length > 10, 'scale key present');
  const scale = async (k) => (await fetch(`${app.H}/api/scale`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': k }, body: '{}' })).status;
  const scaleStatuses = [];
  for (let i = 0; i < 11; i++) scaleStatuses.push(await scale('wrong'));
  ok(scaleStatuses.slice(0, 10).every((x) => x === 401) && scaleStatuses[10] === 429, `scale: 10 × wrong key → 401, then 429 (${scaleStatuses.join(',')})`);
  ok(await scale(scalesKey) !== 429, 'right scale key despite the blocked address');

  // ---- test run 6, A1-05: the right scale key only counts in the home network ----
  const chef2fa = (await call('POST', 'auth/2fa/setup', {}, 'a')).body;
  const chefOn = await call('POST', 'auth/2fa/enable', { password: ADMIN_PW, code: totp(chef2fa.secret) }, 'a');
  ok(chefOn.status === 200, `admin with two-factor (${chefOn.status} ${JSON.stringify(chefOn.body).slice(0, 80)})`);
  const ext = await call('PUT', 'auth/external', { enabled: true }, 'a');
  ok(ext.status === 200, `access from outside switched on (${ext.status} ${JSON.stringify(ext.body).slice(0, 100)})`);
  const outside = { 'content-type': 'application/json', 'x-scale-key': scalesKey, 'x-forwarded-for': '8.8.4.4', 'x-forwarded-proto': 'https' };
  const scaleOutside = (await fetch(`${app.H}/api/scale`, { method: 'POST', headers: outside, body: '{}' })).status;
  ok(scaleOutside === 401 || scaleOutside === 403, `scale from outside with the right key rejected (${scaleOutside}, 200 before)`);
  await call('PUT', 'auth/external', { enabled: false }, 'a');

  // ---- test run 6, A1-06: wrong Prometheus keys are slowed down ----
  await setFeatures(call, { prometheus: true }, 'a');
  const metricsKey = (await call('POST', 'metrics/token', {}, 'a')).body.token;
  ok(typeof metricsKey === 'string' && metricsKey.length > 10, 'metrics key created');
  const metrics = async (k) => (await fetch(`${app.H}/metrics`, { headers: { authorization: `Bearer ${k}` } })).status;
  const metricsStatuses = [];
  for (let i = 0; i < 11; i++) metricsStatuses.push(await metrics('wrong-wrong-wrong'));
  ok(metricsStatuses.slice(0, 10).every((x) => x === 401) && metricsStatuses[10] === 429, `Prometheus: 10 × wrong → 401, then 429 (${metricsStatuses.join(',')})`);
  ok(await metrics(metricsKey) === 200, 'right metrics key despite the blocked address (A8a-03, 429 before)');

  // ---- test run 8, A8a-03: 30 failed attempts with unknown names from the same address do not lock an existing account ----
  for (let i = 0; i < 31; i++) await loginAs(`unknown${i}`, 'wrong');
  ok(await loginAs(`unknown-new`, 'wrong') === 429, 'unknown names: address slowed down after 30 failed attempts');
  ok(await loginAs('reader', PW) === 200, 'existing account with the right password still gets in (429 for everyone before)');
  ok(await loginAs('reader', 'wrong-wrong') === 429, 'wrong password of an existing account: the same waiting message (reveals no name)');
  // all accounts logged in here via 127.0.0.1 → notice on the status page
  const statusPage = (await call('GET', 'status', undefined, 'a')).body;
  const lines = Array.isArray(statusPage) ? statusPage : statusPage.items || [];
  ok(lines.some((i) => i.name === 'Geräte über dieselbe Adresse' && i.state === 'warn'), 'status page: notice "Geräte über dieselbe Adresse"');
} catch (err) {
  ok(false, `aborted: ${err.message}`);
} finally {
  app.stop();
}
