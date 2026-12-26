// API keys and webhooks for own automations (feature „api_keys“, default off). Managed by admins only.
//
// API keys: own scripts, Home Assistant (REST), Node-RED … call /api/… with
//   Authorization: Bearer lh_<key>   (keys of earlier versions keep their beginning and stay valid)
// without login, from the home network only. Rights: „lesen“ (like account „Nur ansehen“) or „schreiben“ (like „Werkstatt“).
// Admin areas (settings, accounts, backup …) never work with a key. Only the SHA-256 value is stored,
// the key itself is shown by the app once when it is created.
//
// Webhooks: for every message the app knows (print done/canceled, print start, filament low, maintenance,
// printer error …), it additionally sends a POST with JSON to own addresses, independent of Telegram/ntfy:
//   { event, title, text, link, key, at }   headers: X-Layerholm-Event, X-Layerholm-Signature: sha256=<HMAC>
// Selection per webhook: all message kinds or only certain ones. Photos and videos are not sent along.
// Safety messages go to every active webhook whatever it selected; they keep the event name "hms" and carry safety: true.
import { monoMs } from '../util/clock.js';
import crypto from 'node:crypto';
import { errorText, hasLogin, LOGIN_TEXT, brokenAddress, schemeMissing, schemeMissingText } from '../util/util.js';
import { brakeAddressOf } from '../auth/auth.js';
import { createKeyThrottle } from '../http/key-throttle.js';
import { mustExist } from '../http/http-error.js';
import { notifyTypeWord } from '../mail/notify-words.js';
import { KEY_PREFIX, BEARER_KEY_PATTERN } from '../util/api-key-format.js';
import { hookEnqueue, createHookSender, hookLane, hookFresh, hookForget, hookGets, hookEvent } from './webhook-queue.js';
import { allOrNothing } from '../db/all-or-nothing.js';
import { droppedText, retryAfterMs } from '../mail/retry-pace.js';
import { cutText } from '../../shared/cut-text.js';

const SECRET_BYTES = 24;
const MAX_KEYS = 20;
const MAX_HOOKS = 20;
const MAX_NAME_LENGTH = 40;
// For recognition in the list, the start of the key is stored: the beginning (3 characters) + 4 characters
const KEY_DISPLAY_PREFIX_LENGTH = 7;
// Store the error text of a webhook call at most this long
const STATUS_TEXT_MAX = 80;
const LAST_USED_WRITE_INTERVAL_MS = 600000; // write last_used at most every 10 minutes, not on every request
const WEBHOOK_TIMEOUT_MS = 8000;
/** How often waiting webhook messages are tried again */
/** Messages with this priority count as urgent and wait longer (like the phone notifications) */
const URGENT_PRIORITY = 4;
/** @type {Record<number, string>} what an HTTP status of the receiver means */
const HOOK_ADVICE = { 401: 'Anmeldung verlangt', 403: 'nicht erlaubt', 404: 'Adresse unbekannt' };

/** Status line when no answer came. @param {any} e @returns {string} */
const hookFailure = (e) => e.name === 'TimeoutError' ? 'antwortet nicht' : `nicht erreichbar (${cutText(String((e.cause && e.cause.code) || e.message), STATUS_TEXT_MAX)})`;

/**
 * Send the test message; if the receiver takes it, what waits for this webhook goes out too.
 * @param {(hook: any, payload: any) => Promise<string>} post
 * @param {(id: number) => Promise<unknown>} recovered
 * @param {any} hook
 * @returns {Promise<string>} result as for post
 */
async function testMessage(post, recovered, hook) {
  const status = await post(hook, {
    event: 'test', title: 'Test aus Layerholm', text: 'Wenn das ankommt, funktioniert der Webhook.', link: null, key: null, at: new Date().toISOString(),
  });
  if (status.startsWith('ok')) recovered(hook.id).catch((e) => console.error('Webhook (erneut senden):', errorText(e)));
  return status;
}

/**
 * Check and normalize the webhook address.
 * @param {unknown} url
 * @param {new (status: number, message: string) => Error} HttpError
 * @returns {string}
 * @throws {Error} HttpError 400 for an invalid address, a protocol other than http/https or a login in the address
 */
