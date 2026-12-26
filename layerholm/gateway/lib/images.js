// Guest images in the gateway: photos a guest attaches to a wish or to a message of a wish (a broken part, measures, a template).
// The flow reuses the way of the files (files.js): the guest uploads one image after the other (POST /api/images, a "loose" image), sees it as thumbnail, can remove it,
// and sends it with the wish or the message (the field "images" holds the ids). The gateway rewrites every image (image-clean.js: no EXIF/GPS/XMP/ICC), scans the upload with
// clamd (mandatory unless the owner switched the scan off with GATEWAY_IMAGE_SCAN=0) and stores only the clean bytes, as BLOB in guest_images.
// Switch: the app tells the gateway with the command features_set (field 'bilder'); default off. Off means: no upload and no attaching, the field is not in options().
// Rights: every access checks the owner; a foreign or unknown id is 404 (never 403, so nothing can be guessed). Images go with the wish or the account (foreign keys).
// Entry: createImages({ db, config, nowSec, scanner, log }).
import { cleanImage, ImageError } from './image-clean.js';
import { emergencyLocked } from './emergency.js';
import { virusFound } from './files.js';
import { checkBytes, countBytes, countUpload, withUploadPlace } from './files-quota.js';
import { functionOn, inTransaction, newId, plural, writeEvent } from './helpers.js';
import { HEADERS, liftShortDeadlineOn } from './http-helpers.js';
import { RequestError } from './sync.js';
import { guestAccountFor, STAFF_IMAGE } from './wish-for-guest.js';

const MB = 1048576;
const IDLE_MS = 60000;
const UPLOADS_PER_DAY = 30;
const ID_FORM = /^[0-9a-f]{16}$/;
const EXTENSION = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/**
 * Image id from a path part or a field.
 * @param {unknown} v
 * @returns {boolean}
 */
export const imageIdForm = (v) => typeof v === 'string' && ID_FORM.test(v);

/**
 * What the guest sees of an image: id, type and size in pixels, no checksum, no times.
 * @param {Record<string, any>} z row of guest_images
 * @returns {{ id: string, type: string, width: number, height: number, size: number }}
 */
export const imageView = (z) => ({ id: String(z.id), type: String(z.type), width: Number(z.width), height: Number(z.height), size: Number(z.size) });

/**
 * Images of a wish: those on the wish itself (message_id null) and those on a message. No bytes.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} ref
 * @returns {Array<{ id: string, message_id: number|null, type: string, width: number, height: number, size: number, sha256: string }>}
 */
export function imagesOfWish(db, ref) {
  return db.prepare('SELECT id, message_id, type, width, height, size, sha256 FROM guest_images WHERE wish_ref = ? ORDER BY created_at, rowid').all(ref)
    .map((z) => ({ ...imageView(z), message_id: z.message_id === null ? null : Number(z.message_id), sha256: String(z.sha256) }));
}

/**
 * Announced size from Content-Length: a whole number from 1 to max. Without it (chunked) the answer is 411; the connection closes after every refusal.
 * @param {import('node:http').IncomingMessage} req
 * @param {number} max bytes
 * @returns {number}
 * @throws {RequestError} 400/411/413
 */
function announcedSize(req, max) {
  const raw = String(req.headers['content-length'] ?? '');
  /** Error after which the connection is closed. @param {number} status @param {string} text @returns {Error} */
  const stop = (status, text) => Object.assign(new RequestError(status, text), { closeAfter: true });
  if (!raw) throw stop(411, 'Die Größe des Fotos fehlt.');
  if (!/^\d{1,12}$/.test(raw) || Number(raw) < 1) throw stop(400, 'Das Foto ist leer oder ungültig.');
  if (Number(raw) > max) throw stop(413, `Das Foto ist zu groß (höchstens ${Math.max(1, Math.floor(max / MB))} MB).`);
  return Number(raw);
}

/**
 * Read the body into memory, at most the announced number of bytes (more is an error, fewer too).
 * @param {import('node:http').IncomingMessage} req
 * @param {number} expected
 * @returns {Promise<Buffer>}
 * @throws {RequestError} 400
 */
async function readBytes(req, expected) {
  const parts = await collectBlocks(req, expected);
  const n = parts.reduce((sum, p) => sum + p.length, 0);
  if (n > expected) throw new RequestError(400, 'Das Foto ist größer als angekündigt.');
  if (n !== expected) throw new RequestError(400, 'Der Upload ist unvollständig.');
  return Buffer.concat(parts);
}

