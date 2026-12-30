// "Rebuild gateway" (M7), wishes: return wishes with their history to the gateway in packages, record the link in the app (gateway_ref, gateway_rev,
// gateway_sent, gateway_msg_until, gateway_guest_msg_until, so nothing arrives or goes out twice). Belongs to lib/gateway/gateway-rebuild-steps.js.
// Entry: wishesTransfer(c, wishes, b).
import { WISHES_PER_PACKAGE, pieces } from './gateway-rebuild-data.js';
import { REF_FORM } from './gateway-wish-form.js';
import { sentText } from './gateway-sent.js';

/** largest revision and message number the app accepts from a gateway response */
const NUMBER_MAX = 2 ** 31;
/** Highest message number the app trusts from a gateway (a11b-6): a larger value is made up */
const MESSAGE_MAX = 10_000_000;

/**
  * What the transfer needs from outside.
 * @typedef {{ db: import('../core/types.js').Db, gateway: () => ({ connection: Record<string, any> }|null) }} WishContext
 */
/**
 * @typedef {{ app_id: number, ref: string, state: string, workshopUntil: number }} Transferred
 */

/**
  * Record the link of a transferred wish in the app: gateway number, revision, sent state, history up to that point. After that the app sends only
  * changes, and it does not accept again the guest messages that already came along.
 * @param {WishContext} c
  * @param {{ app_id: number, ref: string, rev: number, guest_messages_until: number }} r gateway response for a wish
 * @param {{ payload: Record<string, any>, msgUntil: number }} w
 * @returns {void}
 */
function connectionRemember(c, r, w) {
  const n = w.payload;
  const sent = sentText({ state: n.state, parts_done: n.parts_done, parts_total: n.parts_total });
  c.db.prepare('UPDATE wishes SET gateway_ref = ?, gateway_rev = ?, gateway_sent = ?, gateway_msg_until = ?, gateway_guest_msg_until = ? WHERE id = ?')
    .run(r.ref, r.rev, sent, w.msgUntil, r.guest_messages_until, r.app_id);
}

/**
  * Is the gateway response for a wish usable (a11b-6)? Number in the gateway form and not used by any other wish,
 * revision and message position integers.
 * @param {WishContext} c
 * @param {Record<string, any>} r
 * @returns {string|null} reason or null
 */
export function answerError(c, r) {
  if (typeof r.ref !== 'string' || !REF_FORM.test(r.ref)) return 'Nummer des Gast-Zugangs ungültig';
  for (const k of ['rev', 'guest_messages_until']) if (!Number.isSafeInteger(r[k]) || r[k] < 0 || r[k] > (k === 'rev' ? NUMBER_MAX : MESSAGE_MAX)) return `Feld ${k} ungültig`;
  return c.db.prepare('SELECT 1 FROM wishes WHERE gateway_ref = ? AND id <> ?').get(r.ref, r.app_id) ? 'Nummer gehört schon zu einem anderen Wunsch' : null;
}

/** Reason of a gateway that knows no kind of a message: it takes the wish only without it */
const OLD_MESSAGE_FORM = 'Nachricht ungültig (Form)';

/** A message without its kind. @param {Record<string, any>} message @returns {Record<string, any>} */
const withoutKind = ({ kind: _kind, ...rest }) => rest;

/**
 * Send a package. An older gateway rejects a wish because of the kind of a message: those go once more without it, as in the normal sync.
 * @param {Record<string, any>} client
 * @param {Array<Record<string, any>>} payloads
 * @returns {Promise<{ result: Array<Record<string, any>>, rejected: Array<Record<string, any>> }>}
 */
async function packageAsk(client, payloads) {
  const a = await client.rebuildWishes(payloads);
  /** @type {Array<Record<string, any>>} */
  const rejected = a.rejected || [];
  const old = new Set(rejected.filter((x) => x.reason === OLD_MESSAGE_FORM).map((x) => x.app_id));
  const again = payloads.filter((p) => old.has(p.app_id) && p.messages.some((/** @type {{ kind?: string }} */ m) => m.kind));
  if (!again.length) return { result: a.result || [], rejected };
  const plain = again.map((p) => ({ ...p, messages: p.messages.map(withoutKind) }));
  const b = await client.rebuildWishes(plain);
  const sent = new Set(again.map((p) => p.app_id));
  return { result: [...(a.result || []), ...(b.result || [])], rejected: [...rejected.filter((x) => !sent.has(x.app_id)), ...(b.rejected || [])] };
}

