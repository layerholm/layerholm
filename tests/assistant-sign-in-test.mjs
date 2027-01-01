// Sign-in for AI assistants (OAuth for /mcp, feature mcp_oauth): the whole flow with a rebuilt client, and every protection with the case
// it has to refuse. HTTPS is what a trusted proxy on this machine reports (X-Forwarded-Proto); "outside" is a documentation address.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, setFeatures, ok } from './helpers.mjs';

const PASSWORD = 'secret-123456';
const BACK = 'https://assistant.example/callback';
const OUTSIDE = '203.0.113.50';
const s = await startServer();
const issuer = `https://127.0.0.1:${s.port}`;
const RESOURCE = `${issuer}/mcp`;
const call = client(s.H);

/** Run SQL on the database of the test instance. @param {(db: DatabaseSync) => any} work */
function sql(work) {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  try { return work(db); } finally { db.close(); }
}

/**
 * One request as it arrives through the HTTPS proxy.
 * @param {string} address path
 * @param {{ method?: string, body?: any, who?: string, headers?: Record<string, string>, http?: boolean, outside?: boolean }} [opts]
 */
async function web(address, { method = 'GET', body, who, headers = {}, http = false, outside = false } = {}) {
  const form = body instanceof URLSearchParams;
  const answer = await fetch(`${s.H}${address}`, { method, redirect: 'manual', body: body === undefined ? undefined : form ? body.toString() : JSON.stringify(body),
    headers: { ...(http ? {} : { 'x-forwarded-proto': 'https' }), ...(outside ? { 'x-forwarded-for': OUTSIDE } : {}),
      ...(body === undefined ? {} : { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' }),
      ...(who ? { cookie: call.jar[who] } : {}), ...headers } });
  const text = await answer.text();
  let json = null; try { json = JSON.parse(text); } catch { /* a page */ }
  return { status: answer.status, json, text, header: (/** @type {string} */ n) => answer.headers.get(n) };
}

/** A PKCE pair. */
const pkce = () => { const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') }; };

/** Register a client. @param {object} [meta] */
const register = (meta = {}) => web('/oauth/register', { method: 'POST', body: { client_name: 'Probe', redirect_uris: [BACK], ...meta } });

/** The address of an authorization request. @param {string} clientId @param {string} challenge @param {Record<string, string|null>} [change] */
function authorizeAddress(clientId, challenge, change = {}) {
  const p = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: BACK, state: 'xyz', code_challenge: challenge,
    code_challenge_method: 'S256', resource: RESOURCE, scope: 'read' });
  for (const [key, value] of Object.entries(change)) if (value === null) p.delete(key); else p.set(key, value);
  return `/oauth/authorize?${p}`;
}

/** Authorization request and consent page. @param {string} clientId @param {string} [who] */
async function ask(clientId, who = 'a') {
  const { verifier, challenge } = pkce();
  const start = await web(authorizeAddress(clientId, challenge));
  const request = new URLSearchParams(String(start.header('location')).split('?')[1]).get('request');
  const page = await web(`/api/oauth/consent?request=${request}`, { who });
  return { verifier, start, request, page };
}

/** Consent and code. @param {string} clientId @param {{ write?: boolean, who?: string, allow?: boolean }} [how] */
async function approve(clientId, { write = false, who = 'a', allow = true } = {}) {
  const asked = await ask(clientId, who);
  const answer = await web('/api/oauth/consent', { method: 'POST', who, body: { request: asked.request, csrf: asked.page.json.csrf, allow, write } });
  const back = new URL(answer.json.redirect);
  return { ...asked, answer, back, code: back.searchParams.get('code') };
}

/** POST /oauth/token. @param {Record<string, string>} fields */
const token = (fields) => web('/oauth/token', { method: 'POST', body: new URLSearchParams(fields) });
/** Fields to exchange a code. */
const codeFields = (clientId, approval, change = {}) => ({ grant_type: 'authorization_code', client_id: clientId, redirect_uri: BACK,
  code: approval.code, code_verifier: approval.verifier, resource: RESOURCE, ...change });
/** A whole connection. */
async function connect(clientId, how) {
  const approval = await approve(clientId, how);
  return (await token(codeFields(clientId, approval))).json;
}
/** One MCP message with a token. */
const mcp = (bearer, method = 'tools/list', params = {}, more = {}) => web('/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method, params },
  headers: bearer ? { authorization: `Bearer ${bearer}` } : {}, ...more });
