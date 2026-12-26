// Shared building blocks of the sync dialect checks (sync-dialect.test.mjs and sync-dialect-legacy.test.mjs).
import { headerNames } from '../../layerholm/shared/sync-names.js';
import { checkRequest, createNonceStorage, signedHeaders } from '../../layerholm/gateway/lib/signature.js';

export const KEY = Buffer.alloc(32, 5);
export const NOW = 1_800_000_000;
export const WINDOW = 120;
const NONCE_AGE_SEC = 1000;

/**
 * A request as the handler sees it (header names in lower case).
 * @param {{ dialect: 9|10|11, path: string, nonce?: string, protocol?: string, key?: Buffer, headers?: Record<string, string> }} o
 * @returns {Parameters<typeof checkRequest>[1]}
 */
export function requestOf({ dialect, path, nonce = 'abcdef0123456789', protocol, key = KEY, headers }) {
  const signed = signedHeaders(key, { httpMethod: 'GET', path, payload: Buffer.alloc(0), now: NOW, nonce, dialect });
  const lower = Object.fromEntries(Object.entries(headers || signed).map(([name, value]) => [name.toLowerCase(), value]));
  if (protocol) lower[headerNames(dialect).protocol] = protocol;
  return { httpMethod: 'GET', path, payload: Buffer.alloc(0), headers: lower, dialect };
}

/**
 * A fresh check context (key, nonce storage and clock).
 * @returns {Parameters<typeof checkRequest>[0]}
 */
export const context = () => ({ key: KEY, nonces: createNonceStorage(WINDOW, NOW - NONCE_AGE_SEC), windowSec: WINDOW, nowSec: NOW });
