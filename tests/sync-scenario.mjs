// Scenario of the version tests of app and gateway: both as real processes (each from this clone or from another state), a recording proxy in front of
// the internal port. `makeHarness` builds the setup, `fullRun` goes through everything an owner and a guest do.
import fs from 'node:fs';
import path from 'node:path';
import { client, setFeatures, fixedPort, startServer, tempDir, waitUntil, TESTS } from './helpers.mjs';
import { guestRequest, runIn, start } from './gateway-helpers.mjs';
import { chunk, png } from './gateway-images.mjs';
import { codeNow } from '../layerholm/gateway/lib/totp.js';
import { startWireRecorder } from './wire-recorder.mjs';

export const NEW_ROOT = path.resolve(TESTS, '..');

const PASSWORD = 'Lila-Pinguin-Tanzt-77!';
const ADMIN = { name: 'chef', password: 'admin-password-1234' };
const WAIT_MS = 20000;
const POLL_MS = 150;
const APP_INTERVAL_MS = '200';

/**
 * Create the sync key of a gateway data folder with the gateway of a state.
 * @param {string} root folder that holds layerholm/
 * @param {string} data data folder of the gateway
 * @returns {string} path of the key file
 */
export function createKey(root, data) {
  const r = runIn(path.join(root, 'layerholm', 'gateway'), data, {}, '--create-key');
  if (r.code !== 0) throw new Error(`--create-key failed: ${r.text}`);
  return path.join(data, 'sync-key.json');
}

/**
 * Two free ports for a gateway.
 * @returns {Promise<{ guestPort: number, internalPort: number }>}
 */
export async function gatewayPorts() {
  const guestPort = await fixedPort();
  let internalPort = await fixedPort();
  while (internalPort === guestPort) internalPort = await fixedPort();
  return { guestPort, internalPort };
}

/**
 * Start the gateway of a state as a real process and wait until it reports its ports.
 * @param {string} root folder that holds layerholm/
 * @param {string} data data folder
 * @param {{ guestPort: number, internalPort: number }} ports fixed ports (so a replaced gateway comes back on the same ports)
 * @returns {Promise<{ running: boolean, log: () => string, G: string, stop: () => Promise<void> }>}
 */
export async function startGatewayFrom(root, data, ports) {
  // GATEWAY_FILES: files of the guests are on, GATEWAY_IMAGE_SCAN=0: photos are taken without clamd (the flows send a file and a photo)
  const extra = { GATEWAY_PORT: String(ports.guestPort), GATEWAY_SYNC_PORT: String(ports.internalPort), GATEWAY_FILES: '1', GATEWAY_IMAGE_SCAN: '0' };
  const g = await start(data, extra, path.join(root, 'layerholm', 'gateway'));
  return { running: g.running, log: g.log, G: g.G, stop: g.stop };
}

/**
 * Build the setup: gateway data folder with key, recording proxy, ports; nothing is started yet.
 * @param {string} gatewayRoot folder that holds layerholm/ of the gateway to start first
 * @returns {Promise<any>} the harness
 */
export async function makeHarness(gatewayRoot) {
  const gatewayData = tempDir('lh-sync-gw-');
  const appData = tempDir('lh-sync-app-');
  const keyFile = createKey(gatewayRoot, gatewayData);
  const ports = await gatewayPorts();
  const recorder = await startWireRecorder(ports.internalPort);
  const appPort = await fixedPort();
  const guestUrl = `http://127.0.0.1:${ports.guestPort}`;
  const current = guestRequest(guestUrl);
  const h = { gatewayData, appData, keyFile, ports, recorder, appPort, gateway: null, app: null, call: /** @type {any} */ (null), guest: /** @type {any} */ (null) };
  h.guest = guestRequest(guestUrl);
  /** Wait until a condition holds (at most WAIT_MS). */
  h.until = (/** @type {() => Promise<boolean>|boolean} */ f) => waitUntil(f, WAIT_MS, POLL_MS);
  return h;
}

/**
 * Start (or replace) the gateway of a state; the app keeps running and must find it again on the same ports.
 * @param {any} h
 * @param {string} root folder that holds layerholm/
 * @returns {Promise<void>}
 */
export async function useGateway(h, root) {
  if (h.gateway) await h.gateway.stop();
  h.gatewayRoot = root;
  h.gateway = await startGatewayFrom(root, h.gatewayData, h.ports);
  if (!h.gateway.running) throw new Error(`gateway did not start: ${h.gateway.log()}`);
}

