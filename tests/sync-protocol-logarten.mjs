// Package logarten (the kinds of the deletion log are English in the app, the log words and hint keys are English in the gateway; the wire stays):
// the flow that ends in the deletion log of the app. A guest deletes the account in the gateway (the event carries `self`, the app writes its log line) and the
// owner deletes a second guest in the app (the command purge goes out, the app writes its log line). Every step compares an effect on the OTHER side:
// the guest is gone in the app, the log line of the right kind is in the list of the deletion log (answer of the API), and the next round still works.
// The new app writes `self` / `admin`, the app before the English values wrote the German word for `self`; a pair counts as green when the line of its own app is there.
import { isGermanState } from './sync-protocol-helpers.mjs';
import { oldKind } from './legacy/sync-names-p2.mjs';
import { inviteGuest } from './sync-protocol-scenario.mjs';
import { s4Round } from './sync-protocol-s4.mjs';

const OK_STATUS = 200;
const PASSWORD = 'Lila-Pinguin-Tanzt-77!';
/** Kinds of the deletion log that only one side writes (the other side's word for the same thing) */
const ENGLISH = ['admin_account', 'self', 'expired', 'list', 'orphaned', 'app_guests', 'old_wishes'];
/** The same kinds as the state before the English values wrote them (`admin` is the same in both). */
const GERMAN = ENGLISH.map((k) => oldKind(k));

/**
 * The kinds of the lines in the deletion log of the app.
 * @param {any} h
 * @returns {Promise<string[]>}
 */
const kinds = async (h) => ((await h.call('GET', 'gateway/deletion-log?alle=1')).body.entries || []).map((/** @type {any} */ e) => String(e.kind));

/**
 * A guest deletes the own account in the gateway, the owner deletes another guest in the app: both lines stand in the deletion log of the app.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @param {boolean} [pairOnly] check that the app writes only its own words (not after a change of the app on the same database)
 * @returns {Promise<void>}
 */
export async function deletionFlow(h, ok, tag, pairOnly = true) {
  const selfKind = oldKind('self', isGermanState(h.appRoot));
  const before = (await kinds(h)).filter((k) => k === selfKind).length;
  const guest = await inviteGuest(h, `Selbst${tag}`);
  ok(guest.status === OK_STATUS, `${tag} deletion log: the guest redeems the link`);
  ok(await h.until(async () => ((await h.call('GET', 'gateway/guests')).body.guests || []).some((/** @type {any} */ g) => g.name === `Selbst${tag}` && g.state === 'active')),
    `${tag} deletion log: the account of the guest arrives in the app`);
  const deleted = await h.guest('POST', '/api/auth/delete-account', { password: PASSWORD }, guest.cookie);
  ok(deleted.status === OK_STATUS, `${tag} deletion log: the guest deletes the account in the gateway`);
  ok(await h.until(async () => !((await h.call('GET', 'gateway/guests')).body.guests || []).some((/** @type {any} */ g) => g.name === `Selbst${tag}`)),
    `${tag} deletion log: the guest is gone in the app (event with self)`);
  // the app takes only three self deletions per hour (the rest waits): the line is checked in the first round of a pair, which comes before the other flows
  if (pairOnly) ok(await h.until(async () => (await kinds(h)).filter((k) => k === selfKind).length > before), `${tag} deletion log: one line of the kind ${selfKind}`);
  const admin = await inviteGuest(h, `Admin${tag}`);
  ok((await h.call('DELETE', `gateway/guests/${admin.id}`)).status === OK_STATUS, `${tag} deletion log: the owner deletes a guest in the app`);
  ok(await h.until(async () => (await kinds(h)).includes('admin')), `${tag} deletion log: a line of the kind admin`);
  const foreign = (await kinds(h)).filter((k) => (selfKind === 'self' ? GERMAN : ENGLISH).includes(k));
  if (pairOnly) ok(foreign.length === 0, `${tag} deletion log: the app writes only its own words (${foreign.join(', ')})`);
}

/**
 * One round: everything of S4, then the deletion log.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @param {number} [n]
 * @returns {Promise<void>}
 */
export async function logartenRound(h, ok, tag, n = 0) {
  if (n === 0) await deletionFlow(h, ok, tag, true);
  await s4Round(h, ok, tag, n);
  if (n > 0) await deletionFlow(h, ok, tag, false);
}
