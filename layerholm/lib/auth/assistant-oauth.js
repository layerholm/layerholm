// Sign-in for AI assistants, the part without a session (feature `mcp_oauth`, MCP authorization specification 2026-07-28):
// metadata (RFC 9728, RFC 8414), registration (RFC 7591), the start of an authorization and the token endpoint, and who a token at /mcp is.
// Only over HTTPS. The consent of an admin is in lib/auth/assistant-consent.js. Nothing here logs a token or a code.
import { brakeAddressOf } from './auth.js';
import { BEARER_KEY_PATTERN } from '../util/api-key-format.js';
import { send, sendSimplePage } from '../http/http-answer.js';
import { CHALLENGE_RE, cleanName, createLimit, issuerOf, redirectAllowed, redirectPlace, redirectRegistered, resourceMatches } from './assistant-rules.js';
import { createTokenEndpoint } from './assistant-token.js';

const METADATA_RESOURCE = '/.well-known/oauth-protected-resource/mcp';
const METADATA_SERVER = '/.well-known/oauth-authorization-server';
const PATHS = new Set([METADATA_RESOURCE, METADATA_SERVER, '/oauth/authorize', '/oauth/token', '/oauth/register']);
const MAX_BODY = 8192;
const MAX_URIS = 5;
const MAX_STATE = 1000;
const HOUR_MS = 60 * 60 * 1000;
/** Per hour: registrations of one address and of all, authorization starts of one address */
const REGISTER_PER_ADDRESS = 10, REGISTER_ALL = 30, ASK_PER_ADDRESS = 30;
/** The pseudo account of connection n is -(this + n): API keys use the small negative numbers */
const ACCOUNT_BASE = 1000000;
const NEEDS_HTTPS = 'Assistenten melden sich nur über <b>https://</b> an.';

/** The whole request body as text, null above the limit. @param {any} req @returns {Promise<string|null>} */
async function bodyText(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > MAX_BODY) return null;
  }
  return body;
}

/** A JSON object from text, or null. @param {string} text @returns {Record<string, any>|null} */
function jsonObject(text) {
  try { const value = JSON.parse(text); return value && typeof value === 'object' && !Array.isArray(value) ? value : null; } catch { return null; } // not JSON: refused
}

