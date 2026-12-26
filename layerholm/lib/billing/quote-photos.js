// Product photos in the quote (feature quote_photos): up to MAX_PHOTOS JPEGs per project, each with a caption, kept in the database
// (table quote_photos, removed with the project). The quote (PDF, print view, mail) lists them as positions without price.
// The same checks as for the photo per spool: only JPEG, metadata stripped on the server, size limits (lib/inventory/spool-photo.js).
// Routes (area quotephoto): GET list?project= · GET image?id= · POST save?project= { image, caption } · PUT update?id= { caption } · DELETE remove?id=.
import { mustExist } from '../http/http-error.js';
import { photoFromDataUrl } from '../inventory/spool-photo.js';
import { forgetRestoredPhoto } from '../db/trash.js';

/** @typedef {import('../core/core.js').Core} Core */
/** @typedef {import('../core/types.js').RouteTable} RouteTable */
/**
 * What createQuotePhotoRoutes adds to the core.
 * @typedef {object} CoreQuotePhotoRoutes
 * @property {RouteTable} QUOTEPHOTO_ROUTES
 */

/** Most photos per project (a quote with more pictures stops being a quote) */
export const MAX_PHOTOS = 6;
/** Longest caption in characters */
export const CAPTION_MAX = 120;
const HTTP = { OK: 200, CREATED: 201, BAD_REQUEST: 400, FORBIDDEN: 403, CONFLICT: 409 };

/**
 * Photos of a project as the quote needs them (with the picture as data URL). Empty while the feature is off.
 * @param {import('../core/types.js').Db} db
 * @param {(key: string) => boolean} functionAn feature check
 * @param {number} projectId
 * @returns {Array<{ id: number, caption: string, image: string }>}
 */
export function quotePhotosFor(db, functionAn, projectId) {
  if (!functionAn('quote_photos')) return [];
  return db.prepare('SELECT id, caption, image FROM quote_photos WHERE project_id = ? ORDER BY id').all(projectId)
    .map((r) => ({ id: r.id, caption: r.caption, image: `data:image/jpeg;base64,${Buffer.from(r.image).toString('base64')}` }));
}

/**
 * Wrap a quote builder so that its result carries the product photos of the project.
 * @param {import('../core/types.js').Db} db
 * @param {(key: string) => boolean} functionAn feature check
 * @param {(pid: number, body?: any) => Record<string, any>} offer quote builder (lib/billing/invoice-issue.js)
 * @returns {(pid: number, body?: any) => Record<string, any>}
 */
export function withQuotePhotos(db, functionAn, offer) {
  return (pid, body) => ({ ...offer(pid, body), photos: quotePhotosFor(db, functionAn, pid) });
}

/**
 * Caption from the browser: text, shortened rules checked.
 * @param {unknown} value
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {string}
 * @throws {Error} 400 when the caption is too long
 */
function cleanCaption(value, HttpError) {
  const caption = String(value ?? '').trim();
  if (caption.length > CAPTION_MAX) throw new HttpError(HTTP.BAD_REQUEST, `Die Beschriftung darf höchstens ${CAPTION_MAX} Zeichen haben`);
  return caption;
}

/**
 * Routes of the product photos.
 * @param {Core} core shared core (lib/core/core.js)
 * @returns {void}
 */
export function createQuotePhotoRoutes(core) {
  const { db, HttpError, getRow, readBody, reply, queryId, functionAn, logEvent } = core;

  /** Feature switch. @returns {void} */
  function mustBeOn() {
    if (!functionAn('quote_photos')) throw new HttpError(HTTP.FORBIDDEN, 'Produktfotos im Angebot sind unter Einstellungen › Funktionen ausgeschaltet');
  }
  /** Project of ?project=. @param {URL} url @returns {Record<string, any>} */
  function projectOf(url) {
    return mustExist(getRow('projects', Number(url.searchParams.get('project'))), 'Projekt nicht gefunden');
  }
  /** Photo row of ?id=. @param {URL} url @returns {Record<string, any>} */
  function photoOf(url) {
    return mustExist(db.prepare('SELECT id, project_id, caption, bytes FROM quote_photos WHERE id = ?').get(queryId(url)), 'Foto nicht gefunden');
  }

  /** List of a project without the pictures. @param {{ res: any, url: URL }} route @returns {true} */
  function list({ res, url }) {
    const rows = db.prepare('SELECT id, caption, bytes FROM quote_photos WHERE project_id = ? ORDER BY id').all(projectOf(url).id);
    return reply(res, HTTP.OK, { max: MAX_PHOTOS, photos: functionAn('quote_photos') ? rows : [] });
  }
  /** The picture. @param {{ res: any, url: URL }} route @returns {true} */
  function image({ res, url }) {
    const row = mustExist(db.prepare('SELECT image FROM quote_photos WHERE id = ?').get(photoOf(url).id), 'Foto nicht gefunden');
    res.writeHead(HTTP.OK, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.end(Buffer.from(row.image));
    return true;
  }
  /** Add a photo. @param {{ req: any, res: any, url: URL }} route @returns {Promise<true>} */
  async function save({ req, res, url }) {
    mustBeOn();
    const project = projectOf(url);
    const count = /** @type {{ n: number }} */ (db.prepare('SELECT COUNT(*) AS n FROM quote_photos WHERE project_id = ?').get(project.id)).n;
    if (count >= MAX_PHOTOS) throw new HttpError(HTTP.CONFLICT, `Mehr als ${MAX_PHOTOS} Fotos je Angebot sind nicht möglich. Lösche erst eins`);
    const body = await readBody(req);
    let jpeg;
    try { jpeg = photoFromDataUrl(body.image); } catch (e) { throw new HttpError(e.status || HTTP.BAD_REQUEST, e.message); }
    const caption = cleanCaption(body.caption, HttpError);
    const made = db.prepare('INSERT INTO quote_photos (project_id, caption, image, bytes) VALUES (?, ?, ?, ?)').run(project.id, caption, jpeg, jpeg.length);
    logEvent('info', 'Angebotsfoto', `Foto für Projekt ${project.id} hinzugefügt`, (req.me && req.me.name) || null);
    return reply(res, HTTP.CREATED, { ok: true, id: Number(made.lastInsertRowid) });
  }
  /** Change the caption. @param {{ req: any, res: any, url: URL }} route @returns {Promise<true>} */
  async function update({ req, res, url }) {
    mustBeOn();
    const photo = photoOf(url);
    db.prepare('UPDATE quote_photos SET caption = ? WHERE id = ?').run(cleanCaption((await readBody(req)).caption, HttpError), photo.id);
    return reply(res, HTTP.OK, { ok: true });
  }
  /** Delete a photo. @param {{ req: any, res: any, url: URL }} route @returns {true} */
  function remove({ req, res, url }) {
    const photo = photoOf(url);
    db.prepare('DELETE FROM quote_photos WHERE id = ?').run(photo.id);
    forgetRestoredPhoto(db, 'quote_photos', photo.id);
    logEvent('info', 'Angebotsfoto', `Foto ${photo.id} gelöscht`, (req.me && req.me.name) || null);
    return reply(res, HTTP.OK, { ok: true });
  }

  /** @type {RouteTable} */
  const QUOTEPHOTO_ROUTES = { list: { GET: list }, image: { GET: image }, save: { POST: save }, update: { PUT: update }, remove: { DELETE: remove } };
  Object.assign(core, /** @satisfies {CoreQuotePhotoRoutes} */ ({ QUOTEPHOTO_ROUTES }));
}
