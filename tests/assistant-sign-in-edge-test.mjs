// The two views of the sign-in for AI assistants in the browser: the consent page and the card „Verbundene Assistenten“, at 375 and 1280 px,
// light and dark. HTTPS is what a proxy on this machine would report. The name of the assistant is foreign text and stays text.
// Run: node tests/assistant-sign-in-edge-test.mjs (EDGE_SHOTS=<folder> keeps the pictures)
import './offline.mjs';
import crypto from 'node:crypto';
import { ok, setFeatures } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
await setFeatures(call, { mcp: true, api_keys: true, mcp_oauth: true });
const HTTPS = { 'x-forwarded-proto': 'https' };
const NAME = '<img src=x onerror="window.broke=1"> Assistent mit einem sehr langen Namen';

/** The secret of every request of this run (PKCE). */
const VERIFIER = crypto.randomBytes(32).toString('base64url');
/** The registrations by target. @type {Record<string, string>} */
const clients = {};

/** Register a client and give the address of its authorization request. @param {string} name @param {string} back @returns {Promise<string>} */
async function request(name, back) {
  const made = await (await fetch(`${S.H}/oauth/register`, { method: 'POST', headers: { ...HTTPS, 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: name, redirect_uris: [back] }) })).json();
  clients[back] = made.client_id;
  const p = new URLSearchParams({ response_type: 'code', client_id: made.client_id, redirect_uri: back,
    code_challenge: crypto.createHash('sha256').update(VERIFIER).digest('base64url'),
    code_challenge_method: 'S256', resource: `${S.H.replace('http:', 'https:')}/mcp`, state: 's' });
  const start = await fetch(`${S.H}/oauth/authorize?${p}`, { headers: HTTPS, redirect: 'manual' });
  return String(start.headers.get('location')).slice(1);
}

/** The consent page on every screen. @param {any} page @param {any} edge @param {string} route @param {string} what */
async function consent(page, edge, route, what) {
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open(route, `document.querySelector('[data-assistant="allow"]')`);
    await edgeClean(edge, ok, `${tag}: consent ${what}`, width);
    await page.shot(`assistant-consent-${what}-${tag.replaceAll(' ', '-')}`);
  });
}

/** The card under the API keys on every screen. @param {any} page @param {any} edge @param {string} what */
async function card(page, edge, what) {
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open('#settings?g=backup&f=api-settings', `document.querySelector('#assistant-list')`);
    await page.settled();
    await page.inPage(`document.querySelector('#assistant-list').scrollIntoView()`);
    await edgeClean(edge, ok, `${tag}: list ${what}`, width);
    await page.shot(`assistant-list-${what}-${tag.replaceAll(' ', '-')}`);
  });
}

/** Turn the code in the address into a connection. @param {any} page @param {string} back */
async function exchange(page, back) {
  const code = await page.inPage('new URLSearchParams(location.search).get("code")');
  const fields = new URLSearchParams({ grant_type: 'authorization_code', code,
    client_id: clients[back], redirect_uri: back, code_verifier: VERIFIER, resource: `${S.H.replace('http:', 'https:')}/mcp` });
  const answer = await fetch(`${S.H}/oauth/token`, { method: 'POST', headers: HTTPS, body: fields });
  ok(answer.status === 200, 'the code gives a connection');
}

/** „Trennen“ asks first and then removes the row. @param {any} page */
async function disconnect(page) {
  await page.open('#settings?g=backup&f=api-settings', `document.querySelector('#assistant-list [data-disconnect]')`);
  await page.inPage('(window.confirm = () => true, document.querySelector("#assistant-list [data-disconnect]").click(), true)');
  await page.waitFor(`/Noch keiner verbunden/.test(document.querySelector('#assistant-list')?.innerText)`);
  ok((await call('GET', 'oauth/connections')).connections.length === 0, '„Trennen“ ends the connection');
}

await edgeSession('edge-assistant-', S, call, async (page, edge) => {
  await edge.dispatch('Network.enable', {});
  await edge.dispatch('Network.setExtraHTTPHeaders', { headers: HTTPS });
  await card(page, edge, 'empty');
  await consent(page, edge, await request(NAME, 'https://assistant.example/callback'), 'web');
  ok(await page.inPage('!window.broke && !document.querySelector("#view img")'), 'the name of the assistant stays text');
  ok(await page.inPage('document.querySelector("#assistant-write").checked') === false, 'writing is not ticked in advance');
  const local = await request('Programm am Rechner', `${S.H}/done`);
  await consent(page, edge, local, 'local');
  ok(await page.inPage('/Programm auf deinem Gerät/.test(document.querySelector("#view").innerText)'), 'a target on the own device is pointed out');
  await page.inPage(`document.querySelector('[data-assistant="allow"]').click()`);
  await page.waitFor(`location.pathname === '/done'`);
  ok(await page.inPage('/code=lhc_/.test(location.search) && /iss=https/.test(location.search)'), '„Erlauben“ goes back with a code and the issuer');
  await exchange(page, `${S.H}/done`);
  await card(page, edge, 'connected');
  await disconnect(page);
});
