// Order of the messages of a wish in app and gateway, both as real processes. The app loses the internal port for a moment (a proxy cuts it): the
// workshop writes a question, the guest writes in that time, then the app syncs again. Both sides must show the same order, also when the app's clock
// is off and when a guest wrote before the question. Mixed versions run against the real previous state (git archive): nothing gets lost or doubled.
// Run: node tests/gateway-message-order-test.mjs
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { client, ok, setFeatures, startServer, tempDir, waitUntil, lineRead, TESTS } from './helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { guestRequest, run, runIn, start } from './gateway-helpers.mjs';
import { phoneJpeg } from './gateway-photo-builders.mjs';

const BEFORE = 'f47b1c9a';
const PASSWORD = 'Lila-Pinguin-Tanzt-77!';
/** Longer than the one second the times of gateway and app are counted in. */
const PAUSE_MS = 2100;
/** Far over the pause, under the 120 s window of the signature. */
const SKEW_MS = 20000;
const CLOCK = `--import=${pathToFileURL(path.join(TESTS, 'fake-clock.mjs')).href}`;
/** Wait for a condition. @param {() => any} f @returns {Promise<any>} */
const until = (f) => waitUntil(f, 15000, 150);
/** Let a second pass for both clocks. @returns {Promise<any>} */
const pause = () => new Promise((r) => setTimeout(r, PAUSE_MS));

/** A TCP proxy in front of the internal port; cut(true) ends every connection and refuses new ones. @param {number} port */
async function proxy(port) {
  let down = false;
  /** @type {Set<net.Socket>} */
  const open = new Set();
  const server = net.createServer((from) => {
    if (down) { from.destroy(); return; }
    const to = net.connect(port, '127.0.0.1');
    for (const s of [from, to]) watch(s, () => { open.delete(s); from.destroy(); to.destroy(); });
    from.pipe(to).pipe(from);
  });
  /** Remember a socket and end its partner with it. @param {net.Socket} s @param {() => void} gone @returns {void} */
  function watch(s, gone) { open.add(s); s.on('error', () => s.destroy()); s.on('close', gone); }
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)));
  return { url: `http://127.0.0.1:${/** @type {net.AddressInfo} */ (server.address()).port}`,
    /** Cut or restore the line. @param {boolean} yes @returns {void} */
    cut: (yes) => { down = yes; if (yes) for (const s of open) s.destroy(); },
    /** End the proxy. @returns {void} */
    stop: () => { for (const s of open) s.destroy(); server.close(); } };
}

/**
 * Gateway, proxy, app and a guest with one wish.
 * @param {{ label: string, gatewayDir?: string, appDir?: string, offset?: number }} o offset: the app's clock in milliseconds
 */
async function setup({ label, gatewayDir, appDir, offset = 0 }) {
  const data = tempDir('lh-order-');
  if (gatewayDir) runIn(gatewayDir, data, {}, '--create-key'); else run(data, {}, '--create-key');
  const gateway = await start(data, { GATEWAY_IMAGE_SCAN: '0' }, gatewayDir);
  // a gateway rejects requests stamped before its own start: an app that is behind has to wait that long
  if (offset < 0) await new Promise((r) => setTimeout(r, PAUSE_MS - offset));
  const link = await proxy(Number(new URL(gateway.I).port));
  const app = await startServer({ dir: appDir, args: offset ? [CLOCK] : [], env: { GATEWAY_URL: link.url, GATEWAY_KEY_FILE: path.join(data, 'sync-key.json'),
    GATEWAY_INTERVAL_MS: '200', LAYERHOLM_TEST_CLOCK_OFFSET_MS: String(offset) } });
  ok(gateway.running && app.isReady, `${label}: gateway and app run`);
  const call = client(app.H), guest = guestRequest(gateway.G);
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await setFeatures(call, { wishes: true, guest_gateway: true, guest_gateway_photos: true });
  ok(await until(async () => (await call('GET', 'gateway/status')).body.connected === true), `${label}: connected`);
  const invited = await call('POST', 'gateway/guests', { name: 'Anna', permanent: true });
  const { cookie } = await guest('POST', `/api/public/invitation/${invited.body.path.slice(3)}`, { password: PASSWORD });
  ok(await until(async () => (await guest('GET', '/api/wishes/options', undefined, cookie)).data.images?.on === true), `${label}: photos are on`);
  const { ref } = (await guest('POST', '/api/wishes', { title: 'Vase' }, cookie)).data;
  ok(await until(() => lineRead(app.data, 'SELECT id FROM wishes WHERE gateway_ref = ?', ref)), `${label}: the wish is in the app`);
  /** Stop everything. @returns {Promise<void>} */
  const stop = async () => { await app.stop(); link.stop(); await gateway.stop(); fs.rmSync(data, { recursive: true, force: true }); };
  const id = Number(lineRead(app.data, 'SELECT id FROM wishes WHERE gateway_ref = ?', ref).id);
  return { label, call, guest, cookie, id, link, stop, gatewayUrl: gateway.G, ...wishOf(call, guest, { id, ref, cookie }) };
}

