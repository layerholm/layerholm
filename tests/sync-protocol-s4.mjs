// Package S4 (the command names): the flows that send a command. Every step compares an effect on the
// OTHER side, so a command that is renamed on one side only shows up as a missing effect:
//  - account_create_invitation, account_extend, account_permanent, account_block, account_release, account_delete, emergency_lock (flows of tests/sync-protocol-s2.mjs);
//  - settings_set, features_set (flows of tests/sync-protocol-s3.mjs), offer_set, catalog_set and wish_delete (a wish of the guest, deleted in the app);
//  - sessions_end and invitation_block straight at the internal port, in every protocol the gateway speaks (9 with the German name, 10 and 11 with the English one):
//    the name of the other protocol (a mixed dialect) is no command.
// The event kinds are English since the English database (schema 6); the round checks that they arrive in the app (account_created, wish_new and so on).
import { commandToWire9, keysToWire9, pathToWire9 } from '../layerholm/shared/sync-names.js';
import { signedHeaders } from '../layerholm/gateway/lib/signature.js';
import { protocolOfRoot } from './sync-protocol-helpers.mjs';
import { accountRound } from './sync-protocol-s2.mjs';
import { bodyIn, keyOf, s3Round } from './sync-protocol-s3.mjs';
import { appWish, inviteGuest } from './sync-protocol-scenario.mjs';
import { wishRound } from './sync-protocol-wish.mjs';

const OK_STATUS = 200;
const BAD_REQUEST = 400;
const HASH = 'ab'.repeat(32);

/** The commands the app sends in one round (the names inside the programs and on the wire of protocol 10). */
export const APP_COMMANDS = ['account_create_invitation', 'account_extend', 'account_permanent', 'account_block', 'account_release', 'account_delete', 'emergency_lock',
  'settings_set', 'features_set', 'offer_set', 'catalog_set', 'wish_delete'];

/**
 * Signed command to the internal port with the names of one protocol; `name` is the internal command name, the helper writes it the way the protocol does,
 * or as given when `raw` is set (to send the name of another protocol).
 * @param {any} h
 * @param {9|10|11} dialect
 * @param {string} id command id
 * @param {string} name command name
 * @param {Record<string, unknown>} [fields] the fields of the command (internal names)
 * @param {boolean} [raw] send `name` unchanged
 * @returns {Promise<{ status: number, text: string }>}
 */
function directCommand(h, dialect, id, name, fields = {}, raw = false) {
  const wireName = dialect === 9 && !raw ? commandToWire9(name) ?? name : name;
  const { kind, ...rest } = /** @type {any} */ (bodyIn(dialect, { command_id: id, kind: name, ...fields }));
  const sent = dialect === 9 ? { ...rest, [Object.keys(keysToWire9({ kind: 1 }))[0]]: wireName } : { ...rest, kind: raw ? name : kind };
  return directRequestRaw(h, dialect, sent);
}

/**
 * The same command as a request body that is already in the form of the protocol.
 * @param {any} h
 * @param {9|10|11} dialect
 * @param {Record<string, unknown>} body
 * @returns {Promise<{ status: number, text: string }>}
 */
async function directRequestRaw(h, dialect, body) {
  const path = dialect === 9 ? pathToWire9('/sync/command') : '/sync/command';
  const text = JSON.stringify(body);
  const head = signedHeaders(keyOf(h), { httpMethod: 'POST', path, payload: text, dialect });
  const r = await fetch(`http://127.0.0.1:${h.ports.internalPort}${path}`, { method: 'POST', headers: head, body: text });
  return { status: r.status, text: await r.text() };
}

/**
 * Commands straight at the gateway: the name of the protocol works, the name of another protocol is a mixed dialect and no command.
 * Protocol 9 takes the German name only; 10 and 11 take the English one only. A gateway speaks only the protocols up to its own.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @returns {Promise<void>}
 */
export async function nameFlow(h, ok, tag) {
  /** A command id that is unique per run. */
  const id = (/** @type {string} */ x) => `s4-${tag}-${x}-${Math.random().toString(16).slice(2, 10)}`;
  const speaks = protocolOfRoot(h.gatewayRoot);
  for (const dialect of /** @type {Array<9|10|11>} */ ([9, 10, 11]).filter((d) => d <= speaks)) {
    const own = await directCommand(h, dialect, id(`a${dialect}`), 'invitation_block', { token_hash: HASH });
    ok(own.status === OK_STATUS, `${tag} names: protocol ${dialect} takes its own name (${own.status} ${own.text.slice(0, 60)})`);
    const ended = await directCommand(h, dialect, id(`b${dialect}`), 'sessions_end', { ext_id: 987654 });
    ok(ended.status === OK_STATUS && /"(sessions|sitzungen)":0/.test(ended.text), `${tag} names: sessions_end in protocol ${dialect} (${ended.text.slice(0, 60)})`);
  }
  const mixed9 = await directCommand(h, 9, id('m9'), 'invitation_block', { token_hash: HASH }, true);
  ok(mixed9.status === BAD_REQUEST, `${tag} names: an English name in protocol 9 is no command (${mixed9.status})`);
  if (speaks >= 10) {
    const mixed10 = await directCommand(h, 10, id('m10'), commandToWire9('invitation_block') ?? '', { token_hash: HASH }, true);
    ok(mixed10.status === BAD_REQUEST, `${tag} names: a German name in protocol 10 is no command (${mixed10.status})`);
  }
}

/**
 * A wish of a guest is deleted in the app: the command wish_delete takes it out of the gateway too.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @returns {Promise<void>}
 */
export async function wishDeleteFlow(h, ok, tag) {
  const guest = await inviteGuest(h, `Loesch${tag}`);
  const title = `Dose ${tag}`;
  const wish = await wishRound(h, ok, guest, title);
  ok((await h.call('DELETE', `wishes/${wish.id}`)).status === OK_STATUS, `${tag} wish_delete: deleted in the app`);
  ok(await h.until(async () => !(await appWish(h, title))), `${tag} wish_delete: gone in the app`);
  /** @returns {Promise<number>} status of the wish at the gateway */
  const asked = async () => (await h.guest('GET', `/api/wishes/${wish.ref}`, undefined, guest.cookie)).status;
  ok(await h.until(async () => (await asked()) === 404), `${tag} wish_delete: gone in the gateway (the command arrived)`);
}

/**
 * One round: settings and features, accounts, a wish that is deleted again, and the names straight at the gateway.
 * @param {any} h connected harness
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @param {number} [n] number of the round
 * @returns {Promise<void>}
 */
export async function s4Round(h, ok, tag, n = 0) {
  await s3Round(h, ok, tag, n);
  await accountRound(h, ok, tag);
  await wishDeleteFlow(h, ok, tag);
  await nameFlow(h, ok, tag);
}
