// The app holds the gateway to its own list (lib/gateway/gateway-state-check.js): the data folder of a real gateway is copied, the owner blocks, deletes,
// shortens and withdraws in the real app, then the copy is put back. Without the comparison the old state lets the guests in again (round 20, F2 and F3).
// Cases: the app keeps running, the app is restarted meanwhile, a waiting command runs after the copy is back. Counterproofs: a gateway that is stricter stays
// stricter, an account nobody knows stays, without a difference no command goes out. The automatic rebuild is off, so only the comparison can act.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { client, fixedPort, lineRead, ok, setFeatures, startServer, tempDir, waitUntil } from './helpers.mjs';
import { accountPerCommand, guestRequest, run, sendCommand, setupConnected, start, sync, syncRounds, wishHelpers } from './gateway-helpers.mjs';

const PW = 'Lila-Pinguin-Tanzt-77!';
const data = tempDir('lh-state-check-');
run(data, {}, '--create-key');
const keyFile = `${data}/sync-key.json`;
const KEY = Buffer.from(JSON.parse(fs.readFileSync(keyFile, 'utf8')).key, 'hex');
const ports = { GATEWAY_PORT: String(await fixedPort()), GATEWAY_SYNC_PORT: String(await fixedPort()) };
let gateway = await start(data, ports);
const env = { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: keyFile, GATEWAY_INTERVAL_MS: '200', GATEWAY_CHECK_MS: '600' };
let app = await startServer({ env, keepData: true }); // the app is stopped and started again below
const call = client(app.H);
const guest = guestRequest(gateway.G);
const h = { gateway, app, call, guest, ...wishHelpers(call, guest) };

/** The accounts of the gateway (the signed list every version of the gateway has). */
const accounts = async () => JSON.parse((await sync(gateway.I, KEY, '/sync/accounts-capsule')).text).accounts;
/** One account by the number of the app. */
const account = async (id) => (await accounts()).find((a) => a.ext_id === id);
/** Commands of the comparison that reached the gateway so far. */
const commands = () => (gateway.log().match(/account_(block|delete|extend|permanent)|invitation_block|access_reset_revoke/g) || []).length;
/** Sign in at the gateway as this guest. */
const login = (name) => guest('POST', '/api/auth/login', { name, password: PW });
/** Lock or limit a guest in the app. */
const change = (id, body) => call('PUT', `gateway/guests/${id}`, body);
/** The gateway lines of the app log as one text. */
const appLog = () => lineRead(app.data, "SELECT group_concat(text, ' | ') AS t FROM app_log WHERE area = ?", 'Gast-Zugang')?.t || '';

/** Invite, redeem and wait until the app knows the account. */
async function member(name, body = { permanent: true }) {
  const e = await call('POST', 'gateway/guests', { name, ...body });
  const token = e.body.path.slice(3);
  await guest('POST', `/api/public/invitation/${token}`, { password: PW });
  await waitUntil(async () => ((await call('GET', 'gateway/guests')).body.guests || []).some((g) => g.name === name && g.state === 'active'), 20000);
  return e.body.guest.user_id;
}

/** Stop the gateway, copy its data folder, start it again. */
async function copyData() {
  await gateway.stop();
  const copy = tempDir('lh-state-copy-');
  fs.cpSync(data, copy, { recursive: true });
  gateway = await start(data, ports);
  await syncRounds(call, 2); // the app has found the gateway again, so the next change reaches it
  return copy;
}

/** Stop the gateway, put the copy back, run "meanwhile" and start it again. */
async function putBack(copy, meanwhile = async () => {}) {
  await gateway.stop();
  fs.rmSync(data, { recursive: true, force: true });
  fs.cpSync(copy, data, { recursive: true });
  await meanwhile();
  gateway = await start(data, ports);
}

