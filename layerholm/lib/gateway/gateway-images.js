// Photos of guests in the app (extension "photo attachments"): the list of photos comes with the wish (GET /sync/wish, field images, signed by the gateway); the app
// notes each new one as "pending" and fetches the bytes in the next round (GET /sync/images/<id>, size limited), checks them (lib/guests/wish-images.js imageCheck)
// and stores them. A network error is tried again; a photo that never fits (wrong checksum, type, size, 4xx from the gateway) is marked "rejected" with a reason.
// Without the function "guest_gateway_photos" the app notes the photos but fetches nothing. Entry: createGatewayImages({ db, gateway, imagesOn, log }) → { register, pull }.
import { nowIso } from '../core/input-values.js';
import { foreignText } from './gateway-client.js';
import { IMAGE_MAX_BYTES, IMAGE_TYPES, imageCheck } from '../guests/wish-images.js';
import { cutText } from '../../shared/cut-text.js';

/** that many photos per round (each one lies in memory while it is checked) */
const PER_ROUND = 4;
/** that often a photo may fail (network, 5xx) before it is rejected; a round takes about 20 seconds */
const ATTEMPTS_MAX = 8;
const REASON_MAX = 200;
const HTTP_CLIENT_FROM = 400;
const HTTP_SERVER_FROM = 500;
const HTTP_REPEATABLE = [408, 429];

/**
 * Is the error one that never goes away (the gateway answers 4xx except 408 and 429)?
 * @param {any} err
 * @returns {boolean}
 */
const permanent = (err) => Number(err?.status) >= HTTP_CLIENT_FROM && Number(err.status) < HTTP_SERVER_FROM && !HTTP_REPEATABLE.includes(err.status);

/**
 * Photos of the app that wait for their bytes or were rejected: the gateway client and the table.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {() => ({ connection: { client: any } }|null)} deps.gateway
 * @param {() => boolean} deps.imagesOn function "guest_gateway_photos"
 * @param {(m: string) => void} [deps.log]
 * @returns {{ register: (wishId: number, list: Array<{ id: string, messageId: number|null, type: string, width: number|null, height: number|null, size: number,
 *   sha256: string }>) => number, pull: () => Promise<number> }}
 */
export function createGatewayImages({ db, gateway, imagesOn, log = () => {} }) {
  /** Reject a photo for good (the reason is for the workshop, not for the guest). */
  const reject = (/** @type {number} */ id, /** @type {string} */ reason) => {
    db.prepare("UPDATE wish_images SET status = 'rejected', reason = ?, bytes = NULL WHERE id = ?").run(cutText(foreignText(reason), REASON_MAX), id);
  };
  /** Fetch, check and store one photo. */
  const take = async (/** @type {Record<string, any>} */ row) => {
    const p = gateway();
    if (!p) return;
    try {
      const got = await p.connection.client.image(String(row.gateway_id), Math.min(IMAGE_MAX_BYTES, Number(row.size) + 1));
      const reason = imageCheck(got.buf, { type: String(row.type), size: Number(row.size), sha256: String(row.sha256) }, got.sha256);
      if (reason) { reject(Number(row.id), reason); log(`Gast-Zugang: Foto ${row.gateway_id} abgelehnt (${reason})`); return; }
      db.prepare("UPDATE wish_images SET bytes = ?, status = 'ok', reason = NULL WHERE id = ?").run(got.buf, row.id);
    } catch (e) {
      const text = e instanceof Error ? e.message : 'unknown';
      const n = Number(row.attempts) + 1;
      if (permanent(e) || n >= ATTEMPTS_MAX) {
        reject(Number(row.id), permanent(e) ? 'Der Gast-Zugang hat das Foto nicht mehr.' : 'Das Foto ließ sich nicht holen.');
        log(`Gast-Zugang: Foto ${row.gateway_id} aufgegeben (${text})`);
        return;
      }
      if (!/nicht erreichbar/.test(text)) db.prepare('UPDATE wish_images SET attempts = ? WHERE id = ?').run(n, row.id);
    }
  };
  return {
    /** Note the photos of a wish from the gateway (new ones as pending); returns how many are new. */
    register(wishId, list) {
      const insert = db.prepare(`INSERT OR IGNORE INTO wish_images (wish_id, gateway_id, message_gateway_id, type, size, width, height, sha256, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      let n = 0;
      for (const i of list) {
        if (!IMAGE_TYPES[i.type]) continue;
        n += Number(insert.run(wishId, i.id, i.messageId, i.type, i.size, i.width, i.height, i.sha256, nowIso()).changes);
      }
      return n;
    },
    /** One round: fetch the next pending photos (only with the function on). Returns how many were looked at. */
    async pull() {
      if (!imagesOn()) return 0;
      const rows = db.prepare("SELECT * FROM wish_images WHERE status = 'pending' ORDER BY id LIMIT ?").all(PER_ROUND);
      for (const r of rows) await take(r);
      return rows.length;
    },
  };
}
