// The live state of the gateway for the app's comparison (GET /sync/accounts-capsule?view=state, signed internal port): who is allowed in, without any secret.
// The app compares it with its own list and only ever makes the gateway stricter (app side: lib/gateway/gateway-state-check.js). It catches a data folder
// that was put back to an older state: blocks, deletions, terms, old links and a looser access setting would otherwise apply again.
// No passwords, no second factor, no recovery codes, no names; a token hash is not a token. An app without this query gets the capsules as before.
// Entry: stateView(db, now).
import { setting } from './helpers.js';

/**
 * Accounts, open invitations, open reset links and the access setting.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} now seconds
 * @returns {{ accounts: object[], invitations: object[], reset_links: object[], access: { from_outside: boolean, protection: string } }}
 */
export function stateView(db, now) {
  return {
    accounts: db.prepare('SELECT id AS account_id, ext_id, status, expires_at, permanent FROM accounts ORDER BY created_at').all(),
    invitations: db.prepare('SELECT token_hash, ext_id FROM invitations WHERE active = 1 AND used_at IS NULL AND valid_until > ?').all(now),
    reset_links: db.prepare('SELECT token_hash, ext_id FROM reset_links WHERE active = 1 AND used_at IS NULL AND valid_until > ?').all(now),
    access: { from_outside: setting(db, 'from_outside', '0') === '1', protection: setting(db, 'protection', 'two_factor') },
  };
}
