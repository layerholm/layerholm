// Sign-in for AI assistants: what is stored. Registered assistants, the connections an admin approved and the refresh tokens already
// used. Secrets are kept as SHA-256 only. The table names start with "auth" so that no data export of any version hands them out.
import { newSecretText, passMark, sha256Hex } from './assistant-rules.js';
import { allOrNothing } from '../db/all-or-nothing.js';

export const ACCESS_MS = 60 * 60 * 1000;
const DAY_MS = 24 * ACCESS_MS;
/** A connection nobody used for this long ends */
const IDLE_MS = 90 * DAY_MS;
const SPENT_MS = 30 * DAY_MS;
const USED_WRITE_MS = 10 * 60 * 1000;
export const MAX_CLIENTS = 50;
/** A registration without a connection is forgotten after a day; when the list is full, after a quarter of an hour */
const UNUSED_MS = DAY_MS;
const UNUSED_WHEN_FULL_MS = 15 * 60 * 1000;

/** Create the tables. @param {import('../core/types.js').Db} db @returns {void} */
function ensureTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS auth_assistant_clients (
      client_id TEXT PRIMARY KEY, name TEXT NOT NULL, redirect_uris TEXT NOT NULL, touched_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS auth_assistant_grants (
      id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT NOT NULL, client_name TEXT NOT NULL, redirect_host TEXT NOT NULL, user_id INTEGER NOT NULL,
      pass_mark TEXT NOT NULL, scope TEXT NOT NULL, resource TEXT NOT NULL, created_at TEXT NOT NULL, last_used INTEGER NOT NULL,
      access_hash TEXT NOT NULL, access_expires INTEGER NOT NULL, refresh_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS auth_assistant_spent (hash TEXT PRIMARY KEY, grant_id INTEGER NOT NULL, spent_at INTEGER NOT NULL)`);
}

/**
 * Registered assistants (RFC 7591).
 * @param {import('../core/types.js').Db} db
 * @param {() => number} now
 */
function createClients(db, now) {
  const UNUSED_SQL = 'client_id NOT IN (SELECT client_id FROM auth_assistant_grants)';
  /** Forget registrations without a connection. @param {number} olderThan ms @returns {void} */
  const forget = (olderThan) => { db.prepare(`DELETE FROM auth_assistant_clients WHERE touched_at < ? AND ${UNUSED_SQL}`).run(now() - olderThan); };
  /** Number of stored registrations. @returns {number} */
  const count = () => Number(/** @type {any} */ (db.prepare('SELECT COUNT(*) AS n FROM auth_assistant_clients').get()).n);
  return {
    /** Store a new assistant; null = the list is full. @param {string} name @param {string[]} uris */
    add(name, uris) {
      forget(UNUSED_MS);
      if (count() >= MAX_CLIENTS) forget(UNUSED_WHEN_FULL_MS);
      if (count() >= MAX_CLIENTS) return null;
      const clientId = newSecretText('lhclient_');
      db.prepare('INSERT INTO auth_assistant_clients (client_id, name, redirect_uris, touched_at) VALUES (?, ?, ?, ?)').run(clientId, name, JSON.stringify(uris), now());
      return clientId;
    },
    /** @param {unknown} clientId @returns {{ client_id: string, name: string, redirect_uris: string[] }|null} */
    get(clientId) {
      const row = /** @type {any} */ (db.prepare('SELECT * FROM auth_assistant_clients WHERE client_id = ?').get(String(clientId || '')));
      return row ? { client_id: row.client_id, name: row.name, redirect_uris: JSON.parse(row.redirect_uris) } : null;
    },
  };
}

/**
 * Approved connections and their tokens.
 * @param {import('../core/types.js').Db} db
 * @param {() => number} now
 */
function createGrants(db, now) {
  /** End a connection; its registration stays for a while, so the assistant can ask again. @param {any} grant row @returns {void} */
  function drop(grant) {
    db.prepare('DELETE FROM auth_assistant_grants WHERE id = ?').run(grant.id);
    db.prepare('DELETE FROM auth_assistant_spent WHERE grant_id = ?').run(grant.id);
    db.prepare('UPDATE auth_assistant_clients SET touched_at = ? WHERE client_id = ?').run(now(), grant.client_id);
  }
  /** Is the approving account still an admin with the same password, and was the connection used lately? @param {any} grant @returns {boolean} */
  function alive(grant) {
    const user = /** @type {any} */ (db.prepare('SELECT pass, role, blocked_at FROM users WHERE id = ?').get(grant.user_id));
    return !!user && user.role === 'admin' && !user.blocked_at && passMark(user.pass) === grant.pass_mark && now() - grant.last_used < IDLE_MS;
  }
  /** The row if it may still be used; a dead one is removed. @param {any} grant @returns {any} */
  function checked(grant) {
    if (!grant) return null;
    if (alive(grant)) return grant;
    drop(grant);
    return null;
  }
  /** New access and refresh token for a connection. @param {number} id @returns {{ access: string, refresh: string }} */
  function issue(id) {
    const access = newSecretText('lha_'), refresh = newSecretText('lhr_');
    db.prepare('UPDATE auth_assistant_grants SET access_hash = ?, access_expires = ?, refresh_hash = ?, last_used = ? WHERE id = ?')
      .run(sha256Hex(access), now() + ACCESS_MS, sha256Hex(refresh), now(), id);
    return { access, refresh };
  }
  return { drop, checked, issue };
}

/**
 * Connections: create, sign in with a token, renew, list.
 * @param {import('../core/types.js').Db} db
 * @param {() => number} now
 * @param {ReturnType<typeof createGrants>} grants
 */
function createConnections(db, now, grants) {
  /** @type {(column: string, value: unknown) => any} */
  const find = (column, value) => db.prepare(`SELECT * FROM auth_assistant_grants WHERE ${column} = ?`).get(/** @type {any} */ (value));
  return {
    /** A new connection replaces an earlier one of the same assistant and account. @param {any} approval @returns {{ grant: any, access: string, refresh: string }} */
    create(approval) {
      return allOrNothing(db, () => {
        for (const old of db.prepare('SELECT * FROM auth_assistant_grants WHERE client_id = ? AND user_id = ?').all(approval.clientId, approval.userId)) grants.drop(old);
        const id = Number(db.prepare(`INSERT INTO auth_assistant_grants (client_id, client_name, redirect_host, user_id, pass_mark, scope, resource, created_at,
          last_used, access_hash, access_expires, refresh_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, '')`).run(approval.clientId, approval.name,
          approval.redirectHost, approval.userId, approval.passMark, approval.scope, approval.resource, new Date(now()).toISOString(), now()).lastInsertRowid);
        const tokens = grants.issue(id);
        return { grant: find('id', id), ...tokens };
      });
    },
    /** Connection of a valid access token. @param {string} token */
    byAccess(token) {
      const grant = grants.checked(find('access_hash', sha256Hex(token)));
      if (!grant || grant.access_expires <= now()) return null;
      if (now() - grant.last_used > USED_WRITE_MS) db.prepare('UPDATE auth_assistant_grants SET last_used = ? WHERE id = ?').run(now(), grant.id);
      return grant;
    },
    /** Connection of the current refresh token, or the connection an already used one belonged to (reused). @param {string} token */
    byRefresh(token) {
      const hash = sha256Hex(token);
      const current = find('refresh_hash', hash);
      if (current) return { grant: grants.checked(current), reused: false };
      const spent = /** @type {any} */ (db.prepare('SELECT grant_id FROM auth_assistant_spent WHERE hash = ?').get(hash));
      return { grant: spent ? find('id', spent.grant_id) : null, reused: !!spent };
    },
    /** Exchange the refresh token: the old one counts as used from now on. @param {any} grant */
    rotate(grant) {
      return allOrNothing(db, () => {
        db.prepare('DELETE FROM auth_assistant_spent WHERE spent_at < ?').run(now() - SPENT_MS);
        db.prepare('INSERT OR REPLACE INTO auth_assistant_spent (hash, grant_id, spent_at) VALUES (?, ?, ?)').run(grant.refresh_hash, grant.id, now());
        return grants.issue(grant.id);
      });
    },
    /** All connections that are still valid, newest first. @returns {any[]} */
    list: () => db.prepare('SELECT g.*, u.name AS account FROM auth_assistant_grants g LEFT JOIN users u ON u.id = g.user_id ORDER BY g.id DESC').all()
      .filter((grant) => grants.checked(grant)),
    /** @param {number} id */
    get: (id) => find('id', id),
  };
}

/**
 * The store of the assistant sign-in.
 * @param {import('../core/types.js').Db} db
 * @param {() => number} [now]
 */
export function createAssistantStore(db, now = Date.now) {
  ensureTables(db);
  const grants = createGrants(db, now);
  return { clients: createClients(db, now), connections: createConnections(db, now, grants), drop: grants.drop };
}
