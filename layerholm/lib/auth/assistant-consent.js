// Sign-in for AI assistants, the part with a session (/api/oauth/…): the consent page of an admin and the list of connected assistants.
// The general checks of the API chain run before (foreign page, sign-in, role); here again: an admin in the app, never a key.
import { issuerOf, newSecretText, passMark, redirectPlace } from './assistant-rules.js';
import { sameConstantTime } from '../util/util.js';

const SCOPE_READ = 'read';
const SCOPE_WRITE = 'read write';

/** A connection as the settings list shows it. @param {any} grant */
const publicGrant = (grant) => ({ id: grant.id, name: grant.client_name, redirect_host: grant.redirect_host, account: grant.account,
  write: grant.scope !== SCOPE_READ, created_at: grant.created_at, last_used: new Date(grant.last_used).toISOString() });

/**
 * Consent page: show the request, take the decision.
 * @param {{ store: ReturnType<typeof import('./assistant-store.js').createAssistantStore>, flows: ReturnType<typeof import('./assistant-flows.js').createFlows>,
 *   offered: () => boolean, secure: (req: any) => boolean, send: import('../core/types.js').SendFn, readBody: import('../core/types.js').ReadBodyFn,
 *   HttpError: import('../core/types.js').HttpErrorClass, logEvent: (level: string, area: string, text: string, user?: string) => void }} deps
 */
function createConsent({ store, flows, secure, send, readBody, HttpError }) {
  /** The waiting request, or an error that says what to do. @param {unknown} id */
  function waiting(id) {
    const request = flows.waiting(id);
    if (!request) throw new HttpError(404, 'Diese Anfrage ist abgelaufen. Starte die Verbindung im Assistenten noch einmal.');
    return request;
  }
  /** Only with a session and over HTTPS. @param {any} req */
  function mustBeSecure(req) {
    if (!secure(req)) throw new HttpError(403, 'Einen Assistenten verbindest du nur über https://.');
  }
  /** GET: what the consent page shows, with the token that binds the answer to this session. @param {any} req @param {any} res @param {any} me @param {URL} url */
  function show(req, res, me, url) {
    mustBeSecure(req);
    const request = waiting(url.searchParams.get('request'));
    request.tokens ||= new Map();
    if (!request.tokens.has(req.sessionHash)) request.tokens.set(req.sessionHash, newSecretText(''));
    send(res, 200, { name: request.name, account: me.name, ...redirectPlace(request.redirectUri), csrf: request.tokens.get(req.sessionHash) });
  }
  /** POST: the decision. Answers with the address the browser goes to. @param {any} req @param {any} res @param {any} me */
  async function decide(req, res, me) {
    mustBeSecure(req);
    const body = await readBody(req);
    const request = waiting(body.request);
    const expected = request.tokens?.get(req.sessionHash);
    if (!expected || !sameConstantTime(String(body.csrf || ''), expected)) throw new HttpError(403, 'Die Zustimmung gehört nicht zu dieser Seite. Lade sie neu.');
    flows.decided(body.request);
    const back = new URL(request.redirectUri);
    if (body.allow === true) back.searchParams.set('code', flows.code(approvalOf(request, me, body.write === true)));
    else back.searchParams.set('error', 'access_denied');
    if (request.state !== null) back.searchParams.set('state', request.state);
    back.searchParams.set('iss', request.issuer);
    send(res, 200, { redirect: back.href });
  }
  /** What the code stands for. @param {any} request @param {any} me @param {boolean} write */
  const approvalOf = (request, me, write) => ({ clientId: request.clientId, name: request.name, redirectUri: request.redirectUri,
    redirectHost: request.redirectHost, challenge: request.challenge, resource: request.resource, userId: me.id, passMark: passMark(me.pass),
    scope: write ? SCOPE_WRITE : SCOPE_READ });
  return { show, decide };
}

/**
 * GET/DELETE /api/oauth/connections[/id]: the connected assistants.
 * @param {Parameters<typeof createConsent>[0]} deps
 */
function createConnectionList({ store, secure, send, HttpError, logEvent }) {
  /** The address to enter in the assistant; empty without HTTPS. @param {any} req @returns {string} */
  const addressFor = (req) => (secure(req) && issuerOf(req) ? `${issuerOf(req)}/mcp` : '');
  /** Disconnect one. @param {any} grant @param {any} me */
  function disconnect(grant, me) {
    store.drop(grant);
    logEvent('warn', 'Schnittstelle', `Assistent „${grant.client_name}“ getrennt`, me.name);
  }
  return (/** @type {any} */ req, /** @type {any} */ res, /** @type {string|undefined} */ id, /** @type {any} */ me) => {
    const all = store.connections.list();
    if (req.method === 'GET' && !id) return send(res, 200, { address: addressFor(req), connections: all.map(publicGrant) });
    if (req.method !== 'DELETE') throw new HttpError(404, 'Unbekannte Anfrage');
    const chosen = id ? all.filter((g) => g.id === Number(id)) : all;
    if (id && !chosen.length) throw new HttpError(404, 'Verbindung nicht gefunden');
    for (const grant of chosen) disconnect(grant, me);
    return send(res, 200, { ok: true });
  };
}

/** The handler of /api/oauth/… @param {Parameters<typeof createConsent>[0]} deps */
export function createAssistantApi(deps) {
  const { offered, HttpError } = deps;
  const consent = createConsent(deps);
  const connections = createConnectionList(deps);
  return async (/** @type {any} */ req, /** @type {any} */ res, /** @type {string[]} */ parts, /** @type {any} */ me, /** @type {URL} */ url) => {
    if (parts[0] !== 'oauth') return false;
    if (!offered()) throw new HttpError(404, '„Assistenten mit Anmeldung verbinden“ ist unter Einstellungen › Funktionen ausgeschaltet');
    if (me.api || me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
    if (parts[1] === 'connections') connections(req, res, parts[2], me);
    else if (parts[1] === 'consent' && req.method === 'GET') consent.show(req, res, me, url);
    else if (parts[1] === 'consent' && req.method === 'POST') await consent.decide(req, res, me);
    else throw new HttpError(404, 'Unbekannte Anfrage');
    return true;
  };
}