/**
 * Read blocks until the stream ends or more than the expected number of bytes has arrived.
 * @param {import('node:http').IncomingMessage} req
 * @param {number} expected
 * @returns {Promise<Buffer[]>}
 * @throws {RequestError} 400 when the connection breaks off
 */
async function collectBlocks(req, expected) {
  /** @type {Buffer[]} */
  const parts = [];
  let n = 0;
  /** Keep the chunk; false as soon as more than expected has arrived. */
  const take = (/** @type {Buffer} */ block) => { n += block.length; parts.push(block); return n <= expected; };
  try { await drain(req, take); } catch { throw new RequestError(400, 'Der Upload wurde abgebrochen.'); }
  return parts;
}

/**
 * Pass the blocks of a request to a taker until it says stop.
 * @param {import('node:http').IncomingMessage} req
 * @param {(block: Buffer) => boolean} take
 * @returns {Promise<void>}
 */
async function drain(req, take) {
  for await (const block of req) {
    if (!take(block)) return;
  }
}

/**
 * Guest images.
 * @param {{ db: import('node:sqlite').DatabaseSync, config: { imageMaxBytes: number, imagesPerWish: number, imageScan: boolean, clamdMaxBytes: number,
 *   fileDayBytes: number }, nowSec: () => number, scanner?: { scan: (bytes: Buffer) => Promise<{ status: string, signature?: string, reason?: string }> }|null,
 *   log?: (kind: string, fields?: Record<string, unknown>) => void }} ctx
 * @returns {{ on: () => boolean, options: () => object, upload: (account: any, req: import('node:http').IncomingMessage) => Promise<object>,
 *   loose: (account: any) => object[], remove: (account: any, id: string) => { ok: boolean }, send: (res: import('node:http').ServerResponse, account: any, id: string) => void,
 *   attach: (accountId: string, ref: string, ids: string[], messageId: number|null) => number, forSync: (ref: string) => object[],
 *   workshopUpload: (extId: number, raw: Buffer) => Promise<object>, biggest: () => number,
 *   stream: (id: string, res: import('node:http').ServerResponse) => void }}
 */
