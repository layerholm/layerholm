// Steps of "rebuild gateway" (M7, lib/gateway/gateway-rebuild.js): accounts, invitations, deleted guests and wishes. Each step gets the context c
// ({ db, remove, nowMs, appAccount }) and the report b, and records numbers and deviations there.
import { foreignText } from './gateway-client.js';
import { ACCOUNTS_PER_PACKAGE, guestEntry, pieces, wishPayloadsFor } from './gateway-rebuild-data.js';
import { wishesTransfer } from './gateway-rebuild-wishes.js';
import { jsonOr, plural } from '../util/util.js';

const MS_PER_SEC = 1000;

/**
 * Context of the steps.
 * @typedef {{ db: import('../core/types.js').Db, remove: ReturnType<typeof import('./gateway-deletion-flow.js').createGatewayDeletionFlow>|null, nowMs: () => number,
 *   appAccount: (extId: number) => boolean }} RebuildContext
 */
/** Running gateway (connection). @typedef {{ connection: Record<string, any> }} RebuildGateway */

/**
  * Account from the capsule in the gateway form ('neuaufbau-konten').
 * @param {{ ext_id: number, name: string }} k
  * @param {Record<string, any>} g decrypted content of the capsule
 * @returns {Record<string, unknown>}
 */
export function capsulePayload(k, g) {
  return { ext_id: k.ext_id, name: k.name, pass_hash: g.pass_hash, password_strong: g.password_strong ? 1 : 0, totp_secret: g.totp_secret || null,
    totp_last: Number.isSafeInteger(g.totp_last) ? g.totp_last : null, recovery_hashes: jsonOr(String(g.recovery_hashes ?? '[]'), []), status: g.status,
    expires_at: Number.isSafeInteger(g.expires_at) ? g.expires_at : null, permanent: g.permanent ? 1 : 0 };
}

/**
  * f2-1: Status, expiry and "permanent" are managed by the app (gateway_guests), not the capsule - it is renewed only on creation and password change and may be stale
  * (blocked, extended or set permanent after the last pickup). If the app has a row for the guest, its state applies.
 * @param {import('../core/types.js').Db} db
  * @param {Record<string, unknown>} n account in the gateway form (from the capsule)
 * @returns {Record<string, unknown>}
 */
export function withStateOfApp(db, n) {
  const z = db.prepare('SELECT status, expires_at, permanent FROM gateway_guests WHERE user_id = ?').get(Number(n.ext_id));
  if (!z || (z.status !== 'active' && z.status !== 'blocked')) return n;
  const ab = Number(z.expires_at);
  return { ...n, status: z.status, permanent: z.permanent ? 1 : 0, expires_at: z.expires_at !== null && Number.isSafeInteger(ab) ? ab : n.expires_at };
}

/**
  * Prepare an account from a capsule for the gateway; null (with an entry in the report) if it does not belong or the capsule is unreadable.
 * @param {RebuildContext} c
 * @param {RebuildGateway} p
 * @param {{ ext_id: number, account_id: string, name: string }} k
 * @param {Set<number>} deleted
 * @param {Record<string, any>} b report
 * @returns {Record<string, unknown>|null}
 */
function capsuleAccount(c, p, k, deleted, b) {
  if (deleted.has(k.ext_id)) { b.accounts.skipped_deleted += 1; return null; }
  if (!c.appAccount(k.ext_id)) { b.accounts.without_app_account += 1; return null; }
  try { return withStateOfApp(c.db, capsulePayload(k, p.connection.capsuleFor(k.account_id))); } catch (e) {
    b.deviations.push(`Kapsel von Konto Nr. ${k.ext_id} nicht lesbar: ${foreignText(e instanceof Error ? e.message : e)}`);
    return null;
  }
}

/**
  * Send accounts from the capsules to the gateway, new ones only.
 * @param {RebuildContext} c
 * @param {RebuildGateway} p
 * @param {Set<number>} deleted
 * @param {Record<string, any>} b report
  * @returns {Promise<Set<number>>} numbers of the accounts that should be in the gateway afterwards
 */