function hookAddress(url, HttpError, stored = '') {
  const text = String(url || '').trim();
  if (brokenAddress(text, stored)) throw new HttpError(400, 'Webhook-Adresse ungültig (Beispiel: http://192.168.1.50:8123/webhook)');
  if (schemeMissing(text) && text !== stored) throw new HttpError(400, schemeMissingText('Webhook-Adresse', 'http://192.168.1.50:8123/webhook'));
  let parsed; try { parsed = new URL(text); } catch { throw new HttpError(400, 'Adresse ungültig'); }
  if (!/^https?:$/.test(parsed.protocol)) throw new HttpError(400, 'Adresse muss mit http:// oder https:// beginnen');
  if (hasLogin(text)) throw new HttpError(400, LOGIN_TEXT);
  return parsed.toString();
}

/**
 * Status line of a webhook answer.
 * @param {Response} response
 * @param {{ waitMs?: number }} note filled if the answer asks to wait
 * @returns {string} „ok 200“ or „HTTP 401 (Anmeldung verlangt)“
 */
function hookStatus(response, note) {
  note.waitMs = retryAfterMs(response.status, response.headers.get('retry-after'));
  if (response.ok) return `ok ${response.status}`;
  // redirects are not followed: the body and its signature would go to another address
  const words = HOOK_ADVICE[response.status] || (response.type === 'opaqueredirect' || response.headers.has('location') ? 'Weiterleitung, trag die Zieladresse ein' : '');
  return words ? `HTTP ${response.status} (${words})` : `HTTP ${response.status}`;
}

/**
 * Check chosen message kinds: known kinds only; empty or „*“ = all.
 * @param {unknown} events
 * @param {{ notifyTypes: () => Record<string, string>, HttpError: new (status: number, message: string) => Error }} deps
 * @returns {string[]}
 * @throws {Error} 400 when only unknown kinds are named: the webhook would never fire
 */
function cleanEvents(events, { notifyTypes, HttpError }) {
  const list = Array.isArray(events) ? events.map((type) => String(notifyTypeWord(String(type)))) : ['*']; // an old word becomes the new one
  if (list.includes('*') || !list.length) return ['*'];
  const known = [...new Set(list.filter((type) => Object.hasOwn(notifyTypes(), type)))];
  if (!known.length) throw new HttpError(400, `Unbekanntes Ereignis „${cutText(list[0], MAX_NAME_LENGTH)}“`);
  return known;
}

/**
 * API keys (login via Bearer header) and webhooks for own automations.
 * @param {object} deps
 * @param {import('./types.js').Db} deps.db
 * @param {import('./types.js').HttpErrorClass} deps.HttpError
 * @param {import('./types.js').SendFn} deps.send
 * @param {import('./types.js').ReadBodyFn} deps.readBody
 * @param {(name: string) => boolean} deps.featOn
 * @param {(level: string, area: string, text: string, user?: string) => void} deps.logEvent
 * @param {() => Record<string, string>} deps.notifyTypes  message kinds (key → display name)
 * @param {() => string} deps.appUrl  address of the app for links in webhooks
 * @returns {{ apiUser: (req: object) => object|null, fire: (type: string, key: string|null, msg: object) => void,
 *   flush: () => Promise<void>, handle: Function }}
 */
