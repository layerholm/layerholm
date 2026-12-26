// Spool photos on the way back to incoming: the spool rows are deleted there (their photos go with them, ON DELETE CASCADE), so the incoming
// draft keeps the images. Each line carries photo_ref (hash of the image), the draft a map photos { ref: Base64 } that only the server sees.
import { createHash } from 'node:crypto';

/** @typedef {import('../core/types.js').Db} Db */

/** Length of a photo reference (hex characters) */
const REF_LENGTH = 16;

/** Parsed draft of an incoming row, {} when unreadable. @param {string|undefined} text @returns {Record<string, any>} */
function parseDraft(text) {
  try { return JSON.parse(String(text)) || {}; } catch { return {}; }
}

/**
 * Read the photos of spools that are about to leave the stock.
 * @param {Db} db
 * @param {Record<string, any>[]} spools spool rows
 * @returns {{ spools: Record<string, any>[], photos: Record<string, string> }} rows with photo_ref where a photo exists, and the images
 */
export function takeSpoolPhotos(db, spools) {
  const photos = /** @type {Record<string, string>} */ ({});
  const select = db.prepare('SELECT image FROM spool_photos WHERE spool_id = ?');
  const marked = spools.map((spool) => {
    const row = /** @type {any} */ (select.get(spool.id));
    if (!row) return spool;
    const image = Buffer.from(row.image), ref = createHash('sha256').update(image).digest('hex').slice(0, REF_LENGTH);
    photos[ref] = image.toString('base64');
    return { ...spool, photo_ref: ref };
  });
  return { spools: marked, photos };
}

/**
 * The photos map to store with a draft: what the stored entry already had plus new ones, only for references a line still uses.
 * @param {string|undefined} stored draft text of the entry so far
 * @param {Record<string, string>} added new images
 * @param {Record<string, any>[]} items lines of the draft to store
 * @returns {Record<string, string>|undefined} undefined when no line has a photo
 */
export function draftPhotos(stored, added, items) {
  const all = { ...parseDraft(stored).photos, ...added };
  const used = items.map((item) => item?.photo_ref).filter((ref) => Object.hasOwn(all, ref));
  return used.length ? Object.fromEntries(used.map((ref) => [ref, all[ref]])) : undefined;
}

/**
 * Give a freshly booked spool the photo its line refers to.
 * @param {Db} db
 * @param {number} spoolId new spool
 * @param {string|undefined} ref photo_ref of the line
 * @returns {void}
 */
export function bookSpoolPhoto(db, spoolId, ref) {
  if (!ref) return;
  for (const row of /** @type {any[]} */ (db.prepare('SELECT draft FROM incoming').all())) {
    const photos = parseDraft(row.draft).photos;
    if (!photos || !Object.hasOwn(photos, ref)) continue;
    const image = Buffer.from(photos[ref], 'base64');
    db.prepare('INSERT INTO spool_photos (spool_id, image, bytes) VALUES (?, ?, ?)').run(spoolId, image, image.length);
    return;
  }
}

/** A draft text without the images (for the export). @param {string} text @returns {string} */
export function draftWithoutPhotos(text) {
  const draft = parseDraft(text);
  return draft.photos ? JSON.stringify({ ...draft, photos: undefined }) : text;
}
