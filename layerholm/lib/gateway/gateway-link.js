// Link of the app to the guest gateway (feature "guest_gateway", default off): take over gateway events, store account capsules encrypted
// (E7) and send commands of the app (block, release, extend, delete, invitation) to the gateway.
// Entry: createGatewayLink({ dir, client }) → { handleEvent, commands, capsuleFor, accounts }. Network and interval: lib/gateway/gateway-client.js.
// The capsules live in gateway-capsules.json (mode 600), the key in gateway-capsule.key; without the key they are worthless.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { SECRET_FORM } from '../../shared/totp.js';
import { keysFromWire9 } from '../../shared/sync-names.js';
import { oldNamesOf } from './gateway-legacy.js';
import { foreignText, capsuleDecrypt, capsuleEncrypt } from './gateway-client.js';
import { plural } from '../util/util.js';

const FILE_MODE = 0o600;
const KEY_BYTES = 32;
/** Old (German) names of the capsule field in files written before p2 (from the alias table). */
const OLD_CAPSULE_FIELDS = oldNamesOf('field', 'capsule');
const TOKEN_BYTES = 32;
/** Maximum number of accounts in the capsule file (the file is written whole at every change, it must not grow without limit). */
const CAPSULE_ACCOUNTS_MAX = 5000;
const NAME_MAX = 60;
/** How many unreadable capsule files (gateway-capsules.json.broken-…) are kept */
const BROKEN_KEEP = 3;
const CODES_MAX = 32;
const ID_FORM = /^[0-9a-f]{16}$/;
const HASH_FORM = /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/;
const STATUS_KINDS = ['active', 'blocked'];
const INT_MAX = 4102444800;
/** Gateway events about wishes (protocol 2 and 3) */
const WISH_KINDS = new Set(['wish_new', 'wish_changed', 'wish_withdrawn', 'message_new', 'appointment_guest']);
/** Gateway events about files (since protocol 3) */
const FILE_KINDS = new Set(['file_ready', 'file_virus']);

/** The account from the gateway has an unusable form (or no longer fits into the capsule file): it is reported and skipped, never repeated. */
export class AccountInvalid extends Error {}

/** Reduce an event about a wish to known fields. */
const wishEvent = (/** @type {{ kind: string, payload: any }} */ e) => {
  const n = e.payload;
  /** Integer or null. */
  const number = (/** @type {unknown} */ v) => (Number.isSafeInteger(v) ? /** @type {number} */ (v) : null);
  return { kind: e.kind, ref: typeof n.ref === 'string' ? n.ref : '', extId: number(n.ext_id), rev: number(n.rev), messageId: number(n.message_row_id) };
};

/**
 * Invitation with an existing token hash (rebuild, M7).
 * @typedef {{ tokenHash: string, name: string, extId: number, validUntil: number, accountExpiresAt?: number|null,
 *   permanent?: boolean, accountDays?: number|null }} InvitationWithHash
 */

/**
 * Check an account from the gateway for known fields and forms (everything from there counts as untrusted).
 * @param {any} k
 * @returns {{ account_id: string, ext_id: number|null, name: string, secret: Record<string, unknown> }}
 * @throws {AccountInvalid} on an unknown shape
 */
export function checkCapsuleAccount(k) {
  try { return checkCapsuleAccountRaw(k); } catch (e) { throw e instanceof AccountInvalid ? e : new AccountInvalid(e instanceof Error ? e.message : String(e)); }
}

/**
 * Like checkCapsuleAccount, but throws ordinary errors.
 * @param {any} k
 * @returns {{ account_id: string, ext_id: number|null, name: string, secret: Record<string, unknown> }}
 */
