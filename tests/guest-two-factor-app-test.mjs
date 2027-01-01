// Two-factor under "Mein Konto" with the real app and gateway: every change reaches the app's capsule like a password change, and a rebuilt gateway
// (empty database) knows the new state: the new key signs in, the old one does not; switched off stays off.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setFeatures, ok, waitUntil } from './helpers.mjs';
import { guestInvite, start, startWithApp } from './gateway-helpers.mjs';
import { codeNow } from '../layerholm/gateway/lib/totp.js';

const PW = 'Lila-Pinguin-Tanzt-77!';
const h = await startWithApp('lh-two-factor-app-');
const { call, app, guest } = h;
let gateway = h.gateway;
const data = gateway.p.spawnargs.find((a) => a.startsWith('--allow-fs-write=')).slice('--allow-fs-write='.length);
const fixedPorts = { GATEWAY_PORT: new URL(gateway.G).port, GATEWAY_SYNC_PORT: new URL(gateway.I).port };
/** Wait up to 30 seconds. */
const until = (f) => waitUntil(f, 30000, 150);
/** Status of the app for the gateway. */
const state = async () => (await call('GET', 'gateway/status')).body;
/** Sign in at the gateway. */
const login = (name, code) => guest('POST', '/api/auth/login', { name, password: PW, ...(code ? { code } : {}) });
/** One of the writes of the second factor. */
const post = (what, body, cookie) => guest('POST', `/api/auth/two-factor/${what}`, body, cookie);
/** The capsule file of the app changes when it has fetched the new state. */
const capsules = () => JSON.stringify(JSON.parse(fs.readFileSync(`${app.data}/gateway-capsules.json`, 'utf8')));
/** Run a change and wait until the app has fetched the account again. */
async function adopted(change) {
  const before = capsules();
  const r = await change();
  ok(await until(() => capsules() !== before), 'Die App holt den neuen Stand des Kontos');
  return r;
}
/** Set up or move: password (and code), then the first code. */
async function setUp(cookie, code) {
  const a = await post('start', { password: PW, code }, cookie);
  const b = await adopted(() => post('confirm', { code: codeNow(a.data.secret) }, cookie));
  return { secret: a.data.secret, recovery: b.data.recovery || [], status: b.status };
}
/** Restart the gateway with an empty database and rebuild it from the app. */
async function rebuilt() {
  await gateway.stop();
  for (const f of fs.readdirSync(data)) if (f.startsWith('gateway.db')) fs.rmSync(`${data}/${f}`);
  gateway = await start(data, fixedPorts);
  await until(async () => (await state()).connected === true);
  const r = await call('POST', 'gateway/rebuild', { confirmed: true });
  return r.status === 200 && r.body.accounts?.created === 2;
}

try {
  if (!gateway.running || !app.isReady) throw new Error(`Start fehlgeschlagen: ${gateway.log()} ${app.log()}`);
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await call('PUT', 'settings', { gateway_rebuild_auto: 0 });
  await setFeatures(call, { wishes: true, guest_gateway: true });
  ok(await until(async () => (await state()).connected === true), 'Pforte verbunden');
  const anna = await guestInvite(call, guest, 'Anna');
  const ben = await guestInvite(call, guest, 'Ben');
  ok(await until(() => fs.existsSync(`${app.data}/gateway-capsules.json`) && Object.keys(JSON.parse(capsules())).length === 2), 'Zwei Kapseln');

  const first = await setUp(anna.cookie);
  ok(first.status === 200, 'Anna richtet Zwei-Faktor ein');
  const moved = await setUp(anna.cookie, first.recovery[0]);
  ok(moved.status === 200, 'Anna wechselt das Gerät');
  const codes = await adopted(() => post('recovery', { password: PW, code: moved.recovery[0] }, anna.cookie));
  ok(codes.status === 200, 'Anna holt neue Ersatzcodes');
  const benFirst = await setUp(ben.cookie);
  const off = await adopted(() => post('off', { password: PW, code: benFirst.recovery[0] }, ben.cookie));
  ok(off.status === 200, 'Ben schaltet aus');
  ok((await call('GET', 'gateway/guests')).body.guests.length === 2 && !app.log().includes(moved.secret) && !JSON.stringify(capsules()).includes(moved.secret),
    'Gästeliste da; Schlüssel weder im Protokoll noch im Klartext in der Kapsel');

  ok((await adopted(() => login('Anna', codes.data.recovery[2]))).status === 200, 'Anna meldet sich mit einem Ersatzcode an');
  ok((await adopted(() => post('start', { password: PW, code: codes.data.recovery[3] }, anna.cookie))).status === 200, 'Anna beginnt einen Wechsel und bricht ab');

  ok(await rebuilt(), 'Gast-Zugang neu aufgebaut');
  ok((await login('Anna')).status === 401, 'Ohne Code kommt Anna nicht hinein');
  ok((await login('Anna', codeNow(first.secret, Date.now() + 30000))).status === 401 && (await login('Anna', first.recovery[1])).status === 401
    && (await login('Anna', moved.recovery[1])).status === 401, 'Alter Schlüssel und alte Codes gelten nicht');
  const d = new DatabaseSync(`${data}/gateway.db`);
  d.exec('UPDATE accounts SET totp_last = 0'); // the next code of the same half minute counts again
  d.close();
  ok((await login('Anna', codeNow(moved.secret))).status === 200, 'Der neue Schlüssel gilt');
  ok((await login('Anna', codes.data.recovery[0])).status === 200, 'Ein neuer Ersatzcode gilt');
  ok((await login('Anna', codes.data.recovery[2])).status === 401 && (await login('Anna', codes.data.recovery[3])).status === 401,
    'Verbrauchte Ersatzcodes gelten nach dem Wiederaufbau nicht wieder');
  ok((await login('Ben')).status === 200, 'Ben meldet sich ohne Code an');
} finally {
  await app.stop();
  await gateway.stop();
}
