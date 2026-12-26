// Audit run 11, round 2 (gateway): f2-1 rebuild takes lock, deadline and "dauerhaft" from the app's state, not from an outdated capsule.
// The app against a real gateway as a process; every check has a counter-check.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setFeatures, ok, waitUntil, lineRead } from './helpers.mjs';
import { guestRequest, guestInvite, start, startWithApp } from './gateway-helpers.mjs';

const PW = 'Lila-Pinguin-Tanzt-77!';
const h = await startWithApp('lh-gateway-d2-');
const { call, app } = h;
let gateway = h.gateway;
const data = gateway.p.spawnargs.find((a) => a.startsWith('--allow-fs-write=')).slice('--allow-fs-write='.length);
const GUEST = gateway.G;
const fixedPorts = { GATEWAY_PORT: new URL(gateway.G).port, GATEWAY_SYNC_PORT: new URL(gateway.I).port };
/** Waits at most 20 seconds until the condition holds. */
const until = (f) => waitUntil(f, 20000, 150);
/** Read a row from the app database. */
const appDb = (sql, ...w) => lineRead(app.data, sql, ...w);
/** Status of the app for the gateway. */
const state = async () => (await call('GET', 'gateway/status')).body;
/** Login of a guest at the gateway. */
const login = (name) => guestRequest(GUEST)('POST', '/api/auth/login', { name, password: PW });
/** Read an account from the gateway database. */
const pAccount = (name) => {
  const d = new DatabaseSync(`${data}/gateway.db`, { readOnly: true });
  try { return d.prepare('SELECT * FROM accounts WHERE name = ?').get(name); } finally { d.close(); }
};
/** Restart the gateway with an empty database (lost gateway). */
async function gatewayLost() {
  await gateway.stop();
  for (const f of fs.readdirSync(data)) if (f.startsWith('gateway.db')) fs.rmSync(`${data}/${f}`);
  gateway = await start(data, fixedPorts);
  return gateway.running;
}

const ready = gateway.running && app.isReady;
if (!ready) ok(false, `Start fehlgeschlagen: Pforte ${gateway.log()} App ${app.log()}`);
else {
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await call('PUT', 'settings', { gateway_rebuild_auto: 0 });
  await setFeatures(call, { wishes: true, wish_link: true, guest_gateway: true });
  ok(await until(async () => (await state()).connected === true), 'Pforte verbunden');

  // ---- f2-1: lock, extension, permanent and release survive the rebuild ----
  const guests = {};
  for (const n of ['Anna', 'Bob', 'Cara', 'Dora']) {
    guests[n] = await guestInvite(call, h.guest, n);
    ok(await until(async () => appDb('SELECT status FROM gateway_guests WHERE user_id = ?', guests[n].id).status === 'active'), `${n} ist aktiv`);
  }
  // inviteGuest invites permanently, extending has applied only to time-limited guests since m9p-6: first set an expiry for Bob
  ok((await call('PUT', `gateway/guests/${guests.Bob.id}`, { action: 'limit', days: 10 })).status === 200, 'Bob befristet');
  const outlet = pAccount('Bob').expires_at;
  ok((await call('PUT', `gateway/guests/${guests.Anna.id}`, { action: 'block' })).status === 200, 'Anna gesperrt');
  ok((await call('PUT', `gateway/guests/${guests.Bob.id}`, { action: 'extend', days: 100 })).status === 200, 'Bob um 100 Tage verlängert');
  ok((await call('PUT', `gateway/guests/${guests.Cara.id}`, { action: 'permanent' })).status === 200, 'Cara dauerhaft');
  ok((await call('PUT', `gateway/guests/${guests.Dora.id}`, { action: 'block' })).status === 200
    && (await call('PUT', `gateway/guests/${guests.Dora.id}`, { action: 'release' })).status === 200, 'Dora gesperrt und wieder freigegeben');
  const bobApp = appDb('SELECT expires_at FROM gateway_guests WHERE user_id = ?', guests.Bob.id).expires_at;
  ok(bobApp > outlet + 90 * 86400, 'Die App führt Bobs verlängerte Frist');
  ok(await until(async () => (await login('Anna')).status !== 200), 'Gegenprobe vorher: Anna kommt nicht herein');

  ok(await gatewayLost(), 'Pforte mit leerer Datenbank neu gestartet');
  ok(await until(async () => (await state()).connected === true), 'App sieht die neue Pforte');
  const r = await call('POST', 'gateway/rebuild', { confirmed: true });
  ok(r.status === 200 && r.body.accounts?.created === 4, `Neuaufbau legt 4 Konten an (${r.status} ${JSON.stringify(r.body).slice(0, 300)})`);
  ok((await login('Anna')).status !== 200, 'Anna bleibt gesperrt (Login scheitert)');
  ok(pAccount('Anna').status === 'blocked', 'Annas Konto in der Pforte steht auf „gesperrt“');
  ok(pAccount('Bob').expires_at === bobApp, 'Bobs Ablauf in der Pforte entspricht dem Stand der App');
  ok(pAccount('Cara').permanent === 1, 'Caras „dauerhaft“ gilt in der Pforte');
  ok((await login('Dora')).status === 200 && pAccount('Dora').status === 'active', 'Gegenprobe: die freigegebene Dora meldet sich an');
  ok((await login('Bob')).status === 200 && (await login('Cara')).status === 200, 'Gegenprobe: Bob und Cara melden sich an');

  // ---- Guest data export in the gateway (UI): GET /api/auth/data-access, only for the logged-in guest ----
  const guestCara = await login('Cara');
  ok(guestCara.status === 200, 'Cara meldet sich an');
  const out = await guestRequest(GUEST)('GET', '/api/auth/data-access', undefined, guestCara.cookie);
  ok(out.status === 200 && out.data.gateway?.account?.name === 'Cara' && out.data.gateway.account.permanent === true, 'Gast-Auskunft: eigenes Konto der Pforte');
  ok(!/pass_hash|scrypt|totp_secret|recovery_hashes/.test(out.text), 'Gast-Auskunft: keine Prüfwerte oder Geheimnisse');
  ok(Array.isArray(out.data.gateway?.login_log) && out.data.responsible !== undefined && out.data.retention?.delete_days > 0,
  'Gast-Auskunft: Verantwortlicher und Fristen');
  const readable = !/\b1[78]\d{8}\b/.test(out.text) && /Uhr"/.test(out.text);
  ok(readable && Array.isArray(out.data.purposes) && /Aufsichtsbehörde/.test(out.data.complaint), 'Gast-Auskunft: Zeiten lesbar, Zwecke und Beschwerderecht dabei');
  const infoText = await guestRequest(GUEST)('GET', '/api/auth/data-access?format=text', undefined, guestCara.cookie);
  ok(infoText.status === 200 && /Deine Rechte/.test(infoText.text) && /Cara/.test(infoText.text), 'Gast-Auskunft als Text (?format=text)');
  ok((await guestRequest(GUEST)('GET', '/api/auth/data-access')).status === 401, 'Gegenprobe: ohne Anmeldung 401');
  const annaForeign = await guestRequest(GUEST)('GET', '/api/auth/data-access', undefined, guestCara.cookie);
  ok(!annaForeign.text.includes('Anna'), 'Gegenprobe: kein fremdes Konto in der Auskunft');
}
await app.stop();
await gateway.stop();