function checkCapsuleAccountRaw(k) {
  /** Whole number in the allowed range (or null). */
  const whole = (/** @type {unknown} */ v) => v === null || (Number.isSafeInteger(v) && /** @type {number} */ (v) >= 0 && /** @type {number} */ (v) <= INT_MAX);
  /** Only 0 or 1. */
  const bit = (/** @type {unknown} */ v) => v === 0 || v === 1;
  if (!k || typeof k !== 'object' || typeof k.account_id !== 'string' || !ID_FORM.test(k.account_id)) throw new Error('Konto des Gast-Zugangs ungültig (account_id)');
  // Name like any foreign text: without control and bidi characters (a2bd2-6); shown later only as a text node
  const name = typeof k.name === 'string' ? foreignText(k.name) : '';
  if (!whole(k.ext_id) || !name || k.name.length > NAME_MAX) throw new Error('Konto des Gast-Zugangs ungültig (ext_id/name)');
  if (typeof k.pass_hash !== 'string' || !HASH_FORM.test(k.pass_hash) || !bit(k.password_strong) || !bit(k.permanent))
    throw new Error('Konto des Gast-Zugangs ungültig (Passwort)');
  if (k.totp_secret !== null && (typeof k.totp_secret !== 'string' || !SECRET_FORM.test(k.totp_secret))) throw new Error('Konto des Gast-Zugangs ungültig (Geheimnis)');
  if (!whole(k.totp_last) || !whole(k.expires_at) || !STATUS_KINDS.includes(k.status)) throw new Error('Konto des Gast-Zugangs ungültig (Status)');
  let codes;
  try { codes = JSON.parse(String(k.recovery_hashes)); } catch { codes = null; }
  /** Hash of a recovery code: 64 hex characters. */
  const codeOk = (/** @type {unknown} */ c) => typeof c === 'string' && /^[0-9a-f]{64}$/.test(c);
  if (!Array.isArray(codes) || codes.length > CODES_MAX || !codes.every(codeOk)) throw new Error('Konto des Gast-Zugangs ungültig (Ersatzcodes)');
  const { account_id: id, ext_id: extId, ...secret } = k;
  return { account_id: id, ext_id: extId, name, secret: { pass_hash: secret.pass_hash, password_strong: secret.password_strong, totp_secret: secret.totp_secret,
    totp_last: secret.totp_last, recovery_hashes: secret.recovery_hashes, status: secret.status, expires_at: secret.expires_at, permanent: secret.permanent } };
}

/**
 * Read the capsule key or create it (once); an existing file is never overwritten.
 * @param {string} file
 * @returns {Buffer}
 */
export function capsuleKey(file) {
  if (fs.existsSync(file)) {
    const k = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex');
    if (k.length !== KEY_BYTES) throw new Error('Kapsel-Schlüssel hat nicht 32 Bytes');
    return k;
  }
  const k = crypto.randomBytes(KEY_BYTES);
  fs.writeFileSync(file, k.toString('hex'), { mode: FILE_MODE, flag: 'wx' });
  return k;
}

/**
 * Read the capsule file. If it is missing, the list is empty; if it is unreadable or not a list, it is put aside (not deleted), a message is logged and
 * the list starts empty (the reconciliation fetches the accounts from the gateway again). At most three put-aside files remain.
 * @param {string} file
 * @param {(m: string) => void} log
 * @returns {Record<string, { ext_id: number, name: string, capsule: string }>}
 */
function loadCapsules(file, log) {
  if (!fs.existsSync(file)) return {};
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (j && typeof j === 'object' && !Array.isArray(j)) return j;
    throw new Error('keine Liste');
  } catch (e) {
    const aside = `${file}.broken-${Date.now()}`;
    fs.renameSync(file, aside);
    for (const old of fs.readdirSync(path.dirname(file)).filter((n) => n.startsWith(`${path.basename(file)}.broken-`)).sort().slice(0, -BROKEN_KEEP)) {
      fs.rmSync(path.join(path.dirname(file), old), { force: true });
    }
    const reason = foreignText(e instanceof Error ? e.message : e);
    log(`Gast-Zugang: die Kapseldatei war unlesbar (${reason}) und liegt jetzt als ${path.basename(aside)} daneben; die Konten kommen aus dem Gast-Zugang neu`);
    return {};
  }
}

/**
 * Write a file atomically: first a side file, force it to disk (fsync), then rename it – a power cut never leaves half a file.
 * @param {string} file
 * @param {string} content
 * @returns {void}
 */
