// How many hint counters of the gateway still carry a German key (or an English one, with back)
import { HINT_KEYS } from '../../layerholm/gateway/legacy/db-values.js';

/** Count of the hint counters under one of the two names. @param {any} db @param {boolean} [back] @returns {number} */
export function hintKeysOld(db, back = false) {
  const keys = HINT_KEYS.map(([german, english]) => (back ? english : german));
  return Number(db.prepare(`SELECT COUNT(*) AS n FROM quota WHERE kind = 'hint' AND key IN (${keys.map(() => '?').join(',')})`).get(...keys)?.n);
}