/** Status of an MCP call with a token. */
const works = async (bearer) => (await mcp(bearer)).status;

try {
  await call('POST', 'auth/setup', { name: 'Chefin', password: PASSWORD });

  // ---------- switched off: nothing of it exists ----------
  await setFeatures(call, { mcp: true, api_keys: true });
  for (const address of ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource', '/.well-known/oauth-authorization-server', '/oauth/authorize']) {
    ok((await web(address)).status === 404, `off: ${address} answers 404`);
  }
  ok((await web('/oauth/token', { method: 'POST', body: new URLSearchParams() })).status === 404 && (await register()).status === 404, 'off: token and registration answer 404');
  ok((await web('/api/oauth/connections', { who: 'a' })).status === 404, 'off: the list answers 404');
  const off = await mcp(null);
  ok(off.status === 401 && off.header('www-authenticate') === 'Bearer realm="layerholm"', 'off: /mcp asks for a key as before');

  await setFeatures(call, { mcp_oauth: true });

  // ---------- only HTTPS ----------
  for (const address of ['/.well-known/oauth-authorization-server', authorizeAddress('x', pkce().challenge)]) {
    ok((await web(address, { http: true })).status === 403, `http is refused: ${address.split('?')[0]}`);
  }
  ok((await web('/oauth/register', { method: 'POST', http: true, body: { redirect_uris: [BACK] } })).status === 403, 'http: no registration');

  // ---------- metadata ----------
  const resource = (await web('/.well-known/oauth-protected-resource/mcp')).json;
  ok(resource.resource === RESOURCE && resource.authorization_servers[0] === issuer, 'metadata of the resource names this address');
  const meta = (await web('/.well-known/oauth-authorization-server')).json;
  ok(meta.issuer === issuer && meta.code_challenge_methods_supported.join() === 'S256' && meta.token_endpoint_auth_methods_supported.join() === 'none'
    && meta.authorization_response_iss_parameter_supported === true, 'metadata of the server: PKCE S256 only, public clients');
  const asking = await mcp(null);
  ok(asking.status === 401 && asking.header('www-authenticate').includes(`resource_metadata="${issuer}/.well-known/oauth-protected-resource/mcp"`),
    'on: /mcp without a key points to the sign-in');

  // ---------- registration ----------
  const bad = [{ redirect_uris: ['http://assistant.example/cb'] }, { redirect_uris: [`${BACK}#x`] }, { redirect_uris: ['https://u:p@assistant.example/cb'] },
    { redirect_uris: ['javascript:alert(1)'] }, { redirect_uris: [] }, { redirect_uris: Array.from({ length: 6 }, (_, i) => `${BACK}${i}`) }];
  for (const meta2 of bad) ok((await register(meta2)).status === 400, `refused redirect addresses ${JSON.stringify(meta2).slice(0, 60)}`);
  ok((await register({ client_name: 'x'.repeat(9000) })).status === 400, 'an oversized registration is refused');
  const made = await register({ client_name: `<img src=x onerror=alert(1)>\u202e\n${'n'.repeat(200)}` });
  ok(made.status === 201 && made.json.client_name.length <= 60 && !/[\u0000-\u001f\u202e]/.test(made.json.client_name), 'the name is cleaned and cut');
  const clientId = made.json.client_id;
  const other = (await register({ client_name: 'Other', redirect_uris: [BACK, 'http://localhost:4567/cb'] })).json.client_id;

  // ---------- authorization request ----------
  const { challenge } = pkce();
  const refused = { 'unknown client': { client_id: 'lhclient_nobody' }, 'another redirect address': { redirect_uri: `${BACK}/other` },
    'a longer redirect address': { redirect_uri: `${BACK}?x=1` }, 'no PKCE': { code_challenge: null }, 'PKCE plain': { code_challenge_method: 'plain' },
    'no challenge method': { code_challenge_method: null }, 'no resource': { resource: null }, 'another resource': { resource: 'https://evil.example/mcp' },
    'response_type token': { response_type: 'token' } };
  for (const [what, change] of Object.entries(refused)) {
    const answer = await web(authorizeAddress(clientId, challenge, change));
    ok(answer.status === 400 && !answer.header('location'), `${what}: a page, no forwarding`);
  }

  // ---------- consent ----------
  const asked = await ask(clientId);
  ok(asked.start.status === 302 && asked.start.header('location').startsWith('/#connect-assistant?request='), 'a good request goes into the app');
  ok(asked.page.json.host === 'assistant.example' && asked.page.json.account === 'Chefin' && !asked.page.json.loopback, 'the page names target and account');
  /** Answer the consent page by hand. */
  const decide = (body, more = {}) => web('/api/oauth/consent', { method: 'POST', who: 'a', body: { request: asked.request, allow: true, ...body }, ...more });
  ok((await decide({})).status === 403, 'consent without the token of the page is refused');
  ok((await decide({ csrf: 'x'.repeat(43) })).status === 403, 'consent with another token is refused');
  ok((await decide({ csrf: asked.page.json.csrf }, { headers: { origin: 'https://evil.example' } })).status === 403, 'consent from a foreign page is refused');
  ok((await decide({ csrf: asked.page.json.csrf }, { http: true })).status === 403, 'consent over http is refused');
  ok((await decide({ csrf: asked.page.json.csrf }, { who: undefined })).status === 401, 'consent without a sign-in is refused');
  const appPage = await web('/');
  ok(appPage.header('x-frame-options') === 'SAMEORIGIN' && appPage.header('content-security-policy').includes("frame-ancestors 'self'"),
    'the app cannot be framed by a foreign page');

  for (const userRole of ['workshop', 'view']) {
    await call('POST', 'users', { name: userRole, password: PASSWORD, role: userRole });
    await call('POST', 'auth/login', { name: userRole, password: PASSWORD }, userRole);
    const page = await web(`/api/oauth/consent?request=${asked.request}`, { who: userRole });
    ok(page.status === 403, `${userRole}: may not see or approve a request`);
    ok((await web('/api/oauth/connections', { method: 'DELETE', who: userRole })).status === 403, `${userRole}: may not disconnect`);
  }
  const key = (await call('POST', 'interface/keys', { name: 'probe', rights: 'write' })).body.key;
  ok((await web(`/api/oauth/consent?request=${asked.request}`, { headers: { authorization: `Bearer ${key}` } })).status === 403, 'an API key may not approve');

  const denied = await approve(clientId, { allow: false });
  ok(!denied.code && denied.back.searchParams.get('error') === 'access_denied' && denied.back.searchParams.get('iss') === issuer
    && denied.back.searchParams.get('state') === 'xyz', 'declining sends error, state and issuer back');

  // ---------- code exchange ----------
  const spoiled = { 'wrong verifier': { code_verifier: pkce().verifier }, 'no verifier': { code_verifier: '' }, 'another client': { client_id: other },
    'another redirect address': { redirect_uri: 'http://localhost:4567/cb' }, 'another resource': { resource: 'https://evil.example/mcp' }, 'no resource': { resource: '' } };
  for (const [what, change] of Object.entries(spoiled)) {
    const answer = await token(codeFields(clientId, await approve(clientId), change));
    ok(answer.status === 400 && answer.json.error === 'invalid_grant' && !answer.json.access_token, `${what}: no token`);
  }
  const approval = await approve(clientId);
  ok(approval.back.origin + approval.back.pathname === BACK && approval.back.searchParams.get('iss') === issuer, 'the code goes to the registered address, with issuer');
  const first = await token(codeFields(clientId, approval));
  ok(first.status === 200 && first.json.token_type === 'Bearer' && first.json.expires_in === 3600 && first.json.scope === 'read', 'code for tokens: one hour, read only');
  ok(first.header('cache-control') === 'no-store', 'tokens are not cached');
  ok(await works(first.json.access_token) === 200, 'the token works at /mcp');
  ok((await token(codeFields(clientId, approval))).json.error === 'invalid_grant', 'the code works once');
  ok(await works(first.json.access_token) === 401, 'a code shown twice ends the connection it made');

  // ---------- what the token may do ----------
  const read = await connect(clientId);
  const tools = (await mcp(read.access_token)).json.result.tools.map((t) => t.name);
  ok(tools.includes('stock_search') && !tools.includes('shopping_list_add'), 'read only: no writing tool');
  const add = { name: 'shopping_list_add', arguments: { manufacturer: 'Test', material: 'PLA' } };
  ok((await mcp(read.access_token, 'tools/call', add)).json.result.isError === true, 'writing without the tick is refused');
  ok((await call('GET', 'shopping')).body.length === 0, 'and nothing was written');
  for (const address of ['/api/spools', '/api/settings', '/api/oauth/connections', '/api/export']) {
    ok((await web(address, { headers: { authorization: `Bearer ${read.access_token}` } })).status === 401, `the token does not open ${address}`);
  }
  ok(await works('lha_' + 'x'.repeat(43)) === 401 && await works(read.refresh_token) === 401, 'a made up token and the refresh token do not work');
  ok((await mcp(read.access_token, 'tools/list', {}, { http: true })).status === 401, 'the token does not work over http');
  const write = await connect(other, { write: true });
  ok(write.scope === 'read write' && !(await mcp(write.access_token, 'tools/call', add)).json.result.isError, 'with the tick the shopping list can be written');

  // ---------- from outside ----------
  ok((await mcp(read.access_token, 'tools/list', {}, { outside: true })).status === 403, 'outside without "access from outside": refused');
  sql((db) => db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('external_access', '{\"enabled\":true}')").run());
  ok((await mcp(read.access_token, 'tools/list', {}, { outside: true })).status === 200, 'outside with "access from outside": the token works');
  ok((await mcp(key, 'tools/list', {}, { outside: true })).status === 403, 'an API key stays in the home network');
  ok((await mcp(null, 'tools/list', {}, { outside: true })).status === 401, 'outside without anything: the way to the sign-in');
  ok((await mcp(read.access_token, 'tools/list', {}, { outside: true, http: true })).status === 403, 'outside over http: refused');

  // ---------- renewal ----------
  /** Renew with a refresh token. */
  const refresh = (value, id = clientId) => token({ grant_type: 'refresh_token', client_id: id, refresh_token: value, resource: RESOURCE });
  ok((await refresh(read.refresh_token, other)).json.error === 'invalid_grant', 'renewal by another client is refused');
  const second = (await refresh(read.refresh_token)).json;
  ok(second.refresh_token && second.refresh_token !== read.refresh_token && await works(second.access_token) === 200, 'renewal gives new tokens');
  ok(await works(read.access_token) === 401, 'the earlier access token is gone');
  sql((db) => db.prepare('UPDATE auth_assistant_grants SET access_expires = ?').run(Date.now() - 1000));
  ok(await works(second.access_token) === 401, 'an expired access token does not work');
  const third = (await refresh(second.refresh_token)).json;
  ok((await refresh(read.refresh_token)).json.error === 'invalid_grant', 'an old refresh token is refused');
  ok(await works(third.access_token) === 401 && (await refresh(third.refresh_token)).json.error === 'invalid_grant', 'and ends the whole connection');

  // ---------- only check values are stored, nothing in the log ----------
  const fresh = await connect(clientId);
  const tables = ['auth_assistant_clients', 'auth_assistant_grants', 'auth_assistant_spent', 'app_log'];
  const stored = sql((db) => tables.map((t) => JSON.stringify(db.prepare(`SELECT * FROM ${t}`).all())).join());
  ok([fresh.access_token, fresh.refresh_token, second.refresh_token].every((t) => !stored.includes(t) && !s.log().includes(t)), 'tokens stand in no table and no log');
  ok(sql((db) => db.prepare("SELECT COUNT(*) AS n FROM app_log WHERE text LIKE '%Other%'").get().n) >= 1, 'connecting is logged with the name');

  // ---------- list and disconnect ----------
  const list = (await web('/api/oauth/connections', { who: 'a' })).json.connections;
  ok(list.length === 2 && list.every((c) => c.name && c.redirect_host === 'assistant.example' && c.account === 'Chefin' && c.created_at && c.last_used)
    && !JSON.stringify(list).includes('hash'), 'the list names each connection, without secrets');
  const mine = list.find((c) => !c.write);
  ok((await web(`/api/oauth/connections/${mine.id}`, { method: 'DELETE', who: 'a' })).status === 200 && await works(fresh.access_token) === 401, 'disconnect works at once');
  await web('/api/oauth/connections', { method: 'DELETE', who: 'a' });
  ok((await web('/api/oauth/connections', { who: 'a' })).json.connections.length === 0 && await works(write.access_token) === 401, 'disconnect all');

  // ---------- the approving account ----------
  const added = (await call('POST', 'users', { name: 'backup-admin', password: PASSWORD, role: 'admin' })).body;
  const secondId = added.id ?? sql((db) => db.prepare("SELECT id FROM users WHERE name = 'backup-admin'").get().id);
  /** A connection approved by the second admin. */
  async function bySecond() {
    await call('POST', 'auth/login', { name: 'backup-admin', password: PASSWORD }, 'z');
    return connect(clientId, { who: 'z' });
  }
  const changes = {
    'loses admin': () => sql((db) => db.prepare("UPDATE users SET role = 'workshop' WHERE id = ?").run(secondId)),
    'is blocked': () => sql((db) => db.prepare("UPDATE users SET blocked_at = datetime('now') WHERE id = ?").run(secondId)),
    'gets a new password': () => sql((db) => db.prepare('UPDATE users SET pass = ? WHERE id = ?').run('changed', secondId)),
  };
  for (const [what, change] of Object.entries(changes)) {
    const before = sql((db) => db.prepare('SELECT role, pass, blocked_at FROM users WHERE id = ?').get(secondId));
    const t = await bySecond();
    ok(await works(t.access_token) === 200, `connection of the second admin works (${what})`);
    change();
    ok(await works(t.access_token) === 401 && (await refresh(t.refresh_token)).json.error === 'invalid_grant', `ends when the account ${what}`);
    sql((db) => db.prepare('UPDATE users SET role = ?, pass = ?, blocked_at = ? WHERE id = ?').run(before.role, before.pass, before.blocked_at, secondId));
  }
  const phoneLost = await bySecond();
  ok((await call('PUT', `users/${secondId}`, { reset_2fa: true })).status === 200 && await works(phoneLost.access_token) === 401
    && (await refresh(phoneLost.refresh_token)).json.error === 'invalid_grant', 'ends when an admin resets the second factor');
  const doomed = await bySecond();
  ok((await call('DELETE', `users/${secondId}`)).status === 200 && await works(doomed.access_token) === 401, 'ends when the account is deleted');

  // ---------- restoring a backup ----------
  const kept = await connect(clientId);
  await call('POST', 'backups', {});
  const dir = path.join(s.data, 'backups');
  /** When a file was written. @param {string} name */
  const written = (name) => fs.statSync(path.join(dir, name)).mtimeMs;
  // the newest: at night the server has made one of its own before the assistant was there
  const file = fs.readdirSync(dir).filter((x) => /\.(tar|db)$/.test(x)).sort((a, b) => written(b) - written(a))[0];
  await web('/api/oauth/connections', { method: 'DELETE', who: 'a' });
  const restored = await call('POST', `backups/${encodeURIComponent(String(file))}/restore`, {});
  ok(restored.status === 200 && await works(kept.access_token) === 401, `a restore does not bring back an ended connection (${restored.status})`);
  await call('POST', 'auth/login', { name: 'Chefin', password: PASSWORD });

  // ---------- switching off ----------
  const last = await connect(clientId);
  await setFeatures(call, { mcp_oauth: false });
  ok(await works(last.access_token) === 401 && (await refresh(last.refresh_token)).status === 404, 'switched off: tokens do not work');
  await setFeatures(call, { mcp_oauth: true });
  ok(await works(last.access_token) === 401 && (await refresh(last.refresh_token)).json.error === 'invalid_grant', 'switching on again does not revive them');

  // ---------- limits ----------
  let status = 201;
  for (let i = 0; i < 12 && status === 201; i++) status = (await register()).status;
  ok(status === 429, 'registrations of one address are limited');
} finally {
  await s.stop();
}
