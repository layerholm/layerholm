// Passkeys (WebAuthn) next to the password: add, name, delete (/api/auth/passkeys) and sign in (/api/auth/passkey/…).
// The password always stays. Only public keys are stored. The checks themselves are in lib/auth/webauthn.js.
// - A challenge works once, for two minutes, for one purpose, one address and (when adding) one session.
// - The address is the one the browser names (Origin), it must be the one the request came to; https or localhost, never an IP address.
// - Signing in counts like a sign-in with password: same throttle, same rule from outside (only accounts with two-factor sign-in),
//   same session. A passkey needs PIN or fingerprint on the device, so it stands for password and code.
import crypto from 'node:crypto';
import { isIP } from 'node:net';
import { monoMs } from '../util/clock.js';
import { tableExists } from '../util/util.js';
import { requireObjectBody } from '../http/routes-helper.js';
import { verifyRegistration, verifyAssertion, clientDataOf, PasskeyError, ALG_ES256, ALG_RS256 } from './webauthn.js';

const CHALLENGE_BYTES = 32;
const CHALLENGE_MS = 2 * 60000;
const MAX_CHALLENGES = 500;
const MAX_CHALLENGES_PER_ADDRESS = 10;
const MAX_PASSKEYS = 10;
const MAX_NAME = 40;
export const PASSKEY_REFUSED = 'Dieser Passkey passt nicht. Melde dich mit Name und Passwort an.';
const NEEDS_HTTPS = 'Passkeys gehen nur über HTTPS oder auf diesem Rechner (localhost). So verlangt es der Browser.';
const NEEDS_NAME = 'Passkeys gehen nur über eine Adresse mit Namen, nicht über eine IP-Adresse. So verlangt es der Browser.';

