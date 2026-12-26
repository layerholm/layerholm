// Photo for a print wish (guests with invitation and everyone else): JPEG or PNG as data URL, stored without metadata.
// The browser shrinks the image beforehand and re-saves it (public/print-wishes.js); for safety the server once more removes
// APP1–APP15/COM (JPEG, cut at the first image end) or all PNG chunks outside an allowlist.
// Storage <data>/wish-photos/<wish>.jpg|png (not in the night package), column photo on the wish.
import { writeWhole } from '../core/write-failure.js';
import fs from 'node:fs';
import path from 'node:path';

/** Photo: the browser shrinks it beforehand; at most 1.5 MB after decoding */
const MAX_PHOTO_BYTES = 1.5 * 1024 * 1024;
const PHOTO_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png' };
const PHOTO_MIME = { jpg: 'image/jpeg', png: 'image/png' };
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
/** PNG chunks that stay (allowlist: image, color, transparency, pixel size) – everything else is dropped (eXIf, text, time, caBX …) */
const PNG_ALLOWED = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'cICP', 'bKGD', 'pHYs']);
const JPEG_SOS = 0xda, JPEG_EOI = 0xd9, JPEG_RST0 = 0xd0, JPEG_RST7 = 0xd7;
/** Name of the photo file on the wish (digits and extension only – never a path) */
const PHOTO_NAME_RE = /^\d+\.(jpg|png)$/;

/**
 * End of the image data after an SOS block: the next real marker (0xFF followed by something other than 0x00 or RST0–7).
 * @param {Buffer} buf JPEG
 * @param {number} start first byte after the SOS header
 * @returns {number} position of the next marker (or end of file)
 */
function jpegDataEnd(buf, start) {
  for (let i = start; i + 1 < buf.length; i++) {
    const b = buf[i + 1];
    if (buf[i] === 0xff && b !== 0x00 && !(b >= JPEG_RST0 && b <= JPEG_RST7)) return i;
  }
  return buf.length;
}
/** Metadata markers: APP1–APP15 (EXIF, XMP, IPTC …) and comment. @type {(marker: number) => boolean} */
const jpegIsMetadata = (marker) => (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
/**
 * JPEG without metadata: APP1–APP15 and comments are dropped, image data (several scans too) stay unchanged. It is cut at the first
 * image end (EOI) – appended second images (multi-picture JPEG, motion photo) with their EXIF are dropped with it.
 * @param {Buffer} buf JPEG
 * @returns {Buffer}
 * @throws {Error} if it is not a readable JPEG
 */
export function jpegWithoutMetadata(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('Kein JPEG');
  /** @type {Buffer[]} */
  const parts = [buf.subarray(0, 2)];
  let i = 2, imageData = false;
  while (i + 2 <= buf.length) {
    if (buf[i] !== 0xff) throw new Error('JPEG beschädigt');
    const marker = buf[i + 1];
    if (marker === 0xff) { i++; continue; } // fill byte
    if (marker === JPEG_EOI) return Buffer.concat([...parts, buf.subarray(i, i + 2)]); // everything after it is dropped
    if (i + 4 > buf.length) break;
    const end = i + 2 + buf.readUInt16BE(i + 2);
    const on = marker === JPEG_SOS ? jpegDataEnd(buf, end) : end;
    imageData = imageData || marker === JPEG_SOS;
    if (!jpegIsMetadata(marker)) parts.push(buf.subarray(i, on));
    i = on;
  }
  if (!imageData) throw new Error('JPEG ohne Bilddaten');
  return Buffer.concat(parts); // without image end (truncated file): only what was read up to here
}

/**
 * PNG only with the chunks of the allowlist PNG_ALLOWED (metadata such as eXIf, tEXt, zTXt, iTXt, tIME, caBX are dropped); it ends at IEND.
 * @param {Buffer} buf PNG
 * @returns {Buffer}
 * @throws {Error} if it is not a readable PNG
 */
export function pngWithoutMetadata(buf) {
  if (buf.length < PNG_SIGNATURE.length || !buf.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) throw new Error('Kein PNG');
  /** @type {Buffer[]} */
  const parts = [PNG_SIGNATURE];
  let i = PNG_SIGNATURE.length;
  while (i + 12 <= buf.length) {
    const type = buf.toString('latin1', i + 4, i + 8), end = i + 12 + buf.readUInt32BE(i);
    if (end > buf.length) throw new Error('PNG beschädigt');
    if (PNG_ALLOWED.has(type)) parts.push(buf.subarray(i, end));
    i = type === 'IEND' ? buf.length : end;
  }
  return Buffer.concat(parts);
}

/**
 * Photo from a data URL (JPEG or PNG), without metadata.
 * @param {unknown} url data:image/jpeg;base64,…
 * @returns {{ buf: Buffer, ext: string }|null} null without a photo
 * @throws {Error} on wrong type, too large or unreadable
 */
export function photoOutDataUrl(url) {
  if (!url) return null;
  const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(url));
  if (!m) throw new Error('Foto als JPEG oder PNG');
  const raw = Buffer.from(m[2], 'base64');
  if (raw.length > MAX_PHOTO_BYTES) throw new Error('Foto zu groß (höchstens 1,5 MB)');
  const ext = PHOTO_TYPES[/** @type {'image/jpeg'|'image/png'} */ (m[1])];
  return { buf: ext === 'jpg' ? jpegWithoutMetadata(raw) : pngWithoutMetadata(raw), ext };
}

