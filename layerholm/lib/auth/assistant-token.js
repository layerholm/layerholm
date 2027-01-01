// Sign-in for AI assistants: the token endpoint (RFC 6749 4.1.3 and 6, PKCE RFC 7636, resource RFC 8707). Public clients only.
import { issuerOf, pkceMatches, resourceMatches } from './assistant-rules.js';
import { ACCESS_MS } from './assistant-store.js';

const MS_PER_SECOND = 1000;
const ACCESS_SECONDS = ACCESS_MS / MS_PER_SECOND; // RFC 6749: expires_in counts seconds

/** An error of the token endpoint. @param {string} error code of RFC 6749 */
const refused = (error) => ({ status: 400, body: { error } });

/** Answer with fresh tokens. @param {any} grant @param {{ access: string, refresh: string }} tokens */
const granted = (grant, tokens) => ({ status: 200, body: {
  access_token: tokens.access, token_type: 'Bearer', expires_in: ACCESS_SECONDS, refresh_token: tokens.refresh, scope: grant.scope,
} });

/**
 * The token endpoint.
 * @param {{ store: ReturnType<typeof import('./assistant-store.js').createAssistantStore>, flows: ReturnType<typeof import('./assistant-flows.js').createFlows>,
 *   log: (level: string, text: string) => void }} deps
 * @returns {(req: any, params: URLSearchParams) => { status: number, body: Record<string, any> }}
 */
export function createTokenEndpoint({ store, flows, log }) {
  /** End a connection because a secret was shown a second time. @param {any} grant @returns {void} */
  function revoke(grant) {
    if (!grant) return;
    store.drop(grant);
    log('warn', `Assistent „${grant.client_name}“ getrennt: Ein verbrauchter Schlüssel wurde noch einmal benutzt`);
  }
  /** Do client, address, resource and verifier fit the code? @param {any} a approval @param {URLSearchParams} p @param {string} issuer */
  const fits = (a, p, issuer) => p.get('client_id') === a.clientId && p.get('redirect_uri') === a.redirectUri
    && resourceMatches(p.get('resource'), issuer) && a.resource === `${issuer}/mcp` && pkceMatches(p.get('code_verifier'), a.challenge);

  /** grant_type=authorization_code @param {any} req @param {URLSearchParams} p */
  function fromCode(req, p) {
    const taken = flows.take(p.get('code'));
    if (!taken) return refused('invalid_grant');
    if (taken.reused) { revoke(taken.grantId && store.connections.get(taken.grantId)); return refused('invalid_grant'); }
    const approval = taken.entry.approval;
    if (!fits(approval, p, issuerOf(req))) return refused('invalid_grant');
    const made = store.connections.create(approval);
    taken.entry.grantId = made.grant.id;
    log('info', `Assistent „${approval.name}“ verbunden (${approval.scope === 'read' ? 'nur lesen' : 'lesen und Einkaufszettel'})`);
    return granted(made.grant, made);
  }
  /** grant_type=refresh_token: every use gives a new refresh token. @param {any} req @param {URLSearchParams} p */
  function fromRefresh(req, p) {
    const { grant, reused } = store.connections.byRefresh(String(p.get('refresh_token') || ''));
    if (reused) { revoke(grant); return refused('invalid_grant'); }
    if (!grant || p.get('client_id') !== grant.client_id) return refused('invalid_grant');
    const issuer = issuerOf(req);
    if (grant.resource !== `${issuer}/mcp` || (p.has('resource') && !resourceMatches(p.get('resource'), issuer))) return refused('invalid_target');
    return granted(grant, store.connections.rotate(grant));
  }
  return (req, params) => {
    if (params.get('grant_type') === 'authorization_code') return fromCode(req, params);
    if (params.get('grant_type') === 'refresh_token') return fromRefresh(req, params);
    return refused('unsupported_grant_type');
  };
}