/**
  * Send and process a package of wishes: remember accepted wishes, report rejected ones as deviations.
 * @param {WishContext} c
 * @param {Array<{ payload: Record<string, any>, msgUntil: number }>} pkg
 * @param {Record<string, any>} b report
 * @returns {Promise<Transferred[]>}
 */
async function packageSend(c, pkg, b) {
  const p = /** @type {NonNullable<ReturnType<typeof c.gateway>>} */ (c.gateway());
  const a = await packageAsk(p.connection.client, pkg.map((w) => w.payload));
  const toId = new Map(pkg.map((w) => [w.payload.app_id, w]));
  for (const x of a.rejected) b.deviations.push(`Wunsch Nr. ${String(x.app_id)} nicht übertragen: ${String(x.reason)}`);
  return a.result.flatMap((/** @type {Record<string, any>} */ r) => {
    const w = toId.get(r.app_id), reason = w ? answerError(c, r) : 'Wunsch war nicht im Paket';
    if (!w || reason) { b.deviations.push(`Antwort des Gast-Zugangs zu Wunsch Nr. ${String(r.app_id)} nicht übernommen: ${String(reason)}`); return []; }
    connectionRemember(c, /** @type {any} */ (r), w);
    return [{ app_id: r.app_id, ref: r.ref, state: w.payload.state, workshopUntil: w.msgUntil }];
  });
}

/** How many numbers a wish_mark_workshop command carries (the gateway accepts at most that many) */
const MARKS_PER_COMMAND = 20;

/**
  * Set the "entered by the workshop" mark in the gateway again: the gateway stores it itself, and so does the app (wishes.entered_by_workshop). After the
  * rebuild it is missing in the gateway until this command sets it. An older gateway does not know the command ('Unbekannter Befehl'): it never had a mark,
  * the app silently skips that. Any other error goes in the report.
 * @param {WishContext} c
 * @param {Transferred[]} transfer
 * @param {Record<string, any>} b report
 * @returns {Promise<void>}
 */
async function marksSend(c, transfer, b) {
  const marked = c.db.prepare('SELECT entered_by_workshop AS m FROM wishes WHERE id = ?');
  const refs = transfer.filter((u) => Number(marked.get(u.app_id)?.m) === 1).map((u) => u.ref);
  const gateway = /** @type {NonNullable<ReturnType<typeof c['gateway']>>} */ (c['gateway']());
  try {
    for (let i = 0; i < refs.length; i += MARKS_PER_COMMAND) await gateway.connection.commands.wishMarkWorkshop(refs.slice(i, i + MARKS_PER_COMMAND));
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    if (!/Unbekannter Befehl/.test(text)) b['deviations'].push(`Vermerk „von der Werkstatt eingetragen“ nicht gesetzt: ${text}`);
  }
}

/**
  * Transfer wishes with their history.
 * @param {WishContext} c
 * @param {{ list: Array<{ payload: Record<string, any>, msgUntil: number }>, skipped: number }} wishes
 * @param {Record<string, any>} b report
 * @returns {Promise<{ transferred: Transferred[], total: number, messages: number, skipped: number }>}
 */
export async function wishesTransfer(c, wishes, b) {
  /** @type {Transferred[]} */
  const transfer = [];
  const packages = pieces(wishes.list, WISHES_PER_PACKAGE);
  for (const pkg of packages) transfer.push(...await packageSend(c, /** @type {any} */ (pkg), b));
  await marksSend(c, transfer, b);
  const messages = wishes.list.filter((w) => transfer.some((u) => u.app_id === w.payload.app_id)).reduce((s, w) => s + w.payload.messages.length, 0);
  return { transferred: transfer, total: wishes.list.length, messages, skipped: wishes.skipped };
}