export function createInterface({ db, HttpError, send, readBody, featOn, logEvent, notifyTypes, appUrl }) {
  db.exec(`CREATE TABLE IF NOT EXISTS api_keys (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, prefix TEXT,
      rights TEXT NOT NULL DEFAULT 'read', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, last_used TEXT);
    CREATE TABLE IF NOT EXISTS webhooks (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT NOT NULL, events TEXT NOT NULL DEFAULT '["*"]',
      secret TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, last_at TEXT, last_status TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  /** SHA-256 as hex. @param {unknown} text @returns {string} */
  const sha256Hex = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');
  /** Is the feature „api_keys“ switched on? @returns {boolean} */
  const featureOn = () => featOn('api_keys');

  // ---------- API keys ----------
  const lastUsedWritten = new Map(); // id → last update of last_used
  const keyThrottle = createKeyThrottle(HttpError, 'API-Schlüssel'); // audit run 5, A1-H3
  /**
   * User for an API key from the Authorization header (from the home network only, only when the feature is switched on).
   * @param {any} req request
   * @returns {object|null} pseudo account (negative ID, role by rights) or null
   */
  function apiUser(req) {
    if (!featureOn() || req.isExternal) return null;
    const match = String(req.headers.authorization || '').match(BEARER_KEY_PATTERN);
    if (!match) return null;
    const address = brakeAddressOf(req);
    // check first, then throttle: a valid key (192 bits of randomness) always gets through, otherwise wrong keys from
    // the same address (Docker port proxy, NAS) would also lock out Home Assistant, scripts and MCP (audit run 8, A8a-03)
    const keyRow = db.prepare('SELECT * FROM api_keys WHERE hash = ?').get(sha256Hex(match[1]));
    if (!keyRow) { keyThrottle.check(address); keyThrottle.failedAttempt(address); return null; } // continue as without a key: normal (throttled) login
    keyThrottle.success(address);
    if (monoMs() - (lastUsedWritten.get(keyRow.id) ?? -Infinity) > LAST_USED_WRITE_INTERVAL_MS) {
      lastUsedWritten.set(keyRow.id, monoMs());
      db.prepare('UPDATE api_keys SET last_used = ? WHERE id = ?').run(new Date().toISOString(), keyRow.id);
    }
    return { id: -keyRow.id, name: `API: ${keyRow.name}`, role: keyRow.rights === 'write' ? 'workshop' : 'view', api: true };
  }
  /** Key for display (without hash). @param {any} keyRow @returns {object} */
  const publicKey = (keyRow) => ({
    id: keyRow.id, name: keyRow.name, prefix: keyRow.prefix, rights: keyRow.rights, created_at: keyRow.created_at, last_used: keyRow.last_used,
  });

  // ---------- Webhooks ----------
  /** Webhook for display: without secret, credentials in the address hidden. @param {any} hook @returns {object} */
  const publicHook = (hook) => ({
    id: hook.id, name: hook.name, url: hook.url.replace(/\/\/[^/@]*@/, '//…@'), events: JSON.parse(hook.events || '["*"]'),
    active: !!hook.active, last_at: hook.last_at, last_status: hook.last_status, dropped: droppedText(db, hookLane(hook.id)),
  });

  /**
   * Send a message to a webhook (with HMAC signature) and note the result on the webhook.
   * @param {any} hook webhook row
   * @param {{ event: string } & Record<string, any>} payload content (sent as JSON); note.waitMs: the receiver asked to wait (Retry-After)
   * @returns {Promise<string>} result: „ok 200“, „HTTP 500“, „antwortet nicht“ or error text
   */
  async function post(hook, payload, note = {}) {
    const body = JSON.stringify(payload);
    const signature = crypto.createHmac('sha256', hook.secret).update(body).digest('hex');
    const headers = {
      'Content-Type': 'application/json', 'User-Agent': 'Layerholm-Webhook',
      'X-Layerholm-Event': payload.event, 'X-Layerholm-Signature': `sha256=${signature}`,
    };
    let status;
    try {
      const response = await fetch(hook.url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS), headers, body });
      await response.body?.cancel().catch(() => {}); // the response content is irrelevant, discarding may fail
      status = hookStatus(response, note);
    } catch (e) { status = hookFailure(e); }
    // Note the result; if that fails (webhook deleted in the meantime, database locked), it is no reason to crash
    try { db.prepare('UPDATE webhooks SET last_at = ?, last_status = ? WHERE id = ?').run(new Date().toISOString(), status, hook.id); } catch { /* see above */ }
    return status;
  }
  const { send: sendHook, flush, recovered } = createHookSender({ db, post, featureOn });

  /**
   * From notify(): a message (kind = type) to all matching webhooks, in the background. What a receiver does not take waits and is sent
   * again (lib/core/webhook-queue.js). With key, the same message is sent only once (marker in alert_state).
   * @param {string} type message kind
   * @param {string|null} key key against repetition, or null
   * @param {any} msg { title, text (HTML allowed, is removed), hash (jump target in the app) }
   * @returns {void}
   */
  function fire(type, key, msg) {
    if (!featureOn()) return;
    const hooks = db.prepare('SELECT * FROM webhooks WHERE active = 1').all().filter((hook) => hookGets(hook, type, msg));
    if (!hooks.length || (key && db.prepare('SELECT 1 FROM alert_state WHERE key = ?').get(`w:${key}`))) return;
    const base = appUrl();
    const payload = {
      event: type, title: String(msg.title || ''), text: String(msg.text || '').replace(/<[^<>]+>/g, ''),
      link: msg.hash && base ? `${base}/${msg.hash}` : null, key: key || null, at: new Date().toISOString(), ...(msg.safety ? { safety: true } : {}),
    };
    const urgent = msg.urgent === true || msg.priority >= URGENT_PRIORITY;
    // the key is taken and the message queued for every webhook together: a process that ends in between loses nothing
    const queued = allOrNothing(db, () => {
      if (key) db.prepare('INSERT OR REPLACE INTO alert_state (key, value) VALUES (?, ?)').run(`w:${key}`, new Date().toISOString());
      return hooks.map((hook) => ({ hook, entry: hookEnqueue(db, hook.id, { ...payload, event: hookEvent(hook, type, msg) }, urgent) }));
    });
    for (const { hook, entry } of queued) sendHook(hook, entry).catch((e) => console.error('Webhook:', errorText(e)));
  }

  // ---------- Administration (admin only, not with an API key) ----------
  /**
   * Create a new API key; the key itself appears only in this response.
   * @param {any} req request with { name, rights }
   * @param {any} me signed-in admin
   * @returns {Promise<object>} key for display plus key
   * @throws {Error} HttpError 400 without a name or with too many keys
   */
  async function createKey(req, me) {
    const body = await readBody(req);
    const name = cutText(String(body.name || '').trim(), MAX_NAME_LENGTH);
    if (!name) throw new HttpError(400, 'Name fehlt (Zweck des Schlüssels)');
    if (db.prepare('SELECT COUNT(*) AS n FROM api_keys').get().n >= MAX_KEYS) throw new HttpError(400, `Höchstens ${MAX_KEYS} Schlüssel`);
    const key = `${KEY_PREFIX}${crypto.randomBytes(SECRET_BYTES).toString('base64url')}`;
    const rights = body.rights === 'write' ? 'write' : 'read';
    const result = db.prepare('INSERT INTO api_keys (name, hash, prefix, rights) VALUES (?, ?, ?, ?)')
      .run(name, sha256Hex(key), key.slice(0, KEY_DISPLAY_PREFIX_LENGTH), rights);
    logEvent('warn', 'Schnittstelle', `API-Schlüssel „${name}“ (${rights}) angelegt`, me.name);
    return { ...publicKey(db.prepare('SELECT * FROM api_keys WHERE id = ?').get(Number(result.lastInsertRowid))), key };
  }
  /**
   * Delete an API key (logged).
   * @param {number} id
   * @param {any} me signed-in admin
   * @returns {void}
   * @throws {Error} HttpError 404 if the key does not exist
   */
  function deleteKey(id, me) {
    const keyRow = mustExist(db.prepare('SELECT * FROM api_keys WHERE id = ?').get(id), 'Schlüssel nicht gefunden');
    db.prepare('DELETE FROM api_keys WHERE id = ?').run(id);
    logEvent('warn', 'Schnittstelle', `API-Schlüssel „${keyRow.name}“ gelöscht`, me.name);
  }
  /**
   * /api/interface/keys[/id].
   * @param {any} req
   * @param {any} res
   * @param {number|null} id key ID from the path
   * @param {any} me signed-in admin
   * @returns {Promise<boolean>} false if the method does not fit here
   */
  async function handleKeys(req, res, id, me) {
    const method = req.method;
    if (method === 'GET') return send(res, 200, db.prepare('SELECT * FROM api_keys ORDER BY id').all().map(publicKey)), true;
    if (method === 'POST') return send(res, 201, await createKey(req, me)), true;
    if (method === 'DELETE' && id) { deleteKey(id, me); return send(res, 200, { ok: true }), true; }
    return false;
  }

  /**
   * Create a new webhook; the secret for the signature appears only in this response.
   * @param {any} req request with { name, url, events }
   * @param {any} me signed-in admin
   * @returns {Promise<object>} webhook for display plus secret
   * @throws {Error} HttpError 400 for too many webhooks or an invalid address
   */
  async function createHook(req, me) {
    const body = await readBody(req);
    const name = cutText(String(body.name || '').trim(), MAX_NAME_LENGTH) || 'Webhook';
    if (db.prepare('SELECT COUNT(*) AS n FROM webhooks').get().n >= MAX_HOOKS) throw new HttpError(400, `Höchstens ${MAX_HOOKS} Webhooks`);
    const secret = crypto.randomBytes(SECRET_BYTES).toString('base64url');
    const result = db.prepare('INSERT INTO webhooks (name, url, events, secret, active) VALUES (?, ?, ?, ?, 1)')
      .run(name, hookAddress(body.url, HttpError), JSON.stringify(cleanEvents(body.events, { notifyTypes, HttpError })), secret);
    logEvent('warn', 'Schnittstelle', `Webhook „${name}“ angelegt`, me.name);
    return { ...publicHook(db.prepare('SELECT * FROM webhooks WHERE id = ?').get(Number(result.lastInsertRowid))), secret };
  }
  /**
   * Change only the fields sent along; an empty name keeps the old one.
   * @param {any} req request with { name?, url?, events?, active? }
   * @param {any} hook previous webhook row
   * @returns {Promise<object>} webhook for display
   */
  async function updateHook(req, hook) {
    const body = await readBody(req);
    const name = 'name' in body ? cutText(String(body.name || '').trim(), MAX_NAME_LENGTH) || hook.name : hook.name;
    db.prepare('UPDATE webhooks SET name = ?, url = ?, events = ?, active = ? WHERE id = ?').run(name, 'url' in body ? hookAddress(body.url, HttpError, hook.url) : hook.url,
      'events' in body ? JSON.stringify(cleanEvents(body.events, { notifyTypes, HttpError })) : hook.events, 'active' in body ? (body.active ? 1 : 0) : hook.active, hook.id);
    hookFresh(db, hook.id); // changed by hand: try again within a minute
    return publicHook(db.prepare('SELECT * FROM webhooks WHERE id = ?').get(hook.id));
  }
  /**
   * Send a test message to a webhook.
   * @param {any} hook
   * @returns {Promise<string>} result as for post
   */
  const testHook = (hook) => testMessage(post, recovered, hook);
  /**
   * /api/interface/hooks[/id[/test]].
   * @param {any} req
   * @param {any} res
   * @param {string[]} parts path parts after /api/
   * @param {number|null} id webhook ID from the path
   * @param {any} me signed-in admin
   * @returns {Promise<boolean>} false if the method does not fit here
   */
  async function handleHooks(req, res, parts, id, me) {
    const method = req.method;
    if (method === 'GET' && !id) return send(res, 200, { hooks: db.prepare('SELECT * FROM webhooks ORDER BY id').all().map(publicHook), events: notifyTypes() }), true;
    if (method === 'POST' && !id) return send(res, 201, await createHook(req, me)), true;
    const hook = id ? db.prepare('SELECT * FROM webhooks WHERE id = ?').get(id) : null;
    if (id && !hook) throw new HttpError(404, 'Webhook nicht gefunden');
    if (!hook) return false;
    if (method === 'PUT') return send(res, 200, await updateHook(req, hook)), true;
    if (method === 'DELETE') {
      db.prepare('DELETE FROM webhooks WHERE id = ?').run(id);
      hookForget(db, hook.id);
      logEvent('warn', 'Schnittstelle', `Webhook „${hook.name}“ gelöscht`, me.name);
      return send(res, 200, { ok: true }), true;
    }
    if (method === 'POST' && parts[3] === 'test') return send(res, 200, { status: await testHook(hook) }), true;
    return false;
  }

  /**
   * Administration under /api/interface/… (admin only, not with an API key, only when the feature is switched on).
   * @param {any} req
   * @param {any} res
   * @param {string[]} parts path parts after /api/
   * @param {any} me signed-in account
   * @returns {Promise<boolean>} false if the path does not belong here
   * @throws {Error} HttpError 403 without permission, 404 when the feature is switched off (own area) or unknown path
   */
  async function handle(req, res, parts, me) {
    if (parts[0] !== 'interface') return false;
    if (!me || me.role !== 'admin' || me.api) throw new HttpError(403, 'Nur für Admins');
    if (!featureOn()) throw new HttpError(404, '„API-Schlüssel und Webhooks“ ist unter Einstellungen › Funktionen ausgeschaltet');
    const area = parts[1], id = Number(parts[2]) || null;
    if (area === 'keys' && await handleKeys(req, res, id, me)) return true;
    if (area === 'hooks' && await handleHooks(req, res, parts, id, me)) return true;
    throw new HttpError(404, 'Unbekannt');
  }
  return { apiUser, fire, flush, handle };
}