/**
 * What the workshop and the guest do with the wish.
 * @param {ReturnType<typeof client>} call
 * @param {ReturnType<typeof guestRequest>} guest
 * @param {{ id: number, ref: string, cookie: string }} w
 */
function wishOf(call, guest, { id, ref, cookie }) {
  /** History in the app. @returns {Promise<any[]>} */
  const inApp = async () => (await call('GET', 'wishes')).body.items.find((x) => x.id === id).messages;
  /** The wish as the guest sees it. @returns {Promise<any>} */
  const inGateway = async () => (await guest('GET', `/api/wishes/${ref}`, undefined, cookie)).data;
  /** Question of the workshop. @param {string} text @returns {Promise<any>} */
  const ask = (text) => call('POST', `wishes/${id}/question`, { text });
  /** Message of the guest. @param {string} text @param {object} [more] @returns {Promise<number>} status */
  const say = async (text, more = {}) => (await guest('POST', `/api/wishes/${ref}/message`, { text, ...more }, cookie)).status;
  return { inApp, inGateway, ask, say };
}
/** @typedef {Awaited<ReturnType<typeof setup>>} Pair */

/** Wait until both sides have all these texts, then return the order on both. @param {Pair} p @param {string[]} texts */
async function orders(p, texts) {
  /** Texts on both sides. @returns {Promise<string[][]>} */
  const both = async () => [(await p.inApp()).map((m) => m.text), (await p.inGateway()).messages.map((m) => m.text)];
  await until(async () => (await both()).every((list) => texts.every((t) => list.includes(t))));
  await pause(); // a repeated send must not add a second copy
  const [app, gateway] = await both();
  return { app: app.filter((t) => texts.includes(t)), gateway: gateway.filter((t) => texts.includes(t)) };
}

/** The workshop asks while the gateway is away, then the guest writes. @param {Pair} p @param {object} [more] fields of the guest message */
async function askThenGuest(p, more) {
  p.link.cut(true);
  await p.ask('Frage 1');
  await pause();
  ok(await p.say('Gast 1', more) === 200, `${p.label}: the guest writes while the gateway is away from the app`);
  p.link.cut(false);
  return orders(p, ['Frage 1', 'Gast 1']);
}

/** The guest writes first, the workshop asks before the app fetched it. @param {Pair} p */
async function guestThenAsk(p) {
  p.link.cut(true);
  ok(await p.say('Gast 2') === 200, `${p.label}: the guest writes again`);
  await pause();
  await p.ask('Frage 2');
  p.link.cut(false);
  return orders(p, ['Gast 2', 'Frage 2']);
}

/** Is the order on both sides this one? @param {object} o @param {string[]} app @param {string[]} [gateway] @returns {boolean} */
const same = (o, app, gateway = app) => JSON.stringify(o) === JSON.stringify({ app, gateway });