try {
  await setupConnected(h, setFeatures);
  await call('PUT', 'settings', { gateway_rebuild_auto: 0 });
  await setFeatures(call, { guest_gateway_reset: true });

  // ---- Before the copy ----
  const emil = await member('Emil'), clara = await member('Clara'), finn = await member('Finn', { account_days: 30 });
  const gina = await member('Gina'), jo = await member('Jo'), rita = await member('Rita');
  const ina = (await call('POST', 'gateway/guests', { name: 'Ina', permanent: true })).body;
  await call('PUT', 'gateway/access', { choice: 'two_factor', confirmed: true });
  const reset = (await call('POST', `gateway/guests/${rita}/reset-link`, {})).body;
  ok(reset.token && ina.token, 'a reset link and an open invitation exist before the copy');
  const copy = await copyData();

  // ---- The owner takes access away ----
  await change(emil, { action: 'block' });
  await change(finn, { action: 'limit', days: 1 });
  const finnTerm = (await account(finn)).expires_at;
  await call('DELETE', `gateway/guests/${clara}`);
  await call('DELETE', `gateway/guests/${ina.guest.user_id}`);
  await call('DELETE', `gateway/guests/${rita}/reset-link`);
  await call('PUT', 'gateway/access', { choice: 'off' });
  ok((await login('Emil')).status === 401 && (await login('Clara')).status === 401, 'blocked and deleted guests cannot sign in');
  await syncRounds(call, 3);

  // ---- The older data folder comes back; the app keeps running ----
  await putBack(copy);
  ok(await waitUntil(async () => (await account(emil))?.status === 'blocked', 20000), 'F3: the block applies again');
  ok((await login('Emil')).status === 401, 'F3: the blocked guest cannot sign in');
  ok(await waitUntil(async () => !(await account(clara)), 20000), 'F2: the deleted account is gone again');
  ok((await login('Clara')).status === 401, 'F2: the deleted guest cannot sign in');
  ok(await waitUntil(async () => (await account(finn))?.expires_at === finnTerm, 20000), 'the shorter term applies again');
  ok(await waitUntil(async () => (await guest('GET', `/api/public/invitation/${ina.token}`)).status === 404, 20000), 'the invitation of the deleted guest stays dead');
  ok(await waitUntil(async () => (await guest('GET', `/api/public/reset/${reset.token}`)).status === 404, 20000), 'the withdrawn reset link stays dead');
  /** The access setting as the app shows it. */
  const access = async () =>(await call('GET', 'gateway/access')).body;
  ok(await waitUntil(async () => /from_outside|off/.test(JSON.stringify(await access())) && (await gatewayAccess()).from_outside === false, 20000),
    'access from outside is off again');
  const text = appLog();
  ok(new RegExp(`Konto ${emil}: Im Gast-Zugang war es noch freigegeben`).test(text) && new RegExp(`Konto ${clara}: Im Gast-Zugang war es noch da`).test(text),
    'every intervention is in the log by number');
  ok(!/Konto \d+[^|]*(Emil|Clara|Finn|Ina|Rita)/.test(text), 'the log lines of the comparison carry no names');

  // ---- Only stricter; strangers stay; without a difference nothing goes out ----
  await syncRounds(call, 8);
  await sendCommand(gateway.I, KEY, 1, 'account_block', { ext_id: gina });
  const stranger = await accountPerCommand(guest, async (kind, fields) => sendCommand(gateway.I, KEY, crypto.randomInt(1e9), kind, fields), 'Otto', 9999);
  ok(Boolean(stranger), 'an account the app does not know was made in the gateway');
  const before = commands();
  ok(before > 0, `the count sees the commands of the comparison (${before})`);
  await syncRounds(call, 12);
  ok(commands() === before, `without a looser state no command goes out (${commands() - before})`);
  ok((await account(gina))?.status === 'blocked', 'a block only the gateway has stays');
  ok((await account(9999))?.status === 'active' && (await login('Otto')).status === 200, 'an account neither the app nor its list know stays');

  // ---- The app is restarted meanwhile ----
  const joCopy = await copyData();
  await change(jo, { action: 'block' });
  await app.stop();
  await putBack(joCopy);
  app = await startServer({ env, data: app.data, port: app.port, keepData: true });
  ok(await waitUntil(async () => (await account(jo))?.status === 'blocked', 20000), 'after a restart of the app the block applies again');
  await syncRounds(call, 2);

  // ---- A waiting command runs after the copy is back ----
  const lastCopy = await copyData();
  await call('DELETE', `gateway/guests/${gina}`);
  await putBack(lastCopy, async () => {
    await waitUntil(async () => (await call('PUT', `gateway/guests/${finn}`, { action: 'block' })).body?.block_pending === true, 20000);
  });
  ok(await waitUntil(async () => (await account(finn))?.status === 'blocked', 20000), 'the waiting block ran after the copy was back');
  ok(await waitUntil(async () => !(await account(gina)), 20000), 'and the deletion applies again all the same');
} finally {
  await app.stop();
  await gateway.stop();
}

/** The access setting of the gateway, read from its state view. */
async function gatewayAccess() {
  return JSON.parse((await sync(gateway.I, KEY, '/sync/accounts-capsule?view=state')).text).access ?? { from_outside: undefined };
}