/**
 * Start (or replace) the app of a state on the same data folder and port; the gateway keeps running.
 * @param {any} h
 * @param {string} root folder that holds layerholm/
 * @returns {Promise<void>}
 */
export async function useApp(h, root) {
  if (h.app) await h.app.stop();
  h.appRoot = root;
  h.app = await startServer({ dir: path.join(root, 'layerholm'), data: h.appData, port: h.appPort, keepData: true,
    env: { GATEWAY_URL: h.recorder.url, GATEWAY_KEY_FILE: h.keyFile, GATEWAY_INTERVAL_MS: APP_INTERVAL_MS } });
  if (!h.app.isReady) throw new Error(`app did not start: ${h.app.log()}`);
  h.call = h.call || client(h.app.H);
}

/**
 * Stop everything and remove the data folders.
 * @param {any} h
 * @returns {Promise<void>}
 */
export async function stopAll(h) {
  if (h.app) await h.app.stop();
  if (h.gateway) await h.gateway.stop();
  await h.recorder.stop();
  for (const dir of [h.gatewayData, h.appData]) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
/**
 * Wish of the app by title.
 * @param {any} h
 * @param {string} title
 * @returns {Promise<any>}
 */
export const appWish = async (h, title) => ((await h.call('GET', 'wishes')).body.items || []).find((/** @type {any} */ w) => w.title === title);

/**
 * The messages of a wish of the app: the list of the wish whose lines have a text. The key of that list belongs to the wishes of the app, not to the sync protocol,
 * so the test finds the list by its content (and a line by its sender word) and does not depend on that name.
 * @param {Record<string, any>} wish wish as the app lists it
 * @returns {Array<Record<string, any>>}
 */
export const messagesOf = (wish) => Object.values(wish).find((v) => Array.isArray(v) && v.length && v.every((n) => n && typeof n === 'object' && 'text' in n)) || [];

/**
 * Is a message line of the app from this sender (the sender word of the state under test)?
 * @param {Record<string, any>} line
 * @param {string} sender word, e.g. `guest`
 * @returns {boolean}
 */
export const isFrom = (line, sender) => Object.values(line).includes(sender);

/**
 * Wish as the guest sees it in the gateway.
 * @param {any} h
 * @param {string} cookie
 * @param {string} ref
 * @returns {Promise<any>}
 */
export const gatewayWish = async (h, cookie, ref) => (await h.guest('GET', `/api/wishes/${ref}`, undefined, cookie)).data;

/**
 * Invite a guest (a permanent account unless said otherwise) and redeem the link; with a secret the guest sets a second factor while redeeming.
 * @param {any} h
 * @param {string} name
 * @param {Record<string, unknown>} [invitation] fields of the invitation
 * @param {string|null} [secret] secret of the second factor
 * @returns {Promise<{ id: number, cookie: string, status: number }>}
 */
export async function inviteGuest(h, name, invitation = { permanent: true }, secret = null) {
  const e = await h.call('POST', 'gateway/guests', { name, ...invitation });
  const body = secret ? { password: PASSWORD, secret, code: codeNow(secret) } : { password: PASSWORD };
  const r = await h.guest('POST', `/api/public/invitation/${e.body.path.slice(3)}`, body);
  return { id: e.body.guest.user_id, cookie: r.cookie, status: r.status };
}

/**
 * Owner sets up the app and switches the guest gateway and its features on; waits until the gateway is connected.
 * @param {any} h
 * @returns {Promise<boolean>} connected
 */
export async function connect(h) {
  await h.call('POST', 'auth/setup', ADMIN);
  await h.call('PUT', 'settings', { gateway_rebuild_auto: 0 });
  await h.call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_g: 1000, price: 20 });
  await setFeatures(h.call, { guest_gateway: true, wishes: true, guest_gateway_pickup: true, guest_gateway_catalog: true });
  return h.until(async () => (await h.call('GET', 'gateway/status')).body.connected === true);
}

/**
 * The short round trip: guest sends a wish and a message, the app sees both, the app asks a question, the guest sees it.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok check function
 * @param {string} title title of the wish (unique per call)
 * @param {{ id: number, cookie: string }} anna the logged-in guest
 * @returns {Promise<void>}
 */