/** The metadata documents. @param {string} issuer */
const documents = (issuer) => ({
  [METADATA_RESOURCE]: { resource: `${issuer}/mcp`, authorization_servers: [issuer], scopes_supported: ['read'], bearer_methods_supported: ['header'],
    resource_name: 'Layerholm' },
  [METADATA_SERVER]: { issuer, authorization_endpoint: `${issuer}/oauth/authorize`, token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`, response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['read', 'write'],
    authorization_response_iss_parameter_supported: true },
});

/**
 * RFC 7591: a public client with its redirect addresses.
 * @param {{ clients: any, mayRegister: (address: string) => boolean }} deps
 * @param {any} req
 * @param {any} res
 */
async function register({ clients, mayRegister }, req, res) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: 'invalid_client_metadata' });
  if (!mayRegister(brakeAddressOf(req))) return send(res, 429, { error: 'too_many_requests' });
  const text = await bodyText(req);
  const meta = text === null ? null : jsonObject(text);
  if (!meta) return send(res, 400, { error: 'invalid_client_metadata' });
  const uris = Array.isArray(meta.redirect_uris) ? meta.redirect_uris : [];
  if (!uris.length || uris.length > MAX_URIS || !uris.every(redirectAllowed)) return send(res, 400, { error: 'invalid_redirect_uri' });
  const name = cleanName(meta.client_name);
  const clientId = clients.add(name, uris);
  if (!clientId) return send(res, 429, { error: 'too_many_requests' });
  return send(res, 201, { client_id: clientId, client_name: name, redirect_uris: uris, token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] });
}

/** Is the rest of an authorization request in order? @param {URLSearchParams} p @param {string} issuer @returns {boolean} */
const requestOk = (p, issuer) => p.get('response_type') === 'code' && p.get('code_challenge_method') === 'S256'
  && CHALLENGE_RE.test(p.get('code_challenge') || '') && resourceMatches(p.get('resource'), issuer) && (p.get('state') || '').length <= MAX_STATE
  && [...p.keys()].length === new Set(p.keys()).size;

/**
 * Start of an authorization: check everything, then hand over to the app (sign-in, then consent). A faulty request gets a page and is
 * never forwarded: the address in it is only as trustworthy as whoever registered it.
 * @param {{ clients: any, flows: any, mayAsk: (address: string) => boolean }} deps
 * @param {any} req
 * @param {any} res
 * @param {URL} url
 */
function authorize({ clients, flows, mayAsk }, req, res, url) {
  const p = url.searchParams, issuer = issuerOf(req);
  if (!mayAsk(brakeAddressOf(req))) return sendSimplePage(res, 429, 'Zu viele Anfragen. Versuche es später noch einmal.');
  const client = clients.get(p.get('client_id')), redirectUri = p.get('redirect_uri');
  if (!client || !redirectRegistered(client.redirect_uris, redirectUri)) {
    return sendSimplePage(res, 400, 'Diese Anfrage passt zu keinem angemeldeten Assistenten. Trenne ihn im Assistenten und verbinde ihn neu.');
  }
  if (!requestOk(p, issuer)) return sendSimplePage(res, 400, 'Die Anfrage des Assistenten ist unvollständig oder gilt für eine andere Adresse.');
  const id = flows.wait({ clientId: client.client_id, name: client.name, redirectUri, redirectHost: redirectPlace(String(redirectUri)).host,
    challenge: p.get('code_challenge'), state: p.get('state'), issuer, resource: `${issuer}/mcp` });
  res.writeHead(302, { Location: `/#connect-assistant?request=${id}`, 'Cache-Control': 'no-store' });
  return res.end();
}

/** POST /oauth/token @param {ReturnType<typeof createTokenEndpoint>} token @param {any} req @param {any} res */
async function tokenRoute(token, req, res) {
  const form = String(req.headers['content-type'] || '').startsWith('application/x-www-form-urlencoded');
  const text = form ? await bodyText(req) : null;
  const answer = text === null ? { status: 400, body: { error: 'invalid_request' } } : token(req, new URLSearchParams(text));
  res.setHeader('Pragma', 'no-cache');
  return send(res, answer.status, answer.body);
}

/**
 * Who does a token at /mcp belong to?
 * @param {{ store: any, issuer: string }} deps
 * @param {any} req
 * @returns {{ me?: object, challenge: string }|null} null = an API key: the request goes its usual way
 */
function identify({ store, issuer }, req) {
  const header = String(req.headers.authorization || '');
  const challenge = `Bearer resource_metadata="${issuer}${METADATA_RESOURCE}", scope="read"`;
  const token = /^Bearer\s+(lha_[A-Za-z0-9_-]{43})$/.exec(header)?.[1];
  if (!token) return BEARER_KEY_PATTERN.test(header) ? null : { challenge }; // also keys that begin as in earlier versions
  const grant = store.connections.byAccess(token);
  if (!grant || grant.resource !== `${issuer}/mcp`) return { challenge: `${challenge}, error="invalid_token"` };
  // like an API key: a pseudo account with its own negative number; "api" keeps it away from everything a key may not do
  return { challenge, me: { id: -ACCOUNT_BASE - grant.id, name: `Assistent: ${grant.client_name}`, role: grant.scope === 'read' ? 'view' : 'workshop', api: true } };
}

/**
 * Everything an assistant reaches without a session.
 * @param {{ store: ReturnType<typeof import('./assistant-store.js').createAssistantStore>, flows: ReturnType<typeof import('./assistant-flows.js').createFlows>,
 *   offered: () => boolean, secure: (req: any) => boolean, log: (level: string, text: string) => void }} deps
 */
export function createAssistantOauth({ store, flows, offered, secure, log }) {
  const token = createTokenEndpoint({ store, flows, log });
  const clients = store.clients;
  const mayRegister = createLimit(REGISTER_PER_ADDRESS, HOUR_MS, Date.now), everyoneMay = createLimit(REGISTER_ALL, HOUR_MS, Date.now);
  const mayAsk = createLimit(ASK_PER_ADDRESS, HOUR_MS, Date.now);
  const registration = { clients, mayRegister: (/** @type {string} */ address) => mayRegister(address) && everyoneMay('all') };

  /** Metadata, registration, authorization, token. @param {any} req @param {any} res @param {URL} url */
  async function handle(req, res, url) {
    if (!offered()) return send(res, 404, { error: 'Nicht gefunden' });
    if (!secure(req) || !issuerOf(req)) return sendSimplePage(res, 403, NEEDS_HTTPS);
    const path = url.pathname, get = req.method === 'GET', post = req.method === 'POST';
    if (get && path === '/oauth/authorize') return authorize({ clients, flows, mayAsk }, req, res, url);
    if (post && path === '/oauth/token') return tokenRoute(token, req, res);
    if (post && path === '/oauth/register') return register(registration, req, res);
    const doc = get && documents(issuerOf(req))[path];
    return doc ? send(res, 200, doc) : send(res, 405, { error: 'invalid_request' });
  }
  return {
    handles: (/** @type {string} */ path) => PATHS.has(path),
    handle,
    /** Sign-in at /mcp; null = not offered for this request. @param {any} req */
    mcpAccess: (req) => (offered() && secure(req) && issuerOf(req) ? identify({ store, issuer: issuerOf(req) }, req) : null),
  };
}
