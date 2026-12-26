// Photo per spool (feature spool_photo): one JPEG per spool, kept in the database (table spool_photos), so it travels with every backup and
// goes away with the spool (ON DELETE CASCADE). The browser shrinks the photo first; the server does not trust that: it accepts only a JPEG,
// strips everything that is not needed to show the picture (EXIF with place and device, comments, thumbnails, trailing bytes) and refuses
// big images. Routes (area spoolphoto): GET ids · GET image?id= · PUT save?id= { image: data URL } · DELETE remove?id=.
import { mustExist } from '../http/http-error.js';
import { forgetRestoredPhoto } from '../db/trash.js';

/** @typedef {import('../core/core.js').Core} Core */
/** @typedef {import('../core/types.js').RouteTable} RouteTable */
/**
 * What createSpoolPhotoRoutes adds to the core.
 * @typedef {object} CoreSpoolPhotoRoutes
 * @property {RouteTable} SPOOLPHOTO_ROUTES
 */

/** Largest upload (decoded) the server looks at, in bytes */
export const PHOTO_UPLOAD_MAX = 1_500_000;
/** Largest stored photo after stripping, in bytes */
export const PHOTO_STORED_MAX = 400_000;
/** HTTP statuses used here */
const HTTP = { OK: 200, BAD_REQUEST: 400, FORBIDDEN: 403, TOO_LARGE: 413 };
/** Bytes in a kilobyte as shown to the user */
const BYTES_PER_KB = 1000;
/** Longest side of a stored photo in pixels */
export const PHOTO_SIDE_MAX = 1600;
/** JPEG marker bytes: every marker starts with PREFIX; SOF0 to SOF2 carry the size, APP0 to APP15 and COM carry metadata. */
const M = { PREFIX: 0xff, SOI: 0xd8, EOI: 0xd9, SOS: 0xda, TEM: 0x01, RST0: 0xd0, RST7: 0xd7, APP0: 0xe0, APP15: 0xef, COM: 0xfe, SOF0: 0xc0, SOF2: 0xc2, STUFF: 0x00 };
/** Offsets inside a segment starting at its prefix byte: length (2 bytes), then in a SOF segment precision (1), height (2), width (2) */
const SEG = { LENGTH: 2, HEIGHT: 5, WIDTH: 7, HEADER: 4, MIN_LENGTH: 2 };
const CORRUPT = 'Das JPEG-Bild ist beschädigt';

/** Markers without a length field (stand-alone). @param {number} marker @returns {boolean} */
function hasNoLength(marker) {
  return marker === M.TEM || (marker >= M.RST0 && marker <= M.SOI);
}

/** Markers that carry metadata (EXIF, XMP, ICC, thumbnails, comments). @param {number} marker @returns {boolean} */
function isMetadata(marker) {
  return (marker >= M.APP0 && marker <= M.APP15) || marker === M.COM;
}

/**
 * Where the entropy-coded data after a scan header ends: the next marker that is neither a stuffed 0xFF00 nor a restart marker.
 * @param {Buffer} buf JPEG
 * @param {number} from First byte after the SOS header
 * @returns {number} Offset of the next marker (buf.length if there is none)
 */
function scanEnd(buf, from) {
  for (let i = from; i < buf.length - 1; i++) {
    const next = buf[i + 1];
    if (buf[i] === M.PREFIX && next !== M.STUFF && next !== M.PREFIX && !(next >= M.RST0 && next <= M.RST7)) return i;
  }
  return buf.length;
}

/**
 * One segment with a length field.
 * @param {Buffer} buf JPEG
 * @param {number} pos Offset of its prefix byte
 * @returns {{ end: number, size: { width: number, height: number }|null }} end = offset after the segment; size only for SOF segments
 * @throws {Error} when the length does not fit
 */
function readSegment(buf, pos) {
  if (pos + SEG.HEADER > buf.length) throw new Error(CORRUPT);
  const length = buf.readUInt16BE(pos + SEG.LENGTH), end = pos + SEG.LENGTH + length;
  if (length < SEG.MIN_LENGTH || end > buf.length) throw new Error(CORRUPT);
  const marker = buf[pos + 1];
  const isSof = marker >= M.SOF0 && marker <= M.SOF2;
  return { end, size: isSof ? { height: buf.readUInt16BE(pos + SEG.HEIGHT), width: buf.readUInt16BE(pos + SEG.WIDTH) } : null };
}

/**
 * Close the cleaned JPEG with the end marker and check that a size was found.
 * @param {Buffer[]} parts Kept segments
 * @param {{ width: number, height: number }} size From the SOF segment
 * @returns {{ jpeg: Buffer, width: number, height: number }}
 * @throws {Error} when no size was found
 */
function finishJpeg(parts, size) {
  if (!size.width || !size.height) throw new Error('Das JPEG-Bild ist unvollständig');
  return { jpeg: Buffer.concat([...parts, Buffer.from([M.PREFIX, M.EOI])]), ...size };
}

/**
 * Remove metadata from a JPEG and read its size.
 * @param {Buffer} buf Uploaded JPEG
 * @returns {{ jpeg: Buffer, width: number, height: number }} cleaned JPEG: only the segments the picture needs, nothing after the end marker
 * @throws {Error} with a German text when the file is not a well-formed JPEG
 */
