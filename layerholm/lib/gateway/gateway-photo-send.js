// Gateway M8: send the photo of the finished print to the gateway or delete it there. Belongs to lib/gateway/gateway-wish-send.js.
// The app remembers the checksum of the last sent image (wishes.finished_photo_sent) and sends only if it differs from the checksum of the file.
// A rejection by the gateway (400, e.g. "not a valid image") goes to the log and is not repeated every interval; it is remembered as "rejected:<checksum>",
// the owner sees the hint on the wish, and the image does not count as sent (the gateway keeps showing the old one until a new image arrives).
// Entry: createPhotoSend({ db, storage, client, log }) → { open, dispatch }.
import { photoChecksum } from './gateway-pickup.js';

/** Prefix in the memo field finished_photo_sent when the gateway rejected the image. */
export const REJECTED = 'rejected:';

/**
 * Send photo.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {ReturnType<typeof import('./gateway-pickup.js').createPhotoStorage>} deps.storage
 * @param {() => ReturnType<typeof import('./gateway-client.js').createGatewayClient>} deps.client
 * @param {(m: string) => void} deps.log
 * @returns {{ open: (w: Record<string, any>) => boolean, dispatch: (w: Record<string, any>) => Promise<boolean> }}
 */
export function createPhotoSend({ db, storage, client, log }) {
  /** Checksum of the file on the wish (null without photo). @param {Record<string, any>} w @returns {string|null} */
  const target = (w) => { const b = storage.read(w); return b ? photoChecksum(b) : null; };
  /** Must something be sent or deleted? @param {Record<string, any>} w @returns {boolean} */
  const isPending = (w) => Boolean(w.finished_photo || w.finished_photo_sent) && target(w) !== (w.finished_photo_sent || null) && !rejected(w, target(w));
  /** Has the gateway already rejected exactly this image? @param {Record<string, any>} w @param {string|null} sha @returns {boolean} */
  const rejected = (w, sha) => sha !== null && w.finished_photo_sent === `${REJECTED}${sha}`;
  /**
   * Send the photo or delete it, and remember the checksum.
   * @param {Record<string, any>} w row from wishes with gateway_ref
   * @returns {Promise<boolean>} true if something was sent
   */
  async function send(w) {
    const buf = storage.read(w);
    const sha = buf ? photoChecksum(buf) : null;
    if (sha === (w.finished_photo_sent || null) || rejected(w, sha)) return false;
    let remember = sha;
    try {
      if (buf) await client().photo(String(w.gateway_ref), buf);
      else await client().deletePhoto(String(w.gateway_ref));
    } catch (err) {
      if (/** @type {any} */ (err).status !== 400) throw err;
      log(`Gast-Zugang: Foto zu Wunsch ${w.gateway_ref} abgelehnt (${/** @type {Error} */ (err).message})`);
      if (sha) remember = `${REJECTED}${sha}`;
    }
    db.prepare('UPDATE wishes SET finished_photo_sent = ? WHERE id = ?').run(remember, w.id);
    return true;
  }
  return { open: isPending, dispatch: send };
}
