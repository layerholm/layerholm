// Actions on a gateway guest account (release, permanent, extend, time-limit; locking has its own queue, lib/gateway/gateway-lock.js): first the gateway,
// the app follows only after its consent. Belongs to lib/gateway/gateway-guests.js. Entry: createGuestActions({ db, HttpError, runCommand, extendDays }) → actions by name.
import { TAG_SEC } from './gateway-time.js';

/**
 * Build the actions.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, runCommand: (f: () => Promise<any>) => Promise<any>,
 *   extendDays: (value: unknown) => number }} deps extendDays reads and checks the days from the request
 * @returns {Record<string, (p: any, g: Record<string, any>, body: Record<string, any>, nowMs: number) => Promise<void>>}
 */
export function createGuestActions({ db, HttpError, runCommand: command, extendDays }) {
  /**
   * Command to the gateway, which must know the account: if it reports zero affected accounts (e.g. after a rebuild of the gateway), the app stays unchanged.
   * @param {() => Promise<any>} f
   * @param {string} field counter in the gateway's reply
   * @returns {Promise<void>}
   */
  async function run(f, field) {
    const r = await command(f);
    const n = r && r.result ? Number(r.result[field]) : 1;
    if (n === 0) throw new HttpError(409, 'Der Gast-Zugang kennt dieses Konto nicht (neu aufgebaut?). Lade den Gast neu ein');
  }
  /**
   * Set the account's term anew: extend from the later of now and the current expiry; "time-limit" takes "permanent" back and counts from now.
   * @param {any} p
   * @param {Record<string, any>} g
   * @param {boolean} extend
   * @param {Record<string, any>} body
   * @param {number} now
   * @returns {Promise<void>}
   */
  async function deadline(p, g, extend, body, now) {
    const n = extendDays(body.days);
    const from = extend && !g.permanent && g.expires_at ? Math.max(now, Number(g.expires_at)) : now;
    const until = from + n * TAG_SEC;
    if (g.permanent) await run(() => p.connection.commands.permanent(g.user_id, false), 'changed');
    await run(() => p.connection.commands.extend(g.user_id, until), 'extended');
    db.prepare('UPDATE gateway_guests SET expires_at = ?, permanent = 0 WHERE user_id = ?').run(until, g.user_id);
  }
  /**
   * Actions on an account: gateway first, the app follows only after its consent.
   * @type {Record<string, (p: any, g: Record<string, any>, body: Record<string, any>, nowMs: number) => Promise<void>>}
   */
  const ACTIONS = {
    /** Lock the account. */
    async block(p, g) {
      await run(() => p.connection.commands.block(g.user_id), 'blocked');
      db.prepare("UPDATE gateway_guests SET status = 'blocked' WHERE user_id = ?").run(g.user_id);
    },
    /** Release the account. */
    async release(p, g) {
      await run(() => p.connection.commands.release(g.user_id), 'released');
      db.prepare("UPDATE gateway_guests SET status = 'active' WHERE user_id = ?").run(g.user_id);
    },
    /** Make the account permanent. */
    async permanent(p, g) {
      await run(() => p.connection.commands.permanent(g.user_id, true), 'changed');
      db.prepare('UPDATE gateway_guests SET permanent = 1 WHERE user_id = ?').run(g.user_id);
    },
    /** Extend (m9p-6: a permanent guest would otherwise be silently time-limited). */
    extend: (p, g, body, now) => {
      if (g.permanent) throw new HttpError(409, 'Dieser Gast ist dauerhaft und läuft nicht ab. Zum Verlängern erst befristen.');
      return deadline(p, g, true, body, now);
    },
    limit: (p, g, body, now) => deadline(p, g, false, body, now),
  };
  return ACTIONS;
}