export async function quickRun(h, ok, title, anna) {
  const fresh = await h.guest('POST', '/api/wishes', { title }, anna.cookie);
  ok(fresh.status === 201 || fresh.status === 200, `${title}: guest sends a wish`);
  ok(await h.until(async () => !!(await appWish(h, title))), `${title}: the wish is in the app`);
  await h.guest('POST', `/api/wishes/${fresh.data.ref}/message`, { text: `Hallo ${title}` }, anna.cookie);
  ok(await h.until(async () => messagesOf(await appWish(h, title)).some((n) => isFrom(n, 'guest') && n.text === `Hallo ${title}`)),
    `${title}: the guest message is in the app`);
  const w = await appWish(h, title);
  await h.call('POST', `wishes/${w.id}/question`, { text: `Welche Farbe ${title}?` });
  ok(await h.until(async () => (await gatewayWish(h, anna.cookie, fresh.data.ref)).state === 'query'), `${title}: the question reaches the guest (state)`);
  ok(await h.until(async () => ((await gatewayWish(h, anna.cookie, fresh.data.ref)).messages || []).some((/** @type {any} */ n) => n.by === 'workshop')),
    `${title}: the question reaches the guest (message)`);
}

/**
 * Small PNG as a data URL for the photo of the finished print.
 * @returns {string}
 */
export const pngUrl = () => `data:image/png;base64,${png(2, 2, { extra: [chunk('tEXt', Buffer.from('GPS\0Standort-geheim'))] }).toString('base64')}`;

/**
 * Wish with four parts: plan, split into a parts list, print them all; the guest sees the list and the progress.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {{ id: number, cookie: string }} anna
 * @returns {Promise<{ id: number, ref: string }>}
 */
async function partsAndPhoto(h, ok, anna) {
  const made = await h.guest('POST', '/api/wishes', { title: 'Vase', material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity: 4, note: 'für Mama' }, anna.cookie);
  const ref = made.data.ref;
  ok(await h.until(async () => !!(await appWish(h, 'Vase'))), 'full: wish with note and colour in the app');
  const w = await appWish(h, 'Vase');
  ok(w.qty === 4 && w.note === 'für Mama' && w.color === 'Rot', 'full: fields of the wish arrive (quantity, note, colour)');
  await h.call('POST', `wishes/${w.id}/plan`);
  ok(await h.until(async () => (await gatewayWish(h, anna.cookie, ref)).parts_total === 4), 'full: parts progress 0 of 4 arrives');
  const first = (await appWish(h, 'Vase')).parts[0];
  const split = await h.call('POST', `wishes/${w.id}/parts`, { parts: [{ id: first.id, qty: 2, material: 'PLA', color: 'Rot', color_hex: '#ff0000' }, { qty: 2, material: 'PETG',
    color: 'Schwarz', color_hex: '#111111' }] });
  ok(split.status === 200, 'full: parts list split');
  ok(await h.until(async () => ((await gatewayWish(h, anna.cookie, ref)).parts || []).length === 2), 'full: the guest sees the parts list');
  for (const row of (await appWish(h, 'Vase')).parts) await h.call('POST', `wishes/${w.id}/parts`, { mark: row.id });
  ok(await h.until(async () => (await gatewayWish(h, anna.cookie, ref)).state === 'finished'), 'full: state "finished" arrives');
  const photo = await h.call('PUT', `gateway/wish/${w.id}/photo`, { photo: pngUrl() });
  ok(photo.status === 200, 'full: photo of the finished print sent');
  ok(await h.until(async () => (await h.guest('GET', `/api/wishes/${ref}/photo`, undefined, anna.cookie)).status === 200), 'full: the guest sees the photo');
  return { id: w.id, ref };
}

/**
 * Pickup hint on and off (features set): the hint reaches the guest and is gone after switching the feature off.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {{ cookie: string }} anna
 * @param {{ id: number, ref: string }} w
 * @returns {Promise<void>}
 */
async function features(h, ok, anna, w) {
  const hint = await h.call('PUT', `gateway/wish/${w.id}/pickup`, { ready_for_pickup: true, pickup_hint: 'Bitte klingeln' });
  ok(hint.status === 200, 'full: pickup hint set');
  ok(await h.until(async () => (await gatewayWish(h, anna.cookie, w.ref)).pickup_note === 'Bitte klingeln'), 'full: the hint reaches the guest');
  await setFeatures(h.call, { guest_gateway_pickup: false });
  ok(await h.until(async () => (await gatewayWish(h, anna.cookie, w.ref)).pickup_note === null), 'full: feature off clears the hint in the gateway');
  await setFeatures(h.call, { guest_gateway_pickup: true });
}