export async function accountsRestore(c, p, deleted, b) {
  /** @type {Array<Record<string, unknown>>} */
  const shouldSend = [];
  for (const k of p.connection.accounts()) {
    const n = capsuleAccount(c, p, k, deleted, b);
    if (n) shouldSend.push(n);
  }
  for (const pkg of pieces(shouldSend, ACCOUNTS_PER_PACKAGE)) {
    const a = await p.connection.client.rebuildAccounts(/** @type {any} */ (pkg));
    b.accounts.created += Number(a.created) || 0;
    b.accounts.existing += Number(a.present) || 0;
    for (const x of a.rejected || []) b.deviations.push(`Konto Nr. ${String(x.ext_id)} nicht angelegt: ${foreignText(String(x.reason))}`);
  }
  return new Set(shouldSend.map((n) => Number(n.ext_id)));
}

/**
  * Reconcile the list of gateway guests (gateway_guests) with the capsules (f3d3-3): whoever has an account in the gateway but is missing from the app list
  * (older backup restored) gets the row added from the capsule. Where the gateway differs from the list is compared and set from its live state
  * (gateway-state-check.js), not from the capsule.
 * @param {RebuildContext} c
 * @param {RebuildGateway} p
 * @param {Set<number>} deleted
 * @param {Record<string, any>} b report
 * @returns {void}
 */
export function guestsSync(c, p, deleted, b) {
  for (const k of p.connection.accounts()) {
    const ext = Number(k.ext_id);
    if (deleted.has(ext) || !c.appAccount(ext)) continue;
    if (c.db.prepare('SELECT 1 FROM gateway_guests WHERE user_id = ?').get(ext)) continue;
    let capsule;
    try { capsule = capsulePayload(k, p.connection.capsuleFor(k.account_id)); } catch { continue; /* unreadable: capsuleAccount reports it */ }
    guestEntry(c.db, { id: ext }, capsule, c.nowMs());
    b.accounts.entries_added = (b.accounts.entries_added || 0) + 1;
  }
}

/**
  * Return open invitations (not yet redeemed, still valid) with the same link.
 * @param {RebuildContext} c
 * @param {RebuildGateway} p
 * @param {Record<string, any>} b report
 * @returns {Promise<void>}
 */
export async function invitationsNewCreate(c, p, b) {
  const now = Math.floor(c.nowMs() / MS_PER_SEC);
  const lines = c.db.prepare(`SELECT g.user_id, g.invitation_until, g.expires_at, g.permanent, g.account_days, u.name,
      g.token_hash
    FROM gateway_guests g
    JOIN users u ON u.id = g.user_id WHERE g.status = 'invited' AND g.invitation_until > ?`).all(now);
  for (const z of lines) {
    if (!z.token_hash) { b.invitations.without_link += 1; continue; }
    try {
      await p.connection.commands.invitationWithHash({ tokenHash: String(z.token_hash), name: String(z.name), extId: Number(z.user_id), validUntil: Number(z.invitation_until),
        accountExpiresAt: z.expires_at === null ? null : Number(z.expires_at), permanent: !!z.permanent, accountDays: z.account_days ? Number(z.account_days) : null });
      b.invitations.restored += 1;
    } catch (e) { b.deviations.push(`Einladung für Konto Nr. ${z.user_id} nicht zurückgegeben: ${foreignText(e instanceof Error ? e.message : e)}`); }
  }
}

/**
  * Have deleted guests that the gateway still knows deleted there (deletion queue).
 * @param {RebuildContext} c
 * @param {RebuildGateway} p
 * @param {Set<number>} deleted
 * @param {Record<string, any>} b report
 * @returns {Promise<void>}
 */