export function createImages({ db, config, nowSec, scanner = null, log = () => {} }) {
  const running = { accounts: new Set(), count: 0, bytes: 0 };
  /** Is the function on and can the gateway scan (or is the scan switched off by the owner)? */
  const ready = () => functionOn(db, 'images') && (!config.imageScan || Boolean(scanner));
  /** Biggest upload: with a mandatory scan not more than clamd takes. */
  const limit = () => (config.imageScan && scanner ? Math.min(config.imageMaxBytes, config.clamdMaxBytes) : config.imageMaxBytes);

  /** Scan the raw upload; a find, an error or a missing scanner rejects (the owner switched the scan off with GATEWAY_IMAGE_SCAN=0, then nothing is scanned). */
  const scan = async (/** @type {Buffer} */ raw, /** @type {any} */ account, /** @type {number} */ now) => {
    if (!config.imageScan) return;
    if (!scanner) throw new RequestError(503, 'Die Virenprüfung ist nicht eingerichtet. Fotos kann die Werkstatt gerade nicht annehmen.');
    const e = await scanner.scan(raw);
    if (e.status === 'clean') return;
    if (e.status === 'found') {
      virusFound(db, account.kid, e.signature, now);
      log('file_virus', { account: account.kid });
      throw new RequestError(422, 'In dem Foto steckt Schadsoftware. Die Pforte hat es nicht gespeichert.', { virus: true });
    }
    log('scan_error', { reason: e.reason || 'unknown' });
    throw new RequestError(503, 'Die Virenprüfung ist gerade nicht möglich. Das Foto wurde nicht gespeichert. Versuche es später noch einmal.');
  };

  /** Store a clean image as loose image of the account; the guest and the workshop each have their own cap of loose images. */
  const store = (/** @type {any} */ account, /** @type {ReturnType<typeof cleanImage>} */ img, /** @type {number} */ now, /** @type {boolean} */ byStaff) => {
    const id = newId();
    inTransaction(db, () => {
      if (emergencyLocked(db)) throw new RequestError(503, 'Die Pforte ist vorübergehend geschlossen. Das Foto wurde nicht gespeichert.');
      const loose = db.prepare(`SELECT COUNT(*) AS n FROM guest_images WHERE account_id = ? AND wish_ref IS NULL AND ${byStaff ? '' : 'NOT '}${STAFF_IMAGE}`)
        .get(account.kid);
      // twice the guest's cap for the workshop: a send that broke off must not stand in the way of the next one
      if (Number(loose?.n) >= (byStaff ? 2 : 1) * config.imagesPerWish) {
        throw new RequestError(409, `Du hast schon ${config.imagesPerWish} ${plural(config.imagesPerWish,
            'Foto ausgewählt. Entferne es', 'Fotos ausgewählt. Entferne eines')} oder sende erst den Wunsch ab.`);
      }
      db.prepare(`INSERT INTO guest_images (id, account_id, type, bytes, sha256, size, width, height, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, account.kid, img.type, img.bytes, img.sha256, img.bytes.length, img.width, img.height, now);
      if (byStaff) db.prepare('INSERT INTO workshop_images (image_id) VALUES (?)').run(id);
    });
    return imageView({ id, type: img.type, width: img.width, height: img.height, size: img.bytes.length });
  };

  /** Run f with a place in memory (one upload per guest, at most four at the same time). */
  const withPlace = (/** @type {any} */ account, /** @type {() => Promise<any>} */ f) => withUploadPlace(running, account, 0, f);

  /** Check, count, read, clean, scan and store one upload. */
  const take = async (/** @type {any} */ account, /** @type {import('node:http').IncomingMessage} */ req, /** @type {number} */ size, /** @type {number} */ now) => {
    inTransaction(db, () => {
      checkBytes(db, account.kid, size, now, config.fileDayBytes);
      try { countUpload(db, `bild:${account.kid}`, now, UPLOADS_PER_DAY); } catch {
        throw new RequestError(429, `Du hast heute schon ${UPLOADS_PER_DAY} Fotos hochgeladen. Versuche es morgen wieder.`);
      }
    });
    liftShortDeadlineOn(req);
    req.setTimeout(IDLE_MS, () => req.destroy());
    const raw = await readBytes(req, size);
    countBytes(db, account.kid, raw.length, now);
    return finish(account, raw, now, false);
  };
  /** Clean, scan and store the bytes of one image (the end of an upload of a guest and of an image of the workshop). */
  const finish = async (/** @type {any} */ account, /** @type {Buffer} */ raw, /** @type {number} */ now, /** @type {boolean} */ byStaff) => {
    let img;
    try { img = cleanImage(raw, { maxBytes: limit() }); } catch (e) {
      if (e instanceof ImageError) throw new RequestError(400, e.message, { code: e.code });
      throw e;
    }
    await scan(raw, account, now);
    return { image: store(account, img, nowSec(), byStaff) };
  };

  return {
    on: ready,
    /** Data for the form: whether the field is shown at all, the limits and the types. */
    options() {
      return { on: ready(), max_mb: Math.max(1, Math.floor(limit() / MB)), per_wish: config.imagesPerWish, types: ['JPEG', 'PNG', 'WebP'] };
    },
    /** Upload one image (loose, no wish yet). */
    async upload(account, req) {
      if (!ready()) throw Object.assign(new RequestError(503, 'Fotos anhängen ist gerade nicht möglich.'), { closeAfter: true });
      const now = nowSec();
      const size = announcedSize(req, limit());
      try { return await withPlace(account, () => take(account, req, size, now)); } catch (e) {
        if (e instanceof RequestError) /** @type {any} */ (e).closeAfter = true;
        throw e;
      }
    },
    /**
     * Image of the workshop for a guest (path /sync/wish-image, signed port): the same way as an upload of the guest (cleaned, scanned, stored as a loose image of
     * his account, same size limit), but without the daily counters of a guest. It has its own cap of loose images and the guest's list and cap leave it out:
     * until the command wish_for_guest attaches it to the wish, the guest does not see it.
     */
    async workshopUpload(extId, raw) {
      if (!ready()) throw new RequestError(503, 'Fotos anhängen ist gerade nicht möglich.');
      const now = nowSec();
      const account = guestAccountFor(db, extId, now);
      if (raw.length < 1) throw new RequestError(400, 'Das Foto ist leer oder ungültig.');
      if (raw.length > limit()) throw new RequestError(413, `Das Foto ist zu groß (höchstens ${Math.max(1, Math.floor(limit() / MB))} MB).`);
      return finish(account, raw, now, true);
    },
    /** Biggest image the gateway takes now (bytes): what the signed port may read for an upload of the workshop. */
    biggest: () => limit(),
    /** Every own image that is not sent yet, oldest first: the guest sees them again and can remove them. */
    loose: (account) => db.prepare(`SELECT id, type, width, height, size FROM guest_images WHERE account_id = ? AND wish_ref IS NULL AND NOT ${STAFF_IMAGE}
      ORDER BY created_at, rowid`).all(account.kid).map(imageView),
    /** Remove an own image that is not sent yet (loose); a sent image stays with its wish. */
    remove(account, id) {
      const z = imageIdForm(id) ? db.prepare('SELECT id, wish_ref FROM guest_images WHERE id = ? AND account_id = ?').get(id, account.kid) : null;
      if (!z) throw new RequestError(404, 'Foto nicht gefunden.');
      if (z.wish_ref !== null) throw new RequestError(409, 'Das Foto gehört schon zu einem Wunsch und lässt sich nicht mehr entfernen.');
      db.prepare('DELETE FROM guest_images WHERE id = ?').run(id);
      return { ok: true };
    },
    /** Send an own image (the type comes from the stored, checked type, never from the request). */
    send(res, account, id) {
      const z = imageIdForm(id) ? db.prepare('SELECT type, bytes FROM guest_images WHERE id = ? AND account_id = ?').get(id, account.kid) : null;
      if (!z) throw new RequestError(404, 'Foto nicht gefunden.');
      sendBytes(res, String(z.type), /** @type {Uint8Array} */ (z.bytes));
    },
    /**
     * Attach loose images to a wish (and a message of it). Runs inside the transaction of the wish or the message: nothing but own, loose images; not more than imagesPerWish
     * per wish; with the function off or the same image twice the whole send fails.
     */
    attach(accountId, ref, ids, messageId) {
      if (!ids.length) return 0;
      if (!functionOn(db, 'images')) throw new RequestError(503, 'Fotos anhängen ist gerade nicht möglich.');
      const list = [...new Set(ids)];
      const lost = 'Ein Foto gehört nicht (mehr) zu dir. Lade es neu hoch.';
      const mine = db.prepare('SELECT 1 FROM guest_images WHERE id = ? AND account_id = ? AND wish_ref IS NULL');
      for (const id of list) if (!mine.get(id, accountId)) throw new RequestError(400, lost);
      const have = Number(db.prepare('SELECT COUNT(*) AS n FROM guest_images WHERE wish_ref = ?').get(ref)?.n);
      if (have + list.length > config.imagesPerWish) throw new RequestError(409, `Zu einem Wunsch passen höchstens ${config.imagesPerWish} ${plural(config.imagesPerWish,
          'Foto (mit dem', 'Fotos (mit denen')} in den Nachrichten).`);
      for (const id of list) db.prepare('UPDATE guest_images SET wish_ref = ?, message_id = ? WHERE id = ?').run(ref, messageId, id);
      return list.length;
    },
    /** Images of a wish for the app (signed port): ids, types, sizes, checksums. */
    forSync: (ref) => imagesOfWish(db, ref),
    /** Bytes of an image for the app (only images that belong to a wish). */
    stream(id, res) {
      const z = imageIdForm(id) ? db.prepare('SELECT type, bytes, sha256 FROM guest_images WHERE id = ? AND wish_ref IS NOT NULL').get(id) : null;
      if (!z) throw new RequestError(404, 'Foto unbekannt.');
      sendBytes(res, String(z.type), /** @type {Uint8Array} */ (z.bytes), { 'X-File-Sha256': String(z.sha256) });
    },
  };
}

/**
 * Send an image: type from the stored type, no sniffing, nothing may run (sandbox), never cached, fixed file name.
 * @param {import('node:http').ServerResponse} res
 * @param {string} type
 * @param {Uint8Array} bytes
 * @param {Record<string, string>} [extra]
 * @returns {void}
 */
function sendBytes(res, type, bytes, extra = {}) {
  const ext = /** @type {Record<string, string>} */ (EXTENSION)[type] || 'bin';
  res.writeHead(200, { ...HEADERS, 'Content-Type': type, 'Content-Length': bytes.length, 'Content-Disposition': `inline; filename="foto.${ext}"`,
    'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-origin', ...extra });
  res.end(bytes);
}
