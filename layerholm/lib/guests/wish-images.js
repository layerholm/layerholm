// Photos that guests attach to a wish or to a message (extension "photo attachments", app side). The gateway has already removed the metadata and checked the file;
// the app takes the bytes over only after its own check (type from the magic bytes, size, SHA-256 from the signed list) and keeps them in the table wish_images
// (BLOB, no second folder: deleting the wish or the guest deletes the photos with it). Served only through GET /api/wishes/<id>/image?n=<n> for signed-in
// users who may see wishes, with the stored type, nosniff, a fixed file name and a sandbox policy; never with a type taken from the request.
// Entry: ensureImageTable, imageCheck, imagesOfWish, imageSend, imagesDelete, imagesForInfo.
import crypto from 'node:crypto';

/** Allowed types: what the gateway lets through (JPEG, PNG, WebP) */
export const IMAGE_TYPES = /** @type {Record<string, string>} */ ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' });
/** Largest photo the app takes from the gateway (the gateway allows at most 25 MB; a little room) */
export const IMAGE_MAX_BYTES = 26 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const REASON_MAX = 200;
const MARKER = 0xff;
const SOI_CODE = 0xd8;
const RIFF_BYTES = 12;
const FOURCC = 4;
const JPEG_MAGIC_BYTES = 3;
const FORMAT_AT = 8;

/**
 * Create the table (BLOB per photo) and the link column of the messages.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function ensureImageTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS wish_images (id INTEGER PRIMARY KEY AUTOINCREMENT, wish_id INTEGER NOT NULL, gateway_id TEXT NOT NULL UNIQUE,
    message_gateway_id INTEGER, type TEXT NOT NULL, size INTEGER NOT NULL, width INTEGER, height INTEGER, sha256 TEXT NOT NULL, bytes BLOB,
    status TEXT NOT NULL DEFAULT 'pending', reason TEXT, attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`);
  db.exec('CREATE INDEX IF NOT EXISTS wish_images_wish ON wish_images(wish_id)');
}

/**
 * Type of an image from its first bytes (magic bytes); never from a name or a header of the request.
 * @param {Buffer} b
 * @returns {string|null} 'image/jpeg', 'image/png', 'image/webp' or null
 */
export function typeOf(b) {
  if (b.length >= JPEG_MAGIC_BYTES && b[0] === MARKER && b[1] === SOI_CODE && b[2] === MARKER) return 'image/jpeg';
  if (b.length >= PNG_SIGNATURE.length && b.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return 'image/png';
  if (b.length >= RIFF_BYTES && b.toString('latin1', 0, FOURCC) === 'RIFF' && b.toString('latin1', FORMAT_AT, RIFF_BYTES) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * Check the bytes of a photo against what the gateway announced: size, SHA-256 (from the signed list and from the header of the answer) and type from the magic bytes.
 * @param {Buffer} buf
 * @param {{ type: string, size: number, sha256: string }} info announced by the gateway
 * @param {string} headerSha SHA-256 from the header of the answer
 * @returns {string|null} reason for a rejection, null when everything fits
 */
export function imageCheck(buf, info, headerSha) {
  if (buf.length !== info.size) return 'Die Größe stimmt nicht mit der Angabe der Pforte überein.';
  const sum = crypto.createHash('sha256').update(buf).digest('hex');
  if (sum !== info.sha256 || sum !== headerSha) return 'Die Prüfsumme stimmt nicht.';
  const real = typeOf(buf);
  if (!real || real !== info.type) return 'Das Foto ist kein JPEG, PNG oder WebP.';
  return null;
}

/**
 * Photos of a wish for the list (no bytes): the id of the message in the app comes from the link column of the history.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {Array<{ id: number, message_id: number|null, type: string, width: number|null, height: number|null, size: number, status: string, reason: string|null }>}
 */
export function imagesOfWish(db, wishId) {
  try {
    return db.prepare(`SELECT i.id, m.id AS message_id, i.type, i.width, i.height, i.size, i.status, i.reason FROM wish_images i
      LEFT JOIN wish_messages m ON m.wish_id = i.wish_id AND m.gateway_id = i.message_gateway_id AND i.message_gateway_id IS NOT NULL
      WHERE i.wish_id = ? ORDER BY i.id`).all(wishId).map((z) => ({ id: Number(z.id), message_id: z.message_id === null ? null : Number(z.message_id), type: String(z.type),
      width: z.width === null ? null : Number(z.width), height: z.height === null ? null : Number(z.height), size: Number(z.size), status: String(z.status),
      reason: z.reason === null ? null : String(z.reason) }));
  } catch { return []; } // partial database (tests, older file): no table, no photos
}

/**
 * Send one photo of a wish. The type is the stored, checked type; the browser may not guess (nosniff), nothing in the file may run (sandbox).
 * @param {any} res
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @param {unknown} n id of the photo (query value)
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {void}
 */
export function imageSend(res, db, wishId, n, HttpError) {
  if (typeof n !== 'string' || !/^[0-9]{1,9}$/.test(n)) throw new HttpError(400, 'Foto-Nummer ungültig');
  const z = db.prepare("SELECT type, bytes FROM wish_images WHERE id = ? AND wish_id = ? AND status = 'ok' AND bytes IS NOT NULL").get(Number(n), wishId);
  const ext = z ? IMAGE_TYPES[String(z.type)] : null;
  if (!z || !ext) throw new HttpError(404, 'Kein Foto');
  const bytes = /** @type {Uint8Array} */ (z.bytes);
  res.writeHead(200, { 'Content-Type': String(z.type), 'Content-Length': bytes.length, 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `inline; filename="foto.${ext}"`,
    'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'private, no-store' });
  res.end(bytes);
}

/**
 * Delete all photos of a wish (with the wish, the guest or the history).
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {number} how many rows went
 */
export function imagesDelete(db, wishId) {
  try { return Number(db.prepare('DELETE FROM wish_images WHERE wish_id = ?').run(wishId).changes); } catch { return 0; } // no table: nothing to delete
}

/**
 * Photos of a wish for the disclosure (Art. 15): metadata only, no bytes.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {Array<{ mime_type: string, size_bytes: number, width_px: number|null, height_px: number|null, attached_to: string, state: string,
 *   created_at: string }>}
 */
export function imagesForInfo(db, wishId) {
  try {
    return db.prepare('SELECT type, size, width, height, message_gateway_id, status, created_at FROM wish_images WHERE wish_id = ? ORDER BY id').all(wishId)
      .map((z) => ({ mime_type: String(z.type), size_bytes: Number(z.size), width_px: z.width === null ? null : Number(z.width),
        height_px: z.height === null ? null : Number(z.height), attached_to: z.message_gateway_id === null ? 'Wunsch' : 'Nachricht',
        state: { ok: 'Gespeichert', pending: 'wird geholt', rejected: 'Abgelehnt' }[/** @type {'ok'} */ (z.status)] || String(z.status),
        created_at: String(z.created_at).slice(0, REASON_MAX) }));
  } catch { return []; } // no table: no photos
}
