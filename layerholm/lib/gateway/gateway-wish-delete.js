// Deleted wishes of the guest gateway (M3): "deleted stays deleted". When the admin deletes a wish, the app remembers its gateway number (table
// gateway_deleted) so events and reconciliation do not recreate it, and deletes it in the gateway: one attempt immediately, more at every pickup until it
// succeeds. The mark disappears when the gateway no longer knows the number. Belongs to lib/gateway/gateway-wishes.js (creates the table).
// Entry: createWishDelete({ db, client, log }) → { deleted, onDeleted, retry, cleanUp }.

/** Table of deletion marks (the deletion list also creates it when it has to set a mark after a restore, f11-2) */
export const DELETED_TABLE = 'CREATE TABLE IF NOT EXISTS gateway_deleted (ref TEXT PRIMARY KEY, done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)';

/**
  * Deletion marks and deletion commands.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {() => ReturnType<typeof import('./gateway-client.js').createGatewayClient>} deps.client throws if no gateway is running
 * @param {(m: string) => void} deps.log
 * @returns {{ deleted: (ref: string) => boolean, onDeleted: (wishId: number) => void, retry: () => Promise<void>,
 *   cleanUp: (known: Set<string>) => void }}
 */
export function createWishDelete({ db, client, log }) {
  /** Was the wish with this number deleted in the app? @param {string} ref @returns {boolean} */
  const deleted = (ref) => Boolean(db.prepare('SELECT 1 FROM gateway_deleted WHERE ref = ?').get(ref));
  /**
    * Deletion command to the gateway; if it succeeds, the mark is done, otherwise it stays for the next attempt.
   * @param {string} ref
   * @returns {Promise<void>}
   */
  async function inGatewayDelete(ref) {
    await client().runCommand('wish_delete', { ref });
    db.prepare('UPDATE gateway_deleted SET done = 1 WHERE ref = ?').run(ref);
  }
  /**
    * The admin deleted a wish (the row is still there): remember the number and delete it in the gateway (one attempt here, more in retry).
   * @param {number} wishId
   * @returns {void}
   */
  function atDeleted(wishId) {
    let ref;
    try { client(); } catch { /* no gateway: the mark is set anyway, the deletion follows once it runs */ }
    try { ref = db.prepare('SELECT gateway_ref AS r FROM wishes WHERE id = ?').get(wishId)?.r; } catch { return; /* never connected to the gateway */ }
    if (!ref) return;
    db.prepare('INSERT OR IGNORE INTO gateway_deleted (ref, created_at) VALUES (?, ?)').run(ref, new Date().toISOString());
    inGatewayDelete(String(ref)).catch((/** @type {Error} */ err) => log(`Gast-Pforte: Wunsch ${ref} nicht gelöscht (${err.message}), neuer Versuch beim nächsten Abholen`));
  }
  /**
    * Open deletion commands retry; an error goes in the log and holds nothing up.
   * @returns {Promise<void>}
   */
  async function repeat() {
    for (const m of db.prepare('SELECT ref FROM gateway_deleted WHERE done = 0').all()) {
      try { await inGatewayDelete(String(m.ref)); } catch (err) { log(`Gast-Pforte: Wunsch ${m.ref} noch nicht gelöscht (${err instanceof Error ? err.message : 'Fehler'})`); }
    }
  }
  /**
    * Remove completed marks as soon as the gateway no longer knows the number.
    * @param {Set<string>} known all numbers the reconciliation found in the gateway
   * @returns {void}
   */
  function cleanup(known) {
    for (const m of db.prepare('SELECT ref FROM gateway_deleted WHERE done = 1').all()) {
      if (!known.has(String(m.ref))) db.prepare('DELETE FROM gateway_deleted WHERE ref = ?').run(m.ref);
    }
  }
  return { deleted, onDeleted: atDeleted, retry: repeat, cleanUp: cleanup };
}