/** Upload a photo as the guest. @param {Pair} p @returns {Promise<{ status: number, data: any }>} */
async function upload(p) {
  const r = await fetch(`${p.gatewayUrl}/api/images`, { method: 'POST', body: phoneJpeg({ width: 10, height: 10 }),
    headers: { 'X-Guest-Dialect': 'en2', 'Content-Type': 'application/octet-stream', cookie: p.cookie } });
  return { status: r.status, data: await r.json() };
}

/** Same version on both sides. @param {string} label @param {number} offset @returns {Promise<void>} */
async function currentPair(label, offset) {
  const p = await setup({ label, offset });
  const up = await upload(p);
  ok(up.status === 200, `${label}: photo uploaded`);
  const first = await askThenGuest(p, { images: [up.data.image.id] });
  ok(same(first, ['Frage 1', 'Gast 1']), `${label}: question before the guest message in app and gateway (${JSON.stringify(first)})`);
  const view = await p.inGateway();
  ok(view.messages.find((m) => m.text === 'Gast 1')?.images?.length === 1, `${label}: the photo stays at its message`);
  const item = (await p.call('GET', 'wishes')).body.items.find((w) => w.id === p.id);
  const sent = item.messages.find((m) => m.text === 'Gast 1');
  ok(await until(async () => (await p.call('GET', 'wishes')).body.items.find((w) => w.id === p.id).images?.some((i) => i.message_id === sent.id)),
    `${label}: the app shows the photo at the guest message`);
  ok(item.unread_messages === 1, `${label}: one new message for the workshop (${item.unread_messages})`);
  const second = await guestThenAsk(p);
  ok(same(second, ['Gast 2', 'Frage 2']), `${label}: the guest message stays above the later question (${JSON.stringify(second)})`);
  const after = await p.inGateway();
  ok(after.answer_expected === false && after.can_write === true, `${label}: the guest can answer the question`);
  ok(after.messages.find((m) => m.text === 'Frage 2')?.unread === true, `${label}: the question is new for the guest`);
  await p.stop();
}

await currentPair('same clocks', 0);
await currentPair('app clock behind', -SKEW_MS);
await currentPair('app clock ahead', SKEW_MS);

const root = extractCommit(BEFORE, ['layerholm', 'gateway', 'server.js']);
if (!root) console.log('Übersprungen: git, tar oder der Commit sind nicht da, gemischte Versionen nicht geprüft.');
else {
  // new app, previous gateway: it rejects the new fields, the message goes again without them; its order stays the order of arrival
  const a = await setup({ label: 'new app, old gateway', gatewayDir: path.join(root, 'layerholm', 'gateway') });
  const mixed = await askThenGuest(a);
  ok(same(mixed, ['Frage 1', 'Gast 1'], ['Gast 1', 'Frage 1']), `new app, old gateway: each message once (${JSON.stringify(mixed)})`);
  await a.call('POST', `wishes/${a.id}/plan`);
  ok(await until(async () => (await a.inGateway()).state === 'accepted'), 'new app, old gateway: accepted');
  await a.ask('Frage 3');
  ok(await until(async () => (await a.inGateway()).answer_expected === true), 'new app, old gateway: a question keeps its kind');
  await a.stop();

  // previous app, new gateway: no new fields, the gateway takes the arrival time
  const b = await setup({ label: 'old app, new gateway', appDir: path.join(root, 'layerholm') });
  const old = await askThenGuest(b);
  ok(same(old, ['Frage 1', 'Gast 1'], ['Gast 1', 'Frage 1']), `old app, new gateway: each message once, gateway by arrival (${JSON.stringify(old)})`);
  const next = await guestThenAsk(b);
  ok(same(next, ['Gast 2', 'Frage 2']), `old app, new gateway: order of arrival (${JSON.stringify(next)})`);
  await b.stop();
}