/**
 * New link for a guest who has not logged in; extend, block, release, delete the account.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @returns {Promise<void>}
 */
async function linkAndAccount(h, ok) {
  const open = await h.call('POST', 'gateway/guests', { name: 'Clara', link_days: 7, account_days: 30 });
  const id = open.body.guest.user_id;
  const renewed = await h.call('POST', `gateway/guests/${id}/link`, { link_days: 3 });
  ok(renewed.status === 201 && renewed.body.path !== open.body.path, 'full: new link created');
  ok((await h.guest('GET', `/api/public/invitation/${open.body.path.slice(3)}`)).status === 404, 'full: the old link is dead');
  const claimed = await h.guest('POST', `/api/public/invitation/${renewed.body.path.slice(3)}`, { password: PASSWORD });
  ok(claimed.status === 200, 'full: the new link works');
  /** The guest of the account in the list of the app. */
  const known = () => h.call('GET', 'gateway/guests').then((/** @type {any} */ r) => r.body.guests.find((/** @type {any} */ g) => g.user_id === id));
  ok(await h.until(async () => (await known()).state !== 'invited'), 'full: the app knows the account');
  ok((await h.call('PUT', `gateway/guests/${id}`, { action: 'extend', days: 5 })).status === 200, 'full: account extended');
  ok((await h.call('PUT', `gateway/guests/${id}`, { action: 'block' })).status === 200, 'full: account blocked');
  ok(await h.until(async () => (await h.guest('POST', '/api/auth/login', { name: 'Clara', password: PASSWORD })).status !== 200), 'full: a blocked guest cannot log in');
  ok((await h.call('PUT', `gateway/guests/${id}`, { action: 'release' })).status === 200, 'full: account released');
  ok(await h.until(async () => (await h.guest('POST', '/api/auth/login', { name: 'Clara', password: PASSWORD })).status === 200), 'full: a released guest logs in');
  const cookie = (await h.guest('POST', '/api/auth/login', { name: 'Clara', password: PASSWORD })).cookie;
  ok((await h.call('DELETE', `gateway/guests/${id}`)).status === 200, 'full: account deleted in the app');
  ok(await h.until(async () => (await h.guest('GET', '/api/wishes', undefined, cookie)).status === 401), 'full: the deleted guest is logged out in the gateway');
}

/**
 * The gateway loses its database and the app rebuilds it (accounts and wishes go back with their history).
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} [ref] wish of Anna that must be back (without it only the login of Anna is checked)
 * @returns {Promise<void>}
 */
export async function rebuild(h, ok, ref) {
  const root = h.gatewayRoot;
  await h.gateway.stop();
  for (const f of fs.readdirSync(h.gatewayData)) if (f.startsWith('gateway.db')) fs.rmSync(path.join(h.gatewayData, f));
  await useGateway(h, root);
  ok(await h.until(async () => (await h.call('GET', 'gateway/status')).body.connected === true), 'full: the app sees the new gateway');
  const r = await h.call('POST', 'gateway/rebuild', { confirmed: true });
  ok(r.status === 200 && r.body.accounts?.created >= 1, `full: rebuild creates the accounts (${r.status})`);
  const login = await h.guest('POST', '/api/auth/login', { name: 'Anna', password: PASSWORD });
  ok(login.status === 200, 'full: Anna logs in after the rebuild');
  if (ref) ok((await h.guest('GET', `/api/wishes/${ref}`, undefined, login.cookie)).status === 200, 'full: her wish is back in the gateway after the rebuild');
}

/**
 * Everything an owner and a guest do through the gateway.
 * @param {any} h connected harness (see connect)
 * @param {(c: unknown, m: string) => void} ok
 * @returns {Promise<{ anna: { id: number, cookie: string } }>}
 */
export async function fullRun(h, ok) {
  const anna = await inviteGuest(h, 'Anna');
  ok(anna.id > 0 && Boolean(anna.cookie), 'full: guest invited and logged in');
  await quickRun(h, ok, 'Haken', anna);
  const w = await partsAndPhoto(h, ok, anna);
  await features(h, ok, anna, w);
  await linkAndAccount(h, ok);
  await rebuild(h, ok, w.ref);
  return { anna };
}
