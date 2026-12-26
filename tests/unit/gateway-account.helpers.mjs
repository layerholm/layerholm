// Start data of the gateway tests: one account in the database. No assertions.
const CREATED = 1_800_000_000;

/**
 * Insert an account and return it the way the wish functions expect it.
 * @param {any} db gateway database
 * @param {string} name display name
 * @param {number} ext id of the guest in the app
 * @returns {{ kid: string, name: string }}
 */
export function account(db, name, ext) {
  db.prepare('INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(`k-${name}`, ext, name, name.toLowerCase(), 'x', CREATED);
  return { kid: `k-${name}`, name };
}
