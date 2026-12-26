// Guest gateway with the REAL server.js (a3bd3-1): the other gateway tests replace the deleter or do not start the app. Here a real gateway runs
// and a real app with the feature "guest_gateway"; a guest deletes their account in the gateway, the app has to remove its guest account including the wish and keep
// polling (counter-check: with the old call core.getSettings() the event stayed pending). 127.0.0.1 only.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { client, setFeatures, guestCreate, ok, startServer, tempDir, lineRead, waitUntil } from './helpers.mjs';
import { run, start, sync } from './gateway-helpers.mjs';

const data = tempDir('lh-gateway-server-');
run(data, {}, '--create-key');
const KEY_FILE = path.join(data, 'sync-key.json');
const KEY = Buffer.from(JSON.parse(fs.readFileSync(KEY_FILE, 'utf8')).key, 'hex');
const STRONG = 'Lila-Pinguin-Tanzt-77!';
const PW = crypto.randomBytes(9).toString('hex');
const gateway = await start(data);
const app = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: KEY_FILE, GATEWAY_INTERVAL_MS: '300' } });
const call = client(app.H);
let counter = 0;

/** Command of the app (signed) to the gateway. */
async function command(kind, fields) {
  const id = `b${++counter}-${crypto.randomBytes(6).toString('hex')}`;
  return sync(gateway.I, KEY, '/sync/command', { httpMethod: 'POST', payload: JSON.stringify({ command_id: id, kind: kind, ...fields }) });
}

/** Request to the guest port of the gateway. */
async function guest(route, body, cookie = '') {
  const head = { 'X-Guest-Dialect': 'en2', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) };
  const r = await fetch(`${gateway.G}${route}`, { method: 'POST', headers: head, body: JSON.stringify(body) });
  return { status: r.status, cookie: /gateway_session=[a-f0-9]{64}/.exec(r.headers.get('set-cookie') || '')?.[0] || '' };
}

/** Create a guest (shadow account) in the app, invite them in the gateway and redeem the invitation; returns number and cookie. */
async function guestWithAccount(name, wishes = []) {
  const id = guestCreate(app.data, name, wishes).userId;
  const token = crypto.randomBytes(18).toString('base64url');
  await command('account_create_invitation', { token_hash: crypto.createHash('sha256').update(token).digest('hex'), name, ext_id: id,
    valid_until: Math.floor(Date.now() / 1000) + 3600, account_expires_at: null, permanent: 0 });
  const an = await guest(`/api/public/invitation/${token}`, { password: STRONG });
  return { id, cookie: an.cookie };
}

/** Does the app account still exist? */
const gives = async (name) => !!lineRead(app.data, 'SELECT id FROM users WHERE name = ?', name);

/** Wait up to 15 seconds until the app account is gone. */
async function clearedAway(name) {
  await waitUntil(async () => !(await gives(name)), 15000, 100);
  return !(await gives(name));
}

/** Wait up to 15 seconds until the app has stored n capsules (otherwise it does not know the name, f3d3-04). */
async function capsuleDa(n) {
  const file = path.join(app.data, 'gateway-capsules.json');
  /** Does not wait, only counts the capsules in the file. */
  const number = () => (fs.existsSync(file) ? Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))).length : 0);
  await waitUntil(() => number() >= n, 15000, 100);
  return number() >= n;
}

try {
  ok(gateway.running && app.isReady, `Pforte und App laufen ${gateway.log()}${app.log()}`);
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { wishes: true, guest_gateway: true });
  const gerda = await guestWithAccount('gerda', [{ title: 'Vase' }]);
  const hans = await guestWithAccount('hans');
  ok(gerda.cookie !== '' && hans.cookie !== '', 'beide Gäste haben ein Pforten-Konto');
  // source guard: false hit. capsuleDa counts the entries in a file the running app wrote into its data folder
  ok(await capsuleDa(2), 'App hat beide Kapseln abgeholt');
  const way = await guest('/api/auth/delete-account', { password: STRONG }, gerda.cookie);
  ok(way.status === 200, 'Gast löscht sein Konto in der Pforte');
  ok(await clearedAway('gerda'), 'App löscht das Gast-Konto (Ereignis konto_geloescht verarbeitet)');
  ok(!/getSettings/.test(app.log()), 'kein Fehler „getSettings“ im Protokoll der App');
  const wishes = (await call('GET', 'wishes')).body.items;
  ok(wishes.every((w) => w.user_name !== 'gerda'), 'der Name des Gasts steht in keinem Wunsch mehr');
  ok(wishes.every((w) => w.title !== 'Vase'), 'der nicht angenommene Wunsch ist ganz gelöscht (l11 E1)');
  ok(await gives('hans'), 'das Konto von hans bleibt');
  const pendingEvents = JSON.parse((await sync(gateway.I, KEY)).text);
  ok(pendingEvents.events.length === 0, `Warteschlange der Pforte ist leer (quittiert), ist ${pendingEvents.events.length}`);
} catch (err) {
  ok(false, `Abbruch: ${err.message}\n${app.log()}`);
} finally {
  await app.stop();
  await gateway.stop();
}