function writeAtomar(file, content) {
  const fd = fs.openSync(`${file}.tmp`, 'w', FILE_MODE);
  try {
    fs.writeSync(fd, content);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  fs.renameSync(`${file}.tmp`, file);
}

/**
 * Commands of the app to the gateway that only send one command (block invitation, block account, release, extend, permanent, reset access).
 * The reset link (switch guest_gateway_reset) sends only the hash of the token; an older gateway answers "unknown command".
 * @param {(kind: string, fields: object) => Promise<any>} command
 * @returns {any}
 */
function simpleCommands(command) {
  return {
    blockInvitation: (/** @type {string} */ tokenHash) => command('invitation_block', { token_hash: tokenHash }),
    block: (/** @type {number} */ extId) => command('account_block', { ext_id: extId }),
    release: (/** @type {number} */ extId) => command('account_release', { ext_id: extId }),
    extend: (/** @type {number} */ extId, /** @type {number|null} */ until) => command('account_extend', { ext_id: extId, expires_at: until }),
    permanent: (/** @type {number} */ extId, /** @type {boolean} */ on) => command('account_permanent', { ext_id: extId, permanent: on }),
    accessResetCreate: (/** @type {{ extId: number, tokenHash: string, validUntil: number, createdBy: string }} */ { extId, tokenHash, validUntil, createdBy }) =>
      command('access_reset_create', { ext_id: extId, token_hash: tokenHash, until: validUntil, created_by: createdBy }),
    accessResetRevoke: (/** @type {number} */ extId) => command('access_reset_revoke', { ext_id: extId }),
    sessionsEnd: (/** @type {number} */ extId) => command('sessions_end', { ext_id: extId }),
    accessResetSet: (/** @type {boolean} */ enabled) => command('access_reset_set', { enabled }),
    /** Wish for a guest (switch guest_gateway_wish_for): the gateway creates it as a wish of the guest account and answers with the number. */
    wishForGuest: (/** @type {{ extId: number, requestId: string, createdBy: string, imageIds: string[], title: string, link: string|null, material: string|null,
      quantity: number, note: string|null, purpose: string|null, wanted_by: string|null, colors: Array<{ name: string, hex: string|null }> }} */ o) => command('wish_for_guest',
      { ext_id: o.extId, request_id: o.requestId, created_by: o.createdBy, image_ids: o.imageIds, title: o.title, link: o.link, material: o.material,
        quantity: o.quantity, note: o.note, purpose: o.purpose, wanted_by: o.wanted_by, colors: o.colors }),
    /** Mark wishes as entered by the workshop again (after a rebuild of the gateway); an older gateway answers "Unbekannter Befehl". */
    wishMarkWorkshop: (/** @type {string[]} */ refs) => command('wish_mark_workshop', { refs }),
  };
}

/**
 * Self-deleted or expired (the app checks the expiry itself): first the app data (name from capsule or event), then the capsule; if that fails, it comes again.
 * @param {{ ext_id?: unknown, self?: unknown, expired?: unknown, name?: unknown, counters?: unknown }} n
 * @param {{ nameFor: (extId: number) => string|null, atSelfDelete?: (g: any) => unknown, removeAccount: (extId: number) => void, log: (m: string) => void }} own
 * @returns {boolean} true = the app does not accept the report: the guest entry stays, otherwise a taken-over gateway empties the guest list
 */
function deletedEvent(n, { nameFor, atSelfDelete, removeAccount, log }) {
  const extId = /** @type {number} */ (n.ext_id);
  const name = nameFor(extId) || (typeof n.name === 'string' && n.name ? n.name : null);
  const kind = n.self === true ? 'self' : n.expired === true ? 'expired' : null;
  let result;
  if (kind && atSelfDelete && name) result = atSelfDelete({ extId, name, kind, counters: n.counters });
  else if (kind && atSelfDelete) log(`Gast-Zugang: Konto ${extId} im Gast-Zugang gelöscht, aber keine Kapsel mit Namen. Daten in der App nicht angefasst`);
  removeAccount(extId);
  return result === 'skipped';
}

/**
 * Connection to the gateway.
 * @param {{ dir: string, client: ReturnType<typeof import('./gateway-client.js').createGatewayClient>, keyFile?: string,
 *   onSelfDelete?: (g: import('./gateway-guest-delete.js').GuestDeletion) => unknown,
 *   onAccount?: (e: { kind: string, extId: number|null, accountId: string|null, fromGateway: boolean, expiresAt?: number|null }) => void,
 *   onWish?: (e: { kind: string, ref: string, extId: number|null, rev: number|null, messageId: number|null }) => Promise<void>,
 *   onFile?: (e: { kind: string, payload: any, seq: number, generated_at?: number, account_id?: string|null }) => void,
 *   wishReconcile?: () => Promise<void>, log?: (m: string) => void }} opt keyFile: location of the capsule key
 *   (default gateway-capsule.key in the data folder; can be kept apart from the capsules, a2bd2-5); onSelfDelete: a guest deleted their account in the gateway
 *   (the app cleans up its part, c2d2-01; if it throws, the event is repeated later); onAccount: an account was created, changed or deleted
 *   (guest management of the app, lib/gateway/gateway-guests.js); onWish: a wish or message changed (lib/gateway/gateway-wishes.js; if it throws,
 *   the event comes again); wishReconcile: runs after the capsule reconciliation and reconciles the wishes; log: messages about skipped accounts
 * @returns {{ handleEvent: ((e: ReturnType<typeof import('./gateway-client.js').checkEvent>) => Promise<void|'skipped'>) & { afterPage: () => void },
 *   client: ReturnType<typeof import('./gateway-client.js').createGatewayClient>, reconcile: () => Promise<void>,
 *   accounts: () => Array<{ account_id: string, ext_id: number, name: string }>, capsuleFor: (accountId: string) => any,
 *   commands: { invitation: (o: { name: string, extId: number, validUntil: number, accountExpiresAt?: number|null, permanent?: boolean,
 *     accountDays?: number|null, replace?: boolean }) => Promise<{ token: string }>,
 *     block: (extId: number) => Promise<any>, release: (extId: number) => Promise<any>, extend: (extId: number, until: number|null) => Promise<any>,
 *     permanent: (extId: number, on: boolean) => Promise<any>,
 *     invitationWithHash: (o: InvitationWithHash) => Promise<any>, blockInvitation: (tokenHash: string) => Promise<any>,
 *     accessResetCreate: (o: { extId: number, tokenHash: string, validUntil: number, createdBy: string }) => Promise<any>,
 *     accessResetRevoke: (extId: number) => Promise<any>, sessionsEnd: (extId: number) => Promise<any>, accessResetSet: (enabled: boolean) => Promise<any>,
 *     wishForGuest: (o: { extId: number, requestId: string, createdBy: string, imageIds: string[], title: string, link: string|null, material: string|null,
 *       quantity: number, note: string|null, purpose: string|null, wanted_by: string|null, colors: Array<{ name: string, hex: string|null }> }) => Promise<any>,
 *     wishMarkWorkshop: (refs: string[]) => Promise<any>,
 *     purge: (extId: number) => Promise<any> } }}
 */
export function createGatewayLink({ log = () => {}, dir, client, keyFile, onSelfDelete: atSelfDelete, onAccount: atAccount, onWish: atWish,
  onFile: atFile, wishReconcile: wishSync }) {
  /** @type {Buffer|null} */
  let linkKey = null;
  /** Key of the capsules; created at first use (with the feature off the folder stays untouched). */
  const key = () => { linkKey ??= capsuleKey(keyFile || path.join(dir, 'gateway-capsule.key')); return linkKey; };
  const file = path.join(dir, 'gateway-capsules.json');
  /** @type {Record<string, { ext_id: number, name: string, capsule: string }>|null} */
  let cache = null;
  let dirty = false;
  /** Capsules (read once, then in memory); an unreadable file is put aside (bt3d3-06), the reconciliation fetches the accounts again. */
  const read = () => { cache ??= loadCapsules(file, log); return /** @type {NonNullable<typeof cache>} */ (cache); };
  /** Write pending changes atomically (side file with fsync, then rename); events only once per page. */
  const save = () => {
    if (!dirty || !cache) return;
    writeAtomar(file, JSON.stringify(cache));
    dirty = false;
  };
  /** Reserve a change; it is written after the page (afterPage) or at the latest in the next run of the event loop. */
  const remember = () => {
    if (dirty) return;
    dirty = true;
    setImmediate(save);
  };
  /** Store a checked account encrypted (new or replacing). */
  const put = (/** @type {ReturnType<typeof checkCapsuleAccount>} */ k) => {
    const all = read();
    if (!all[k.account_id] && Object.keys(all).length >= CAPSULE_ACCOUNTS_MAX) throw new AccountInvalid('Zu viele Konten in der Kapseldatei');
    // the capsule is written with English names; capsuleFor reads the German form of older files, too (the rollback writes it back for an older app)
    all[k.account_id] = { ext_id: /** @type {number} */ (k.ext_id), name: k.name, capsule: capsuleEncrypt(/** @type {any} */ (k.secret), key()) };
  };
  /** Fetch the capsule of an account from the gateway and store it encrypted. */
  const adopt = async (/** @type {string} */ accountId) => {
    const [raw] = await client.capsule(accountId);
    if (!raw) { delete read()[accountId]; remember(); return; }
    put(checkCapsuleAccount(raw));
    remember();
  };
  /** Store one account from the reconciliation; an unusable one is reported and skipped. Returns the account id or null. */
  const putSync = (/** @type {unknown} */ z) => {
    try {
      const k = checkCapsuleAccount(z);
      put(k);
      return k.account_id;
    } catch (e) {
      if (!(e instanceof AccountInvalid)) throw e;
      log(`Gast-Zugang: Konto beim Abgleich übersprungen (${foreignText(e.message)})`);
      return null;
    }
  };
  /**
   * Reconcile all capsules with the gateway (at start and when the gateway has another database, bt2d2-04): what the gateway reports is stored anew.
   * Nothing is deleted (a3bd3-2): the capsule is often the only copy, and a new or empty gateway looks the same as one that lost all accounts.
   * Deleted accounts are cleaned up by the event account_deleted. If only the app still knows accounts, a message goes to the log.
   * An unusable account is reported and skipped.
   */
  const sync = async () => {
    const raw = await client.capsule();
    const all = read();
    const known = new Set(raw.map(putSync));
    const onlyApp = Object.keys(all).filter((id) => !known.has(id)).length;
    if (onlyApp) log(`Gast-Zugang: ${onlyApp} ${plural(onlyApp, 'Konto', 'Konten')} kennt nur noch die App (Gast-Zugang neu oder leer?). `
      + plural(onlyApp, 'Seine Kapsel bleibt erhalten', 'Ihre Kapseln bleiben erhalten'));
    dirty = true;
    save();
    if (wishSync) await wishSync();
  };
  /** Remove an account (by number in the app). */
  const removeAccount = (/** @type {number} */ extId) => {
    const all = read();
    for (const [id, v] of Object.entries(all)) if (v.ext_id === extId) delete all[id];
    dirty = true;
    save();
  };
  /** Name of the account with this number from the capsule file (null if there is no capsule). */
  const nameFor = (/** @type {number} */ extId) => Object.values(read()).find((v) => v.ext_id === extId)?.name ?? null;
  /** Send a command to the gateway. */
  const command = (/** @type {string} */ kind, /** @type {object} */ fields) => client.runCommand(kind, fields);
  /** f2d2-1: an unusable account does not stop later events – report, remove an older capsule for it, skip. */
  const skip = (/** @type {{ seq: number, kind: string, account_id?: unknown }} */ e, /** @type {AccountInvalid} */ err) => {
    if (typeof e.account_id === 'string' && read()[e.account_id]) { delete read()[e.account_id]; remember(); }
    log(`Gast-Zugang: Ereignis ${e.seq} (${e.kind}) übersprungen: ${foreignText(err.message)}`);
    return /** @type {'skipped'} */ ('skipped');
  };
  /** Apply an event by kind. */
  const apply = async (/** @type {{ kind: string, account_id?: string|null, payload: any, seq: number, generated_at?: number }} */ e) => {
    if (e.kind === 'account_created' || e.kind === 'account_changed') {
      if (typeof e.account_id === 'string') await adopt(e.account_id);
    }
    const kept = e.kind === 'account_deleted' && Number.isSafeInteger(e.payload.ext_id) ? deletedEvent(e.payload, { nameFor, atSelfDelete, removeAccount, log }) : false;
    if (atWish && WISH_KINDS.has(e.kind)) await atWish(wishEvent(e));
    if (atFile && FILE_KINDS.has(e.kind)) atFile({ kind: e.kind, payload: e.payload, seq: e.seq, generated_at: e.generated_at, account_id: e.account_id });
    if (atAccount && e.kind.startsWith('account_')) {
      const extId = Number.isSafeInteger(e.payload.ext_id) ? /** @type {number} */ (e.payload.ext_id) : null;
      const fromGateway = !kept && (e.payload.self === true || e.payload.expired === true);
      atAccount({ kind: e.kind, extId, accountId: typeof e.account_id === 'string' ? e.account_id : null, fromGateway,
        expiresAt: Number.isSafeInteger(e.payload.expires_at) ? /** @type {number} */ (e.payload.expires_at) : null });
    }
  };
  /** Process a gateway event; unknown kinds are passed over (other stages). Writing the file follows with "afterPage". */
  const handleEvent = Object.assign(async (/** @type {Parameters<ReturnType<typeof createGatewayLink>['handleEvent']>[0]} */ e) => {
    try {
      await apply(e);
    } catch (err) {
      if (!(err instanceof AccountInvalid)) throw err;
      return skip(e, err);
    }
    return undefined;
  }, { afterPage: save });
  return {
    handleEvent, client, reconcile: sync,
    accounts: () => Object.entries(read()).map(([accountId, v]) => ({ account_id: accountId, ext_id: v.ext_id, name: v.name })),
    /** Decrypted content of the capsule (hash, TOTP secret …); meant only for the login check of the app. */
    capsuleFor(accountId) {
      const v = read()[accountId];
      if (!v) throw new Error('Kein solches Konto');
      const field = /** @type {Record<string, any>} */ (v);
      return keysFromWire9(capsuleDecrypt(v.capsule ?? field[OLD_CAPSULE_FIELDS.find((n) => field[n] !== undefined) ?? ''], key()));
    },
    commands: {
      /** Invitation: only the hash of the link goes to the gateway, the link itself stays with the app. */
      async invitation({ name, extId, validUntil, accountExpiresAt = null, permanent = false, accountDays = null, replace = false }) {
        const token = crypto.randomBytes(TOKEN_BYTES).toString('base64url');
        await command('account_create_invitation', { token_hash: crypto.createHash('sha256').update(token).digest('hex'), name, ext_id: extId,
          valid_until: validUntil, account_expires_at: accountExpiresAt, permanent, ...(accountDays ? { account_days: accountDays } : {}),
          ...(replace ? { replace: true } : {}) });
        return { token };
      },
      /** Take over an invitation of the old app (M6): the link stays valid because the gateway gets the same hash. */
      invitationWithHash: ({ tokenHash, name, extId, validUntil: until, accountExpiresAt: expires = null, permanent = false, accountDays: days = null }) =>
        command('account_create_invitation',
          { token_hash: tokenHash, name, ext_id: extId, valid_until: until, account_expires_at: expires, permanent, ...(days ? { account_days: days } : {}) }),
      ...simpleCommands(command),
      /** Delete: first the gateway, then the local capsule – if the gateway fails, everything stays unchanged. */
      async purge(extId) {
        const r = await command('account_delete', { ext_id: extId });
        removeAccount(extId);
        return r;
      },
    },
  };
}
