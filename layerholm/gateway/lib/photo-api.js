// Photo of the finished print for the guest (M8): GET /api/wishes/<ref>/photo. Only the owner of the wish gets the image (foreign and unknown numbers: 404),
// the content type comes from the database (JPEG or PNG, never SVG), the response must not be cached anywhere and must execute nothing.
// Entry point: sendPhoto(c, account, ref).
import { HEADERS } from './http-helpers.js';
import { functionOn } from './helpers.js';
import { RequestError } from './sync.js';
import { getOwn } from './wish-data.js';

/**
 * Send the photo to the owner of the wish.
 * @param {{ res: import('node:http').ServerResponse, db: import('node:sqlite').DatabaseSync }} c Context of the guest API
 * @param {{ kid: string }} account signed-in account
 * @param {string} ref Wish number from the path
 * @returns {void}
 * @throws {RequestError} 404
 */
export function sendPhoto(c, account, ref) {
  if (!functionOn(c.db, 'pickup')) throw new RequestError(404, 'Nicht gefunden.');
  const w = getOwn(c.db, account.kid, ref);
  const f = c.db.prepare('SELECT type, bytes FROM wish_photos WHERE wish_ref = ?').get(w.ref);
  if (!f) throw new RequestError(404, 'Kein Foto vorhanden.');
  const bytes = /** @type {Uint8Array} */ (f.bytes);
  c.res.writeHead(200, { ...HEADERS, 'Content-Type': String(f.type), 'Content-Length': bytes.length, 'Content-Disposition': 'inline',
    'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-origin' });
  c.res.end(bytes);
}