/**
 * Folder of the wish photos.
 * @param {string} dataDir data folder
 * @returns {string}
 */
const photoFolder = (dataDir) => path.join(dataDir || '.', 'wish-photos');

const BEFORE = JSON.parse(fs.readFileSync(new URL('./legacy/finished-photo.json', import.meta.url), 'utf8')).suffixBefore;
/** Name of a saved photo of a finished print (also the names of earlier versions) */
export const FINISHED_PHOTO_RE = new RegExp(`^\\d+-(?:done|${BEFORE})\\.(?:jpg|png)$`);
/** File name of the photo of a finished print. @param {number} id wish @param {string} ext jpg or png @returns {string} */
export const finishedPhotoName = (id, ext) => `${Number(id)}-done.${ext}`;
/** Delete the photos of the finished print of a wish (M8). @param {string} folder photo folder @param {number} id wish @returns {void} */
export function finishedPhotoRemove(folder, id) {
  for (const ext of ['jpg', 'png']) for (const suffix of ['done', BEFORE]) fs.rmSync(path.join(folder, `${Number(id)}-${suffix}.${ext}`), { force: true });
}

/**
 * Delete a wish's photos (both possible extensions; missing files are not an error).
 * @param {string} dataDir data folder
 * @param {number} id wish
 * @returns {void}
 */
export function photoRemove(dataDir, id) {
  finishedPhotoRemove(photoFolder(dataDir), id);
  for (const ext of ['jpg', 'png']) {
    fs.rmSync(path.join(photoFolder(dataDir), `${Number(id)}.${ext}`), { force: true });
  }
}

/**
 * Store the photo and note it on the wish.
 * @param {import('../core/types.js').Db} db
 * @param {string} dataDir data folder
 * @param {number} id wish
 * @param {{ buf: Buffer, ext: string }} photo cleaned photo (photoOutDataUrl)
 * @returns {void}
 */
export function photoSave(db, dataDir, id, photo) {
  fs.mkdirSync(photoFolder(dataDir), { recursive: true });
  writeWhole(path.join(photoFolder(dataDir), `${id}.${photo.ext}`), photo.buf);
  db.prepare('UPDATE wishes SET photo = ? WHERE id = ?').run(`${id}.${photo.ext}`, id);
}

/**
 * Send a wish's photo (the caller checks the rights).
 * @param {any} res response
 * @param {string} dataDir data folder
 * @param {Record<string, any>} wish row of the wishes table
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {void}
 */
export function photoSend(res, dataDir, wish, HttpError) {
  const file = wish.photo && PHOTO_NAME_RE.test(wish.photo) ? path.join(photoFolder(dataDir), wish.photo) : null;
  if (!file || !fs.existsSync(file)) throw new HttpError(404, 'Kein Foto');
  res.writeHead(200, { 'Content-Type': PHOTO_MIME[/** @type {'jpg'|'png'} */ (wish.photo.split('.')[1])], 'Cache-Control': 'private, max-age=3600' });
  res.end(fs.readFileSync(file));
}
