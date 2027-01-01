// german-all: allow legacy names (the old German path of a version from before the beta is what the gateway has to answer)
// App and gateway of different versions work together: this clone against the gateway of v2026.12.29 and the app of v2026.12.29 against the gateway of
// this clone, each with the whole flow an owner and a guest go through. A version from before the beta speaks another protocol: the gateway of this
// clone refuses its signed request with the reason "protocol", and on the old German paths it answers with a sentence that says what to do.
// Usage: node tests/sync-versions-legacy-test.mjs
import { ok, skip } from './helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { connect, fullRun, makeHarness, NEW_ROOT, stopAll, useApp, useGateway } from './sync-scenario.mjs';
import { signedHeaders } from '../layerholm/gateway/lib/signature.js';
import fs from 'node:fs';

/** The released version 2026.12.29: the oldest the gateway and the app have to work with. */
const RELEASED = extractCommit('b8b5549f5', ['layerholm', 'server.js']);
if (!RELEASED) { skip('git or commit b8b5549f5 missing'); process.exit(0); }

/** The whole flow with one pair of versions. @param {string} label @param {string} appRoot @param {string} gatewayRoot */
async function pair(label, appRoot, gatewayRoot) {
  const h = await makeHarness(gatewayRoot);
  try {
    await useGateway(h, gatewayRoot);
    await useApp(h, appRoot);
    const connected = await connect(h);
    ok(connected, `${label}: connected`);
    if (connected) await fullRun(h, (/** @type {unknown} */ c, /** @type {string} */ t) => ok(c, `${label}: ${t}`));
    if (gatewayRoot === NEW_ROOT && appRoot !== NEW_ROOT) await refusals(h);
  } finally { await stopAll(h); }
}

/** What a version from before the beta gets from the gateway of this clone. @param {any} h */
async function refusals(h) {
  const base = `http://127.0.0.1:${h.ports.internalPort}`, key = Buffer.from(JSON.parse(fs.readFileSync(h.keyFile, 'utf8')).key, 'hex');
  const before = await fetch(`${base}/sync/events?since=0`, { headers: signedHeaders(key, { httpMethod: 'GET', path: '/sync/events?since=0', protocol: 10 }) });
  const said = await before.json();
  ok(before.status === 401 && said.reason === 'protocol', `protocol 10 is refused with the reason (${before.status} ${JSON.stringify(said)})`);
  const german = await fetch(`${base}/sync/ereignisse?seit=0`);
  const text = await german.text();
  ok(german.status === 404 && /älter als v2026\.12\.29/.test(text), `a German path says what to do (${german.status} ${text})`);
}

await pair('new app, gateway 2026.12.29', NEW_ROOT, RELEASED);
await pair('app 2026.12.29, new gateway', RELEASED, NEW_ROOT);