export async function deletedDelete(c, p, deleted, b) {
  const remove = c.remove;
  if (!remove || !deleted.size) return;
  const inGateway = (await p.connection.client.capsule()).map((/** @type {{ ext_id: unknown }} */ k) => Number(k.ext_id)).filter((/** @type {number} */ id) => deleted.has(id));
  for (const id of inGateway) remove.reserve(id, { kind: 'list', appPart: false });
  if (inGateway.length) b.accounts.deletions_caught_up = await remove.catchUp();
  b.accounts.deleted_in_gateway = inGateway.length;
}

/** The rebuild deletes this many orphaned accounts without asking; more looks like a faulty gateway (a11b-3) */
const MAX_WITHOUT_QUERY = 20;

/**
  * Accounts the gateway has but for which the app knows no guest (guest deleted themselves, older gateway database restored): delete them in the gateway.
  * If the app has no guest at all, it counts as a fresh app: nothing is deleted then, only reported.
 * @param {RebuildContext} c
 * @param {RebuildGateway} p
  * @param {Set<number>} deleted numbers already being handled
 * @param {Record<string, any>} b report
 * @returns {Promise<void>}
 */
export async function orphanedDelete(c, p, deleted, b) {
  const remove = c.remove;
  if (!remove) return;
  const inGateway = (await p.connection.client.capsule()).map((/** @type {{ ext_id: unknown }} */ k) => Number(k.ext_id))
    .filter((/** @type {number} */ id) => Number.isSafeInteger(id) && !deleted.has(id) && !c.appAccount(id));
  if (!inGateway.length) return;
  if (!c.db.prepare("SELECT 1 FROM users WHERE role = 'guest' LIMIT 1").get()) {
    b.deviations.push(`${inGateway.length} ${plural(inGateway.length,
        'Konto', 'Konten')} des Gast-Zugangs ohne Gast in der App: nicht gelöscht, weil die App keinen Gast kennt (frische App?)`);
    return;
  }
  // Many orphaned accounts at once look like a faulty or foreign gateway: do not delete without asking (a11b-3)
  if (inGateway.length > MAX_WITHOUT_QUERY) {
    b.deviations.push(`${inGateway.length} ${plural(inGateway.length,
        'Konto', 'Konten')} des Gast-Zugangs ohne Konto in der App: nicht gelöscht (mehr als ${MAX_WITHOUT_QUERY} auf einmal). Prüf den Gast-Zugang`);
    return;
  }
  for (const id of inGateway) remove.reserve(id, { kind: 'orphaned', appPart: false });
  await remove.catchUp();
  remove.logEntry({ kind: 'orphaned', accountNo: 0, notice: `${inGateway.length} ${plural(inGateway.length, 'verwaistes Konto', 'verwaiste Konten')} `
      + 'des Gast-Zugangs gelöscht (Neuaufbau)' });
  b.accounts.orphans_deleted = inGateway.length;
}

/**
  * Send back wishes the gateway no longer knows (number reserved, link dissolved), including their history.
 * @param {RebuildContext} c
 * @param {RebuildGateway} p
  * @param {Set<number>} guestIds guests present in the gateway
 * @param {Record<string, any>} b report
  * @param {number} [days] gateway deletion period for completed wishes
 * @returns {Promise<void>}
 */
export async function wishesBack(c, p, guestIds, b, days) {
  const lines = c.db.prepare(`SELECT w.id, w.user_id FROM wishes w JOIN gateway_wish_ref m ON m.wish_id = w.id
    WHERE w.gateway_ref IS NULL AND w.user_id IS NOT NULL ORDER BY w.id`).all();
  const ids = lines.filter((w) => guestIds.has(Number(w.user_id))).map((w) => Number(w.id));
  const r = await wishesTransfer(/** @type {any} */ ({ db: c.db, gateway: () => p }), wishPayloadsFor(c.db, ids, c.nowMs(), days), /** @type {any} */ (b));
  b.wishes = { ...b.wishes, sent_back: r.transferred.length, messages: r.messages, too_old: r.skipped };
}
