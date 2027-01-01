// Sign-in for AI assistants (OAuth 2.1 for /mcp, feature `mcp_oauth`): the rules that need no database. Addresses, names, PKCE.
import crypto from 'node:crypto';
import { cutText } from '../../shared/cut-text.js';
import { sameConstantTime } from '../util/util.js';

/** Path of the MCP endpoint; the resource a token is made for is https://<host>/mcp */
export const MCP_PATH = '/mcp';
const MAX_NAME = 60;
const SECRET_BYTES = 32;
const MAX_LIMIT_KEYS = 5000;
const MAX_REDIRECT = 300;
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
/** Host header as it may appear in an address: name or IPv4 with port, or a bracketed IPv6 address */
const HOST_RE = /^(?:[a-z0-9](?:[a-z0-9.-]{0,252})|\[[0-9a-f:.]+\])(?::\d{1,5})?$/;
/** PKCE (RFC 7636): 43 to 128 unreserved characters; the S256 challenge is 43 characters of base64url */
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
export const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;

/** A new secret with a recognisable beginning. @param {string} prefix @returns {string} */
export const newSecretText = (prefix) => `${prefix}${crypto.randomBytes(SECRET_BYTES).toString('base64url')}`;
/** Only this check value is kept. @param {unknown} text @returns {string} */
export const sha256Hex = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');
/** Which password a connection was approved under: a new password ends it. @param {unknown} pass stored password hash @returns {string} */
export const passMark = (pass) => crypto.createHash('sha256').update(String(pass)).digest('base64url');

/**
 * Does the verifier belong to the challenge (S256)?
 * @param {unknown} verifier
 * @param {string} challenge
 * @returns {boolean}
 */
export function pkceMatches(verifier, challenge) {
  if (typeof verifier !== 'string' || !VERIFIER_RE.test(verifier)) return false;
  return sameConstantTime(crypto.createHash('sha256').update(verifier).digest('base64url'), challenge);
}

/** The name an assistant gives itself: foreign text, without control and direction characters, short. @param {unknown} name @returns {string} */
export function cleanName(name) {
  const plain = String(typeof name === 'string' ? name : '').replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return cutText(plain, MAX_NAME) || 'ohne Namen';
}

/**
 * May the app send a code to this address? Only https, or this computer of the user (localhost) with http.
 * @param {unknown} uri
 * @returns {boolean}
 */
export function redirectAllowed(uri) {
  if (typeof uri !== 'string' || uri.length > MAX_REDIRECT || /[^\x21-\x7e]|#/.test(uri)) return false;
  let url; try { url = new URL(uri); } catch { return false; } // no address at all: not allowed
  if (url.username || url.password) return false;
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.includes(url.hostname));
}

/** An address without its port if it points to this computer of the user, else as it is. @param {string} uri an allowed address @returns {string} */
function withoutLocalPort(uri) {
  const url = new URL(uri);
  if (url.protocol !== 'http:') return uri;
  url.port = '';
  return url.href;
}

/**
 * Is the address of a request one of the registered ones? Exactly the same, only a program on the user's computer may take another port each
 * time (RFC 8252, 7.3).
 * @param {string[]} registered
 * @param {unknown} uri
 * @returns {boolean}
 */
export function redirectRegistered(registered, uri) {
  if (!redirectAllowed(uri)) return false;
  const address = /** @type {string} */ (uri);
  return registered.includes(address) || registered.some((known) => withoutLocalPort(known) === withoutLocalPort(address));
}

/** Where the answer goes, as the consent page names it. @param {string} uri an allowed address @returns {{ host: string, loopback: boolean }} */
export function redirectPlace(uri) {
  const url = new URL(uri);
  return { host: url.host, loopback: LOOPBACK.includes(url.hostname) };
}

/** https://<host> as this request reached the app; '' for a host header that is no address. @param {{ headers: Record<string, any> }} req @returns {string} */
export function issuerOf(req) {
  const host = String(req.headers.host || '').toLowerCase();
  if (!HOST_RE.test(host)) return '';
  try { return new URL(`https://${host}`).origin; } catch { return ''; } // e.g. port above 65535: no address
}

/**
 * Is this the MCP address of this app? Scheme and host count without regard to case, a trailing slash does not count.
 * @param {unknown} address the `resource` parameter
 * @param {string} issuer
 * @returns {boolean}
 */
export function resourceMatches(address, issuer) {
  if (typeof address !== 'string' || !issuer) return false;
  let url; try { url = new URL(address); } catch { return false; } // no address at all: another resource
  return !url.search && !url.hash && !url.username && url.origin === issuer && url.pathname.replace(/\/$/, '') === MCP_PATH;
}

/**
 * Count events per key within a time window (in memory). Returns false once the limit is reached.
 * @param {number} limit
 * @param {number} windowMs
 * @param {() => number} now
 * @returns {(key: string) => boolean}
 */
export function createLimit(limit, windowMs, now) {
  /** @type {Map<string, { n: number, since: number }>} */
  const seen = new Map();
  return (key) => {
    if (seen.size > MAX_LIMIT_KEYS) seen.delete(/** @type {string} */ (seen.keys().next().value));
    const old = seen.get(key);
    const entry = old && now() - old.since < windowMs ? old : { n: 0, since: now() };
    seen.set(key, entry);
    return ++entry.n <= limit;
  };
}
