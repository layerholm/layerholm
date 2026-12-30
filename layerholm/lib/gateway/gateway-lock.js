// Locking guest accounts in the gateway with a queue (bt11-7, D15): if the gateway is unreachable, the guest is "blocked" in the app at once,
// the command waits in the table gateway_block_pending and goes out after every successful poll. "Release" and deleting the guest withdraw the
// waiting command. Without a connection "release" works only while the command was never sent (attempts 0), otherwise the gateway may already hold the lock.
// Entry: createGatewayLock({ db, gateway, featOn, log }) → { requestDeletion, hold, release, restore, sent, reachable, catchUp, pending }.

import { cutText } from '../../shared/cut-text.js';
/**
 * Create the table of waiting locks (once).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function tableCreate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS gateway_block_pending (user_id INTEGER PRIMARY KEY, since TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT)`);
}

/**
 * Lock queue.
 * @param {{ db: import('../core/types.js').Db, featOn: (k: string) => boolean, log?: (m: string) => void,
 *   gateway: () => ({ connection: { commands: { block: (extId: number) => Promise<any> } }, status: () => Record<string, any> }|null) }} deps
 * @returns {{ requestDeletion: (userId: number) => Promise<{ pending: boolean, unknown?: boolean }>, release: (userId: number) => Record<string, any>|undefined,
 *   restore: (row: Record<string, any>|undefined) => void, row: (userId: number) => Record<string, any>|undefined, connected: () => boolean,
 *   catchUp: () => Promise<number>, pending: (userId: number) => boolean }}
 */
export function createGatewayLock({ db, featOn, gateway, log = () => {} }) {
  tableCreate(db);
  /** The gateway, if it is running and connected. */
  const reachable = () => {
    const p = featOn('guest_gateway') ? gateway() : null;
    return p && p.status().connected ? p : null;
  };
  /** Set the lock in the app. */
  const lockInApp = (/** @type {number} */ userId) => db.prepare("UPDATE gateway_guests SET status = 'blocked' WHERE user_id = ?").run(userId);
  /** Send the command: "ok", "unbekannt" (the gateway does not know the account) or "fehler" (not reached, will be retried). */
  const send = async (/** @type {NonNullable<ReturnType<typeof reachable>>} */ p, /** @type {number} */ userId) => {
    // counted before sending: from here on the gateway may hold the lock, even if no reply arrives
    db.prepare('UPDATE gateway_block_pending SET attempts = attempts + 1 WHERE user_id = ?').run(userId);
    try {
      const r = await p.connection.commands.block(userId);
      return r && r.result && Number(r.result.blocked) === 0 ? 'unknown' : 'ok';
    } catch (e) {
      const reason = cutText(String(e instanceof Error ? e.message : e), 200);
      db.prepare('UPDATE gateway_block_pending SET last_error = ? WHERE user_id = ?').run(reason, userId);
      return 'error';
    }
  };
  /** The waiting lock of this account. */
  const row = (/** @type {number} */ userId) => db.prepare('SELECT * FROM gateway_block_pending WHERE user_id = ?').get(userId);
  /** Is a lock waiting for this account? */
  const pending = (/** @type {number} */ userId) => Boolean(row(userId));
  /** Is the guest already locked in the app without a waiting command, i.e. the gateway has agreed before? */
  const lockedThere = (/** @type {number} */ userId) => !pending(userId)
    && db.prepare('SELECT status FROM gateway_guests WHERE user_id = ?').get(userId)?.status === 'blocked';
  return {
    pending,
    /** Lock: at once in the gateway, otherwise queue it; in the app the guest counts as blocked either way. */
    async requestDeletion(userId) {
      // nothing to queue: a second lock would look withdrawable although the gateway already holds the first one
      if (!reachable() && lockedThere(userId)) return { pending: false };
      db.prepare('INSERT OR IGNORE INTO gateway_block_pending (user_id, since) VALUES (?, ?)').run(userId, new Date().toISOString());
      const p = reachable();
      const result = p ? await send(p, userId) : 'error';
      if (result !== 'error') db.prepare('DELETE FROM gateway_block_pending WHERE user_id = ?').run(userId);
      if (result === 'unknown') return { pending: false, unknown: true };
      lockInApp(userId);
      if (result === 'ok') return { pending: false };
      log(`Gast-Zugang: Sperre von Konto ${userId} vorgemerkt, der Gast-Zugang ist gerade nicht erreichbar. Die Sperre geht beim nächsten Abholen hinaus`);
      return { pending: true };
    },
    row,
    connected: () => Boolean(reachable()),
    /** Withdraw a waiting lock (release, delete); returns the withdrawn row. */
    release(userId) {
      const held = row(userId);
      db.prepare('DELETE FROM gateway_block_pending WHERE user_id = ?').run(userId);
      return held;
    },
    /** Put a withdrawn lock back (the release failed afterwards). */
    restore(held) {
      if (!held) return;
      db.prepare('INSERT OR IGNORE INTO gateway_block_pending (user_id, since, attempts, last_error) VALUES (?, ?, ?, ?)')
        .run(held.user_id, held.since, held.attempts, held.last_error);
    },
    /** Send waiting locks while the gateway is reachable; returns the number sent. */
    async catchUp() {
      let n = 0;
      for (const z of db.prepare('SELECT user_id FROM gateway_block_pending ORDER BY since, user_id').all()) {
        const p = reachable();
        if (!p || await send(p, Number(z.user_id)) === 'error') break;
        db.prepare('DELETE FROM gateway_block_pending WHERE user_id = ?').run(z.user_id);
        n += 1;
      }
      return n;
    },
  };
}