/** Create the table. @param {import('../core/types.js').Db} db @returns {void} */
export function ensurePasskeyTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS passkeys (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, credential_id TEXT NOT NULL UNIQUE, public_key TEXT NOT NULL,
    alg INTEGER NOT NULL, sign_count INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL, rp_id TEXT NOT NULL,
    created_at TEXT NOT NULL, last_used TEXT, pass_mark TEXT NOT NULL)`);
}

/**
 * End what signs in beside the password: passkeys and connected assistants (deleted, new password by an admin, two-factor reset).
 * @param {import('../core/types.js').Db} db
 * @param {number} userId
 */
export function accessRemove(db, userId) {
  db.prepare('DELETE FROM passkeys WHERE user_id = ?').run(userId);
  if (tableExists(db, 'auth_assistant_grants')) db.prepare('DELETE FROM auth_assistant_grants WHERE user_id = ?').run(userId);
}
/** The same for every account, with two-factor off (emergency on the command line). @param {import('../core/types.js').Db} db */
export function secondFactorsClear(db) {
  db.exec('UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_last = NULL, recovery = NULL; UPDATE sessions SET mfa = 0; DELETE FROM passkeys');
  if (tableExists(db, 'auth_assistant_grants')) db.exec('DELETE FROM auth_assistant_grants');
}

/** Which password a passkey was added under: a version without passkeys can set a new password and leaves the rows. @param {string} pass stored hash */
const passMark = (pass) => crypto.createHash('sha256').update(pass).digest('base64url');

/** Store the own new password; the passkeys that were valid stay valid. @param {import('../core/types.js').Db} db @param {number} userId @param {string} after stored hash */
export function passkeysStorePassword(db, userId, after) {
  const before = String(db.prepare('SELECT pass FROM users WHERE id = ?').get(userId)?.pass);
  db.prepare('UPDATE users SET pass = ? WHERE id = ?').run(after, userId);
  db.prepare('UPDATE passkeys SET pass_mark = ? WHERE user_id = ? AND pass_mark = ?').run(passMark(after), userId, passMark(before));
}

/** The handle the device stores with a passkey: the account number, no name. @param {number} userId @returns {string} */
export const userHandle = (userId) => Buffer.from(`lh-user-${userId}`).toString('base64url');

/** Host name that is an address (IPv4 or bracketed IPv6)? @param {string} name @returns {boolean} */
const isAddress = (name) => isIP(name.replace(/^\[|\]$/g, '')) !== 0;

/**
 * The address a passkey request is bound to, or the sentence why passkeys do not work here.
 * @param {{ headers: Record<string, any> }} req
 * @returns {{ origin?: string, rpId?: string, reason?: string }}
 */
export function passkeyPlace(req) {
  let url;
  try { url = new URL(String(req.headers.origin || '')); } catch { return { reason: NEEDS_HTTPS }; }
  if (url.host !== String(req.headers.host || '').toLowerCase()) return { reason: 'Die Adresse im Browser passt nicht zur Adresse der App (Reverse-Proxy?).' };
  const name = url.hostname, local = name === 'localhost' || name.endsWith('.localhost');
  if (isAddress(name)) return { reason: NEEDS_NAME };
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return { reason: NEEDS_HTTPS };
  return { origin: url.origin, rpId: name };
}

/**
 * Open challenges in memory: single use, short lived, limited in number (the oldest of an address goes first).
 * @param {number} [lifeMs]
 * @returns {{ issue: (entry: Record<string, any>) => string, take: (challenge: unknown) => Record<string, any>|null, size: () => number }}
 */
export function createChallenges(lifeMs = CHALLENGE_MS) {
  /** @type {Map<string, Record<string, any>>} */
  const open = new Map();
  /** Drop expired entries and the oldest ones over the limits. @param {string} address */
  function prune(address) {
    for (const [key, entry] of open) if (monoMs() - entry.at >= lifeMs) open.delete(key);
    const same = [...open].filter(([, e]) => e.address === address);
    for (const [key] of same.slice(0, Math.max(0, same.length - MAX_CHALLENGES_PER_ADDRESS + 1))) open.delete(key);
    for (const key of [...open.keys()].slice(0, Math.max(0, open.size - MAX_CHALLENGES + 1))) open.delete(key);
  }
  return {
    /** New challenge for this entry. */
    issue(entry) {
      prune(entry.address);
      const challenge = crypto.randomBytes(CHALLENGE_BYTES).toString('base64url');
      open.set(challenge, { ...entry, at: monoMs() });
      return challenge;
    },
    /** The entry, once; null when unknown or too old. */
    take(challenge) {
      const entry = typeof challenge === 'string' ? open.get(challenge) : undefined;
      if (!entry) return null;
      open.delete(/** @type {string} */ (challenge));
      return monoMs() - entry.at < lifeMs ? entry : null;
    },
    size: () => open.size,
  };
}

/**
 * The challenge entry of an answer: issued, unused, fresh and for this purpose and address; taking it uses it up.
 * @param {ReturnType<typeof createChallenges>} challenges
 * @param {any} response answer of the device
 * @param {string} purpose 'add' or 'login'
 * @param {ReturnType<typeof passkeyPlace>} place
 * @returns {any}
 */
function takeChallenge(challenges, response, purpose, place) {
  const challenge = clientDataOf(response?.clientDataJSON).data.challenge;
  const entry = challenges.take(challenge);
  if (!entry || entry.purpose !== purpose || entry.origin !== place.origin) throw new PasskeyError('challenge');
  return { ...entry, challenge: String(challenge) };
}

/**
 * @typedef {object} PasskeyDeps
 * @property {import('../core/types.js').Db} db
 * @property {import('../core/types.js').HttpErrorClass} HttpError
 * @property {import('../core/types.js').SendFn} send
 * @property {import('../core/types.js').ReadBodyFn} readBody
 * @property {(id: number) => any} userById
 * @property {(req: any, me: any, password: unknown, message: string) => Promise<void>} requireOwnPassword
 * @property {(req: any) => string} addressOf throttle address of the request
 * @property {{ brake: (req: any, name?: string) => void, failed: (req: any, name: string) => void, signedIn: (req: any, res: any, user: any) => void }} login
 */

/** Name of a passkey from the body. @param {unknown} raw @param {PasskeyDeps['HttpError']} HttpError @returns {string} */
function checkedName(raw, HttpError) {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name || name.length > MAX_NAME || /\p{Cc}/u.test(name)) throw new HttpError(400, `Name: 1 bis ${MAX_NAME} Zeichen`);
  return name;
}

/**
 * The passkeys of the own account: list, add, rename, delete.
 * @param {PasskeyDeps} deps
 * @param {ReturnType<typeof createChallenges>} challenges
 */
function createOwnPasskeys(deps, challenges) {
  const { db, HttpError, send, readBody } = deps;
  const listSql = 'SELECT id, name, rp_id, created_at, last_used FROM passkeys WHERE user_id = ? ORDER BY id';
  /** Number of passkeys of an account. */
  const count = (/** @type {number} */ userId) => Number(db.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?').get(userId)?.n);
  /** GET: own passkeys, without keys. @param {any} res @param {any} me */
  const list = (res, me) => send(res, 200, { items: db.prepare(listSql).all(me.id) });
  /** The address or a 400 with the reason. @param {any} req @returns {{ origin: string, rpId: string }} */
  const placeOf = (req) => {
    const place = passkeyPlace(req);
    if (place.reason !== undefined) throw new HttpError(400, place.reason);
    return /** @type {{ origin: string, rpId: string }} */ (place);
  };
  /** Options for navigator.credentials.create(); the password is asked again, so a borrowed open session cannot add a key. @param {any} req @param {any} res @param {any} me */
  async function options(req, res, me) {
    const body = requireObjectBody(await readBody(req), HttpError);
    await deps.requireOwnPassword(req, me, body.password, 'Passwort stimmt nicht');
    const place = placeOf(req);
    if (count(me.id) >= MAX_PASSKEYS) throw new HttpError(400, `Höchstens ${MAX_PASSKEYS} Passkeys je Konto. Lösche zuerst einen.`);
    const challenge = challenges.issue({ purpose: 'add', userId: me.id, session: req.sessionHash, address: deps.addressOf(req), ...place });
    const known = db.prepare('SELECT credential_id FROM passkeys WHERE user_id = ? AND rp_id = ?').all(me.id, place.rpId);
    send(res, 200, { publicKey: {
      challenge, rp: { id: place.rpId, name: 'Layerholm' }, user: { id: userHandle(me.id), name: me.name, displayName: me.name },
      pubKeyCredParams: [{ type: 'public-key', alg: ALG_ES256 }, { type: 'public-key', alg: ALG_RS256 }], timeout: CHALLENGE_MS,
      attestation: 'none', authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      excludeCredentials: known.map((k) => ({ type: 'public-key', id: k.credential_id })) } });
  }
  /** Check the answer of the device and store the public key. @param {any} req @param {any} me @param {any} body */
  function store(req, me, body) {
    const place = placeOf(req);
    const entry = takeChallenge(challenges, body.response, 'add', place);
    if (entry.userId !== me.id || entry.session !== req.sessionHash) throw new PasskeyError('session');
    const key = verifyRegistration(body.response, entry);
    if (db.prepare('SELECT 1 FROM passkeys WHERE credential_id = ?').get(key.credentialId)) throw new PasskeyError('known credential');
    db.prepare('INSERT INTO passkeys (user_id, credential_id, public_key, alg, sign_count, name, rp_id, created_at, pass_mark) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(me.id, key.credentialId, JSON.stringify(key.jwk), key.alg, key.signCount, checkedName(body.name, HttpError), place.rpId,
        new Date().toISOString(), passMark(deps.userById(me.id).pass));
  }
  /** POST: finish adding. @param {any} req @param {any} res @param {any} me */
  async function add(req, res, me) {
    const body = requireObjectBody(await readBody(req), HttpError);
    checkedName(body.name, HttpError);
    try { store(req, me, body); } catch (e) {
      if (!(e instanceof PasskeyError)) throw e;
      const reason = e.message;
      console.warn(`Passkey: Anlegen für „${me.name}“ abgelehnt (${reason})`);
      throw new HttpError(400, 'Der Passkey ließ sich nicht prüfen. Versuche es noch einmal.');
    }
    console.log(`Passkey: ${me.name} hat einen Passkey angelegt`);
    send(res, 201, { ok: true });
  }
  /** PUT rename / DELETE remove one passkey of the own account. @param {any} req @param {any} res @param {any} me @param {number} id */
  async function change(req, res, me, id) {
    const run = req.method === 'DELETE'
      ? db.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?').run(id, me.id)
      : db.prepare('UPDATE passkeys SET name = ? WHERE id = ? AND user_id = ?')
        .run(checkedName(requireObjectBody(await readBody(req), HttpError).name, HttpError), id, me.id);
    if (!run.changes) throw new HttpError(404, 'Passkey nicht gefunden');
    if (req.method === 'DELETE') console.log(`Passkey: ${me.name} hat einen Passkey gelöscht`);
    send(res, 200, { ok: true });
  }
  return { list, options, add, change };
}

/**
 * Signing in with a passkey (reachable without sign-in).
 * @param {PasskeyDeps} deps
 * @param {ReturnType<typeof createChallenges>} challenges
 */
function createPasskeyLogin(deps, challenges) {
  const { db, HttpError, send, readBody, login } = deps;
  /** Options for navigator.credentials.get(): the device offers its own passkeys, no name has to be typed. @param {any} req @param {any} res */
  function options(req, res) {
    login.brake(req);
    const place = passkeyPlace(req);
    if (place.reason !== undefined) throw new HttpError(400, place.reason);
    const challenge = challenges.issue({ purpose: 'login', address: deps.addressOf(req), ...place });
    send(res, 200, { publicKey: { challenge, rpId: place.rpId, userVerification: 'required', timeout: CHALLENGE_MS, allowCredentials: [] } });
  }
  /** Count the refusal like a wrong password and refuse. @param {any} req @param {any} user @param {string} reason @returns {never} */
  function refused(req, user, reason) {
    console.warn(`Anmeldung: Passkey abgelehnt${user ? ` für „${user.name}“` : ''} (${reason})`);
    login.failed(req, user ? user.name : '');
    throw new HttpError(401, PASSKEY_REFUSED);
  }
  /** Account and stored key of the answer; unknown, guest or blocked accounts are refused. @param {any} req @param {any} body */
  function owner(req, body) {
    const key = db.prepare('SELECT * FROM passkeys WHERE credential_id = ?').get(String(body.id || ''));
    const user = key ? deps.userById(key.user_id) : undefined;
    if (!key || !user || user.role === 'guest' || user.blocked_at) return refused(req, null, 'unknown passkey or account');
    if (key.pass_mark !== passMark(user.pass)) return refused(req, user, 'password was set anew');
    if (body.response?.userHandle !== userHandle(user.id)) return refused(req, user, 'other account');
    login.brake(req, user.name);
    return { key, user };
  }
  /** Check the signature; stores counter and time. @param {any} req @param {any} body @param {any} entry @param {{ key: any, user: any }} found */
  function check(req, body, entry, { key, user }) {
    try {
      if (entry.rpId !== key.rp_id) throw new PasskeyError('relying party');
      const { signCount } = verifyAssertion(body.response, { ...entry, alg: key.alg, jwk: JSON.parse(key.public_key), signCount: key.sign_count });
      db.prepare('UPDATE passkeys SET sign_count = ?, last_used = ? WHERE id = ?').run(signCount, new Date().toISOString(), key.id);
    } catch (e) {
      if (!(e instanceof PasskeyError)) throw e;
      refused(req, user, String(e.message));
    }
  }
  /** POST the answer of the device and sign in. @param {any} req @param {any} res */
  async function finish(req, res) {
    const body = requireObjectBody(await readBody(req), HttpError);
    login.brake(req);
    const place = passkeyPlace(req);
    if (place.reason !== undefined) throw new HttpError(400, place.reason);
    let entry;
    try { entry = takeChallenge(challenges, body.response, 'login', place); } catch (e) {
      if (!(e instanceof PasskeyError)) throw e;
      refused(req, null, String(e.message));
    }
    const found = owner(req, body);
    check(req, body, entry, found);
    login.signedIn(req, res, found.user);
  }
  return { options, finish };
}

/**
 * The passkey routes.
 * @param {PasskeyDeps} deps
 * @returns {{ handleLogin: (req: any, res: any, step: string) => Promise<boolean>, handleOwn: (req: any, res: any, me: any, sub: string) => Promise<boolean> }}
 */
export function createPasskeys(deps) {
  const challenges = createChallenges();
  const own = createOwnPasskeys(deps, challenges), login = createPasskeyLogin(deps, challenges);
  /** POST /api/auth/passkey/options and /api/auth/passkey/login. */
  async function handleLogin(req, res, step) {
    if (req.method !== 'POST') return false;
    if (step === 'options') { login.options(req, res); return true; }
    if (step === 'login') { await login.finish(req, res); return true; }
    return false;
  }
  /** /api/auth/passkeys[/options|/<id>] of the signed-in account. */
  async function handleOwn(req, res, me, sub) {
    const method = req.method;
    if (!sub && method === 'GET') { own.list(res, me); return true; }
    if (!sub && method === 'POST') { await own.add(req, res, me); return true; }
    if (sub === 'options' && method === 'POST') { await own.options(req, res, me); return true; }
    if (/^\d+$/.test(sub || '') && (method === 'PUT' || method === 'DELETE')) { await own.change(req, res, me, Number(sub)); return true; }
    return false;
  }
  return { handleLogin, handleOwn };
}