export function stripJpeg(buf) {
  if (buf.length < SEG.HEADER || buf[0] !== M.PREFIX || buf[1] !== M.SOI) throw new Error('Das ist kein JPEG-Bild');
  /** @type {Buffer[]} */
  const parts = [Buffer.from([M.PREFIX, M.SOI])], size = { width: 0, height: 0 };
  let pos = 2;
  while (pos < buf.length - 1) {
    const marker = buf[pos + 1];
    if (buf[pos] !== M.PREFIX) throw new Error(CORRUPT);
    if (marker === M.PREFIX) { pos++; continue; }
    if (marker === M.EOI) return finishJpeg(parts, size);
    if (hasNoLength(marker)) { pos += 2; continue; }
    const seg = readSegment(buf, pos);
    if (seg.size) Object.assign(size, seg.size);
    const next = marker === M.SOS ? scanEnd(buf, seg.end) : seg.end;
    if (marker === M.SOS || !isMetadata(marker)) parts.push(buf.subarray(pos, next));
    pos = next;
  }
  throw new Error('Das JPEG-Bild ist unvollständig');
}

/**
 * Photo from the browser (data URL) → cleaned JPEG ready to store.
 * @param {unknown} image data:image/jpeg;base64,… as sent by the browser
 * @returns {Buffer}
 * @throws {Error} with a German text (message) and a status (status) for the route
 */
export function photoFromDataUrl(image) {
  /** @param {number} status @param {string} text @returns {Error} */
  const fail = (status, text) => Object.assign(new Error(text), { status });
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(image || ''));
  if (!match) throw fail(HTTP.BAD_REQUEST, 'Das Foto muss ein JPEG-Bild sein');
  const raw = Buffer.from(match[1], 'base64');
  if (raw.length > PHOTO_UPLOAD_MAX) throw fail(HTTP.TOO_LARGE, 'Das Foto ist zu groß');
  let clean;
  try { clean = stripJpeg(raw); } catch (e) { throw fail(HTTP.BAD_REQUEST, e.message); }
  if (Math.max(clean.width, clean.height) > PHOTO_SIDE_MAX) throw fail(HTTP.TOO_LARGE, `Die längste Seite des Fotos darf höchstens ${PHOTO_SIDE_MAX} Punkte haben`);
  if (clean.jpeg.length > PHOTO_STORED_MAX) throw fail(HTTP.TOO_LARGE, `Das Foto ist größer als ${Math.round(PHOTO_STORED_MAX / BYTES_PER_KB)} KB. Verkleinere es`);
  return clean.jpeg;
}

/**
 * Routes of the photo per spool.
 * @param {Core} core shared core (lib/core/core.js)
 * @returns {void}
 */
export function createSpoolPhotoRoutes(core) {
  const { db, HttpError, getRow, readBody, reply, queryId, functionAn, logEvent } = core;

  /** Feature switch: off behaves like an unknown area. @returns {void} */
  function mustBeOn() {
    if (!functionAn('spool_photo')) throw new HttpError(HTTP.FORBIDDEN, 'Rollenfotos sind unter Einstellungen › Funktionen ausgeschaltet');
  }

  /** Spool of ?id=. @param {URL} url @returns {Record<string, any>} */
  function spoolOf(url) {
    return mustExist(getRow('spools', queryId(url)), 'Rolle nicht gefunden');
  }

  /** Spools that have a photo (empty while the feature is off). @param {{ res: any }} route @returns {true} */
  function listIds({ res }) {
    const ids = functionAn('spool_photo') ? db.prepare('SELECT spool_id FROM spool_photos').all().map((r) => r.spool_id) : [];
    return reply(res, HTTP.OK, { ids });
  }

  /** Store the photo of a spool. @param {{ req: any, res: any, url: URL }} route @returns {Promise<true>} */
  async function save({ req, res, url }) {
    mustBeOn();
    const spool = spoolOf(url);
    let jpeg;
    try { jpeg = photoFromDataUrl((await readBody(req)).image); } catch (e) { throw new HttpError(e.status || HTTP.BAD_REQUEST, e.message); }
    forgetRestoredPhoto(db, 'spool_photos', spool.id);
    db.prepare(`INSERT INTO spool_photos (spool_id, image, bytes) VALUES (?, ?, ?)
      ON CONFLICT(spool_id) DO UPDATE SET image = excluded.image, bytes = excluded.bytes, created_at = CURRENT_TIMESTAMP`).run(spool.id, jpeg, jpeg.length);
    logEvent('info', 'Rollenfoto', `Foto für Rolle ${spool.id} gespeichert (${Math.round(jpeg.length / BYTES_PER_KB)} KB)`, (req.me && req.me.name) || null);
    return reply(res, HTTP.OK, { ok: true, bytes: jpeg.length });
  }

  /** Remove the photo of a spool. @param {{ req: any, res: any, url: URL }} route @returns {true} */
  function remove({ req, res, url }) {
    const spool = spoolOf(url);
    forgetRestoredPhoto(db, 'spool_photos', spool.id);
    if (db.prepare('DELETE FROM spool_photos WHERE spool_id = ?').run(spool.id).changes) {
      logEvent('info', 'Rollenfoto', `Foto der Rolle ${spool.id} gelöscht`, (req.me && req.me.name) || null);
    }
    return reply(res, HTTP.OK, { ok: true });
  }

  /** The photo itself. @param {{ res: any, url: URL }} route @returns {true} */
  function image({ res, url }) {
    const row = mustExist(db.prepare('SELECT image FROM spool_photos WHERE spool_id = ?').get(spoolOf(url).id), 'Kein Foto vorhanden');
    res.writeHead(HTTP.OK, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.end(Buffer.from(row.image));
    return true;
  }

  /** @type {RouteTable} */
  const SPOOLPHOTO_ROUTES = {
    ids: { GET: listIds },
    image: { GET: image },
    save: { PUT: save },
    remove: { DELETE: remove },
  };
  Object.assign(core, /** @satisfies {CoreSpoolPhotoRoutes} */ ({ SPOOLPHOTO_ROUTES }));
}
