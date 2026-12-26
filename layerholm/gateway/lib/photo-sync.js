// Photo of the finished print for the app (internal port, M8): PUT /sync/photo?ref=<wish> stores the photo (the gateway rewrites it, see photo-check.js),
// DELETE /sync/photo?ref=<wish> removes it. One photo per wish, as a BLOB in the database: it disappears with the wish (foreign key, E9).
// Entry point: createPhotoSync({ db, nowSec }) → { put, remove, purge }. The same image once more has no effect.
import { PhotoError, cleanPhoto } from './photo-check.js';
import { RequestError } from './sync.js';
import { refForm } from './wish-input.js';

/**
 * Number of the wish from the query; the wish must exist.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {URL} url
 * @returns {string}
 * @throws {RequestError} 400/404
 */
function wishOutUrl(db, url) {
  const ref = url.searchParams.get('ref') || '';
  if (!refForm(ref)) throw new RequestError(400, 'Wert für „ref“ ungültig.');
  if (!db.prepare('SELECT 1 FROM wishes WHERE ref = ?').get(ref)) throw new RequestError(404, 'Wunsch unbekannt.');
  return ref;
}

/**
 * Photo of the finished print.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number }} ctx
 * @returns {{ put: (url: URL, payload: Buffer) => { ok: boolean, sha256: string, changed: boolean }, remove: (url: URL) => { ok: boolean, deleted: number } }}
 */
export function createPhotoSync({ db, nowSec }) {
  return {
    /** Check the photo, rewrite it and store it (replaces an existing one). */
    put(url, body) {
      const ref = wishOutUrl(db, url);
      let f;
      try { f = cleanPhoto(body); } catch (e) {
        if (e instanceof PhotoError) throw new RequestError(400, `Foto abgelehnt: ${e.message}.`);
        throw e;
      }
      const old = db.prepare('SELECT sha256 FROM wish_photos WHERE wish_ref = ?').get(ref);
      if (old && old.sha256 === f.sha256) return { ok: true, sha256: f.sha256, changed: false };
      db.prepare(`INSERT INTO wish_photos (wish_ref, type, bytes, sha256, size, created_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (wish_ref) DO UPDATE SET type = excluded.type, bytes = excluded.bytes, sha256 = excluded.sha256, size = excluded.size, created_at = excluded.created_at`)
        .run(ref, f.mime_type, f.bytes, f.sha256, f.bytes.length, nowSec());
      return { ok: true, sha256: f.sha256, changed: true };
    },
    /** Remove the photo (if there is none, that is fine). */
    remove(url) {
      const ref = wishOutUrl(db, url);
      return { ok: true, deleted: Number(db.prepare('DELETE FROM wish_photos WHERE wish_ref = ?').run(ref).changes) };
    },
  };
}
