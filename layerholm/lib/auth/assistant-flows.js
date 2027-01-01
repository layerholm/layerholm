// Sign-in for AI assistants: the short-lived steps, held in memory only (a restart ends them). Requests that wait for the decision of an
// admin (10 minutes) and authorization codes (1 minute, one use).
import { newSecretText, sha256Hex } from './assistant-rules.js';

const REQUEST_MS = 10 * 60 * 1000;
export const CODE_MS = 60 * 1000;
/** A used code is remembered this long: whoever shows it again ends the connection */
const USED_MS = 10 * 60 * 1000;
const MAX_REQUESTS = 100;
const MAX_CODES = 100;

/** Remove the oldest entries of a map above a size. @param {Map<string, any>} map @param {number} most @returns {void} */
function limit(map, most) {
  while (map.size >= most) map.delete(/** @type {string} */ (map.keys().next().value));
}

/**
 * Waiting requests and codes.
 * @param {() => number} [now]
 */
export function createFlows(now = Date.now) {
  /** @type {Map<string, any>} */
  const requests = new Map(), codes = new Map();
  /** Entry of a map that has not run out. @param {Map<string, any>} map @param {string} key @returns {any} */
  const fresh = (map, key) => {
    const entry = map.get(key);
    if (entry && entry.until > now()) return entry;
    map.delete(key);
    return null;
  };
  return {
    /** Keep a checked request until an admin decides. @param {Record<string, any>} request @returns {string} its id */
    wait(request) {
      limit(requests, MAX_REQUESTS);
      const id = newSecretText('');
      requests.set(id, { ...request, until: now() + REQUEST_MS });
      return id;
    },
    /** @param {unknown} id */
    waiting: (id) => fresh(requests, String(id || '')),
    /** @param {unknown} id */
    decided: (id) => { requests.delete(String(id || '')); },
    /** A new code for an approval. @param {Record<string, any>} approval @returns {string} */
    code(approval) {
      limit(codes, MAX_CODES);
      const code = newSecretText('lhc_');
      codes.set(sha256Hex(code), { approval, until: now() + CODE_MS, used: false, grantId: null });
      return code;
    },
    /** Use a code: the first showing consumes it; a second one is reported as reused. @param {unknown} code */
    take(code) {
      const entry = fresh(codes, sha256Hex(code));
      if (!entry) return null;
      if (entry.used) return { reused: true, grantId: entry.grantId, entry };
      Object.assign(entry, { used: true, until: now() + USED_MS });
      return { reused: false, grantId: null, entry };
    },
  };
}
