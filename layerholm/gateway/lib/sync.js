// Sync interface for the app (internal port): GET /sync/events. The app polls every 20 s (E1, no long poll).
// Entry: createSync(ctx).events(url). In M1 the list is empty – M2/M3 are the first to write events.
// The gateway never calls the app; every reply here is the answer to a request from the app.
import crypto from 'node:crypto';
import { platesError } from './helpers.js';
import { GATEWAY_VERSION, PROTOCOL_LATEST } from './protocol.js';
import { readSelfTest } from './self-test.js';

const HEARTBEAT_GAP_SEC = 60;
const DB_ID = 'db_id';
const DB_ID_BYTES = 12;

/** Error of a request with an HTTP status. */
export class RequestError extends Error {
  /**
   * Create an error with a status.
   * @param {number} status HTTP-Status
   * @param {string} message short text without details
   * @param {Record<string, unknown>} [extra] additional fields of the reply (e.g. code_needed)
   */
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
    /** true: close the connection after the reply (an upload whose body was not read) */
    this.closeAfter = false;
  }
}

/**
 * Read "since" from the query (integer from 0, missing = 0).
 * @param {URL} url
 * @returns {number}
 * @throws {RequestError} 400 for an invalid value
 */
function sinceRead(url) {
  const raw = url.searchParams.get('since');
  if (raw === null) return 0;
  if (!/^\d{1,15}$/.test(raw)) throw new RequestError(400, 'Ungültiger Wert für „seit“.');
  return Number(raw);
}

/**
 * Sync replies of the gateway.
 * @param {{ db: import('node:sqlite').DatabaseSync, config: { eventPage: number, dataFolder: string, appDataDirs: string[], files?: boolean,
 *   docker?: boolean, innerNetworks?: string[] },
 *   keyVersion: number, nowSec: () => number, hints?: () => Record<string, number>, integrity?: () => string|null,
 *   integrityFull?: () => string|null, emergency?: () => boolean }} ctx
 *   hints: counters for the owner (a11a-3); integrity: check value of the program files (lib/integrity.js); emergency: whether the emergency lock is on (lib/emergency.js)
 * @returns {{ events: (url: URL) => object }}
 */
export function createSync(ctx) {
  const list = ctx.db.prepare('SELECT seq, kind, wish_ref, account_id, payload, created_at AS generated_at '
    + 'FROM events WHERE acked = 0 AND seq > ? ORDER BY seq LIMIT ?');
  const pendingQuery = ctx.db.prepare('SELECT COUNT(*) AS n, MIN(created_at) AS oldest FROM events WHERE acked = 0');
  const heartbeat = ctx.db.prepare(
    'INSERT INTO heartbeat (id, app_last, key_version) VALUES (1, ?, ?) '
    + 'ON CONFLICT (id) DO UPDATE SET app_last = excluded.app_last, key_version = excluded.key_version');
  let lastHeartbeat = -Infinity;
  // Identifier of this database (bt2d2-04): if it changes, the gateway was rebuilt and the numbers start at 1 again – the app then fetches everything anew
  const idLine = ctx.db.prepare('SELECT value FROM settings WHERE key = ?').get(DB_ID);
  let dbId = idLine ? String(idLine.value) : '';
  if (!dbId) {
    dbId = crypto.randomBytes(DB_ID_BYTES).toString('hex');
    ctx.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(DB_ID, dbId);
  }
  // Highest number ever assigned (AUTOINCREMENT): if it falls below the app's "since", an older database was restored (f3d3-03)
  const sequence = ctx.db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'events'");
  /** Highest number ever assigned (0 as long as there was no event). */
  const highestNumber = () => Number(sequence.get()?.seq) || 0;
  /** Write the heartbeat; on a full disk or similar it can be skipped, the events should still arrive (bt3d3-05). */
  const writeHeartbeat = (/** @type {number} */ now) => {
    try { heartbeat.run(now, ctx.keyVersion); } catch (e) { if (platesError(e) === e) throw e; }
  };
  return {
    /** New events since "since" (not acknowledged, at most one page) with counters for the app's monitoring. */
    events(url) {
      const since = sinceRead(url);
      const now = ctx.nowSec();
      // Write the heartbeat at most once a minute (every write costs flash wear: otherwise a block every 20 s)
      if (now - lastHeartbeat >= HEARTBEAT_GAP_SEC) {
        writeHeartbeat(now);
        lastHeartbeat = now;
      }
      const lines = list.all(since, ctx.config.eventPage);
      const state = pendingQuery.get() || { n: 0, oldest: null };
      const untilSeq = lines.length ? Number(lines[lines.length - 1].seq) : since;
      return { protocol: PROTOCOL_LATEST, gateway_version: GATEWAY_VERSION, db_id: dbId, time: now, events: lines, until_seq: untilSeq,
        max_seq: highestNumber(), self_test: readSelfTest(ctx.config), hints: ctx.hints ? ctx.hints() : {},
        integrity: ctx.integrity ? ctx.integrity() : null,
        integrity_full: ctx.integrityFull ? ctx.integrityFull() : null, emergency: ctx.emergency ? ctx.emergency() : false,
        // only information in the reply to the app's poll: does the gateway accept files (GATEWAY_FILES)? The gateway sends nothing to the app (l12-4)
        files_on: Boolean(ctx.config.files),
        // under Docker without GATEWAY_INNER_NETWORKS every guest counts as outside (lib/inner-networks.js): the app says so on the guests page
        home_network_unknown: Boolean(ctx.config.docker) && !(ctx.config.innerNetworks || []).length,
        open: Number(state.n), oldest_open: state.oldest === null ? null : Number(state.oldest) };
    },
  };
}
