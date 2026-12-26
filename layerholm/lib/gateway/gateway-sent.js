// The text of wishes.gateway_sent: the state the app sent to the gateway for a wish. It is stored with English key names; a text written before p2
// carries the German wire names and is still read (the update step p2 = 14 rewrites stored texts, the rollback writes the old form back).
import { keysFromWire9 } from '../../shared/sync-names.js';

/**
 * The text that is stored for a sent state.
 * @param {Record<string, any>} state sent state, internal key names
 * @returns {string}
 */
export function sentText(state) {
  return JSON.stringify(state);
}

/**
 * The sent state of a wish from its stored text, internal key names (German keys of an older text are translated).
 * @param {unknown} text wishes.gateway_sent
 * @returns {Record<string, any>} empty if nothing (readable) was sent
 */
export function sentRead(text) {
  try {
    const parsed = keysFromWire9(JSON.parse(String(text || '{}')));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? /** @type {Record<string, any>} */ (parsed) : {};
  } catch { return {}; } // not readable: nothing was sent
}
