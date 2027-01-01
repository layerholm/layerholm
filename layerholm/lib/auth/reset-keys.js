// What `--reset-password` leaves in place: API keys (scale, Home Assistant) stay valid. The command names how many and offers `--revoke-api-keys`.
// Runs before the core exists, so the table may be missing (no key was ever created).
import { plural } from '../util/util.js';

/** Switch that revokes all API keys (also usable without `--reset-password`) */
export const REVOKE_KEYS_FLAG = '--revoke-api-keys';

/** Is there a table of API keys? @param {import('../core/types.js').Db} db @returns {boolean} */
const tableThere = (db) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'api_keys'").get();

/**
 * Revoke all API keys.
 * @param {import('../core/types.js').Db} db
 * @returns {string} sentence for the output of the command
 */
export function apiKeysRevoke(db) {
  const n = tableThere(db) ? Number(db.prepare('DELETE FROM api_keys').run().changes) : 0;
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'auth_assistant_grants'").get()) db.exec('DELETE FROM auth_assistant_grants');
  return `${n} ${plural(n, 'API-Schlüssel', 'API-Schlüssel')} widerrufen.`;
}

/**
 * Sentence about the API keys that stay valid; '' without any.
 * @param {import('../core/types.js').Db} db
 * @returns {string}
 */
export function apiKeysKeptNote(db) {
  const n = tableThere(db) ? Number(/** @type {{ n: number }} */ (db.prepare('SELECT COUNT(*) AS n FROM api_keys').get()).n) : 0;
  if (!n) return '';
  return `${n} ${plural(n, 'API-Schlüssel gilt', 'API-Schlüssel gelten')} weiter (zum Beispiel für Waage oder Home Assistant). `
    + `Willst du ${plural(n, 'ihn', 'sie')} widerrufen, hänge ${REVOKE_KEYS_FLAG} an denselben Befehl an.`;
}
