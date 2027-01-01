// Files for print wishes: guests send a model along through the gateway (fromGateway), the workshop uploads itself. It lands in quarantine
// (<DATA_DIR>/quarantine/<wish>/), is checked and cleaned (lib/library/model-check.js) and scanned for viruses.
// Only then can it be viewed (thumbnail, 3D mesh), downloaded or taken into the library.
import { writeWhole } from '../core/write-failure.js';
import fs from 'node:fs';
import { errorText } from '../util/util.js';
import path from 'node:path';
import { tmfThumb } from '../library/model-meshes.js';
import { readMesh } from '../library/mesh-job.js';
import { checkModelFile, MODEL_FILE_EXTENSIONS, MAX_MODEL_UPLOAD_BYTES } from '../library/model-check.js';
import { nowIso } from '../core/input-values.js';
import { photoRemove } from './wish-photo.js';
import { GUEST_OPEN } from './wish-guest.js';
import { peopleHidden } from '../core/view-visibility.js';
import { mustExist } from '../http/http-error.js';
import { sendFileStream } from '../http/routes-helper.js';
import { cutText } from '../../shared/cut-text.js';

/**
 * Download name without the guest's original name: "wunsch-<no.>.<extension>" (the extension stays so the slicer recognizes the file).
 * @param {Record<string, any>} wish wish (id, file_name)
 * @returns {string}
 */
export function neutralFileName(wish) {
  const suffix = /\.([a-z0-9]{1,8})$/i.exec(String(wish.file_name || ''));
  return `Wunsch-${Number(wish.id)}${suffix ? `.${suffix[1].toLowerCase()}` : ''}`;
}

/**
 * "Content-Disposition" header for the download: "Nur ansehen" (also API read keys) gets the neutral name – the
 * guest's original name may contain a name (decision 1 Dec); admin and workshop get the original name.
 * @param {any} me signed-in account
 * @param {Record<string, any>} wish wish
 * @returns {string}
 */
const attachmentHead = (me, wish) => `attachment; filename*=UTF-8''${encodeURIComponent(peopleHidden(me) ? neutralFileName(wish) : wish.file_name)}`;

// Concurrent uploads – each takes up to 100 MB in memory while being checked; the workshop only ever uploads one at a time.
const WORKSHOP_UPLOADS_MAX = 1;
const UPLOADS_USED = 'Gerade laufen zu viele Uploads. Gleich noch einmal versuchen';
const MAX_FILE_NAME = 120;
/** this many removed 3MF parts are named in the wish's note */
const REMOVED_NAMES_SHOWN = 4;
/** File states in which the file is not served: virus found or check still running */
const BLOCKED_STATES = ['found', 'checking'];
/** only state in which preview and download work without asking back (external review 29 Nov, EXT-1) */
const CLEAN = 'clean';
/** Lets the app ask whether to open the unchecked file anyway. */
const UNCHECKED = { reason: 'file_unchecked' };

/**
 * Notice about the cleanup of a 3MF ('bereinigt: 3 Teil(e) entfernt (…)').
 * @param {string[]} removed removed entries
 * @returns {string|null}
 */
const cleanupNote = (removed) => (removed.length
  ? `bereinigt: ${removed.length} Teil(e) entfernt (${removed.slice(0, REMOVED_NAMES_SHOWN).join(', ')}${removed.length > REMOVED_NAMES_SHOWN ? ' …' : ''})`
  : null);

/** May the wish's file be served (present, checked, no virus)? @param {Record<string, any>|undefined} wish @returns {boolean} */
const wishFileAllowed = (wish) => !!(wish && wish.file_name && !BLOCKED_STATES.includes(wish.file_state));

/**
 * Delete the quarantine folder (model) and photo (lib/guests/wish-photo.js) of a wish – also when a guest account is deleted.
 * @param {string} dataDir data folder
 * @param {number} id wish
 * @returns {void}
 */
export function wishFilesRemove(dataDir, id) {
  fs.rmSync(path.join(dataDir || '.', 'quarantine', String(Number(id))), { recursive: true, force: true });
  photoRemove(dataDir, id);
}


/**
 * May a file from the guest gateway go to this wish now? As with the app upload only to open wishes (a late event
 * does not overwrite a released file) and only with enough free space (minimum reserve).
 * @param {any} canWrite check for free space (ctx.canWrite) or nothing
 * @param {{ status: string }} wish
 * @param {number} bytes
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {void}
 * @throws {Error} 400 (wish already accepted), 507 (storage nearly full)
 */
function placeAndState(canWrite, wish, bytes, HttpError) {
  if (!GUEST_OPEN.includes(wish.status)) throw new HttpError(400, 'Der Wunsch ist schon angenommen. Datei nicht übernommen');
  if (canWrite && !canWrite(bytes)) throw new HttpError(507, 'Speicher fast voll. Datei nicht möglich');
}

/**
 * Read the body completely, abort above the maximum size.
 * @param {any} req
 * @param {number} max
 * @param {() => Error} tooBig
 * @returns {Promise<Buffer>}
 */
async function bodyRead(req, max, tooBig) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw tooBig();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Read an uploaded file; aborts above the maximum size (100 MB).
 * @param {any} req
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {Promise<Buffer>}
 */
async function readUpload(req, HttpError) {
  const tooBig = () => new HttpError(413, 'Höchstens 100 MB');
  if ((Number(req.headers['content-length']) || 0) > MAX_MODEL_UPLOAD_BYTES) throw tooBig();
  return bodyRead(req, MAX_MODEL_UPLOAD_BYTES, tooBig);
}

/**
 * Upload, check, scan and serve the wish files.
 * @param {import('../inventory/stock-workshop.js').StockWorkbenchContext} ctx
 * @param {{ wishById: (id: number) => any, wishPublic: (wish: any) => object }} wishes
 * @returns upload, scan, toLibrary, sendFile, removeFiles, fromGateway
 */
export function createWishFiles(ctx, { wishById, wishPublic }) {
  const { db, HttpError, library, virusScan, DATA_DIR, safeName, notifyQuietly } = ctx;
  const QUARANTINE_DIR = path.join(DATA_DIR || '.', 'quarantine');
  /** Wishes whose preview is currently being computed (only one computation per wish at a time) */
  const previewBusy = new Set();
  let used = 0;
  // Check (unpack 3MF) and preview (3D mesh) one after the other: two large models in memory at once
  // (measured almost 1 GB peak), and the synchronous preview halted the server meanwhile
  /** @type {Promise<unknown>} */
  let heavyChain = Promise.resolve();
  /**
   * Put heavy work (check, preview) into the shared queue – only one at a time.
   * @template T
   * @param {() => T | Promise<T>} fn work
   * @returns {Promise<T>}
   */
  function inTurn(fn) {
    const run = heavyChain.then(fn);
    heavyChain = run.catch(() => { /* the caller gets the error; the queue keeps running */ });
    return run;
  }
  /**
   * Path of a wish's file in quarantine.
   * @param {Record<string, any>|undefined} wish
   * @returns {string|null} null without a file
   */
  const quarantineFile = (wish) => (wish && wish.file_name ? path.join(QUARANTINE_DIR, String(wish.id), wish.file_name) : null);

  /**
   * File for the wish: check, put cleaned into quarantine, start the virus scan in the background.
   * @param {any} me signed-in user
   * @param {number} id wish
   * @param {any} req request with the file as raw data
   * @param {string|null} name file name
   * @returns {Promise<object>} wish
   */
  async function storeUpload(me, id, req, name) {
    mustExist(wishById(id), 'Wunsch nicht gefunden');
    const file = cutText(safeName(String(name || '').replace(/[\\/]/g, '_')), MAX_FILE_NAME);
    if (!MODEL_FILE_EXTENSIONS.test(file)) throw new HttpError(400, 'Erlaubt sind nur STL, OBJ, 3MF und STEP');
    const announced = Number(req.headers['content-length']) || 0;
    // free space: never write below the configured minimum reserve (lib/db/storage.js)
    if (ctx.canWrite && !ctx.canWrite(announced || MAX_MODEL_UPLOAD_BYTES)) throw new HttpError(507, 'Speicher fast voll. Upload nicht möglich');
    const content = await readUpload(req, HttpError);
    await store(id, file, content);
    scan(id).catch((e) => console.error('Virenscan:', errorText(e)));
    return wishPublic(wishById(id));
  }

  /**
   * Check the model and put it cleaned into quarantine (state 'checking').
   * @param {number} id wish
   * @param {string} file clean file name
   * @param {Buffer} content raw data; throws HttpError 400 if the model fails
   */
  async function store(id, file, content) {
    let checked;
    try { checked = await inTurn(() => checkModelFile(content, file)); } catch (e) { throw new HttpError(400, e.message); }
    const dir = path.join(QUARANTINE_DIR, String(id));
    fs.mkdirSync(dir, { recursive: true });
    writeWhole(path.join(dir, file), checked.buf); // first the new file: if it cannot be written, the previous one stays
    for (const old of fs.readdirSync(dir)) if (old !== file) fs.rmSync(path.join(dir, old), { recursive: true, force: true });
    db.prepare("UPDATE wishes SET file_name = ?, file_size = ?, file_kind = ?, file_state = 'checking', file_note = ?, updated_at = ? WHERE id = ?")
      .run(file, checked.buf.length, checked.kind, cleanupNote(checked.removed), nowIso(), id);
  }

  /**
   * File from the guest gateway (already checked there for size, extension, header): check model, quarantine, second scan; the gateway counted the quota.
   * @param {number} id wish
   * @param {Buffer} content raw data
   * @param {string} name file name from the gateway
   * @returns {Promise<{ state: string, detail: string|null }>} state after the scan; throws HttpError 400 if name or model do not fit
   */
  async function outGateway(id, content, name) {
    const wish = mustExist(wishById(id), 'Wunsch nicht gefunden');
    const file = cutText(safeName(String(name || '').replace(/[\\/]/g, '_')), MAX_FILE_NAME);
    if (!MODEL_FILE_EXTENSIONS.test(file)) throw new HttpError(400, 'Dateityp nicht erlaubt');
    placeAndState(ctx.canWrite, wish, content.length, HttpError);
    await store(id, file, content);
    await scan(id);
    return { state: String(wishById(id).file_state), detail: wishById(id).file_note || null };
  }

  /**
   * Upload with a limit on concurrent uploads.
   * @param {any} me
   * @param {number} id
   * @param {any} req
   * @param {string|null} name
   * @returns {Promise<object>}
   */
  async function upload(me, id, req, name) {
    if (used >= WORKSHOP_UPLOADS_MAX) throw new HttpError(429, UPLOADS_USED);
    used++;
    try { return await storeUpload(me, id, req, name); } finally { used--; }
  }

  /**
   * Scan the file for viruses; record the result on the wish. On a hit the file is deleted and reported.
   * @param {number} id wish
   * @returns {Promise<void>}
   */
  async function scan(id) {
    const wish = wishById(id);
    const full = quarantineFile(wish);
    if (!full || !fs.existsSync(full)) return;
    const result = virusScan ? await virusScan.scan(full) : { state: 'unchecked', detail: 'kein Virenscanner' };
    // keep the cleanup note, replace the old scan note
    const cleanup = wish.file_note && !/^Virenscan|ClamAV|Defender/.test(wish.file_note) ? wish.file_note.split(' · ')[0] : null;
    const note = [cleanup, result.detail].filter(Boolean).join(' · ');
    db.prepare('UPDATE wishes SET file_state = ?, file_note = ?, updated_at = ? WHERE id = ?').run(result.state, note, nowIso(), id);
    if (result.state !== 'found') return;
    fs.rmSync(full, { force: true });
    notifyQuietly('gateway_security', `wishvirus:${id}`, { title: '⚠ Virus in einem Druckwunsch', formerly: 'wish', hash: '#wishes', urgent: true,
      // without the guest's name and file name (notices go through third-party services, see wishMessage in lib/printing/print-wishes.js)
      text: `Wunsch Nr. ${id}: ${result.detail}. Die Datei wurde gelöscht.` });
  }

  /**
   * Take the wish's file into the library (as a copy). Unchecked files only the admin with "trotzdem" (checkUntested).
   * @param {number} id wish
   * @param {Record<string, any>} body { folder?, anyway? }
   * @param {any} me signed-in person
   * @returns {Promise<object>} wish (with a reference to the new model)
   */
  async function toLibrary(id, body, me) {
    const wish = mustExist(wishById(id), 'Wunsch nicht gefunden');
    if (!wishFileAllowed(wish)) throw new HttpError(400, wish && wish.file_state === 'checking' ? 'Wird noch geprüft' : 'Keine (saubere) Datei');
    if (wish.file_state !== 'clean' && !body.anyway) throw Object.assign(new HttpError(409, 'Die Datei wurde nicht auf Viren geprüft. Trotzdem übernehmen?'), UNCHECKED);
    checkUntested(me, wish, !!body.anyway);
    const model = await library.importFile(quarantineFile(wish), wish.file_name, { folder: body.folder || 'Wünsche', title: wish.title, tags: 'wunsch' });
    db.prepare('UPDATE wishes SET model_id = ?, model_from_wish = 1, updated_at = ? WHERE id = ?').run(model.id, nowIso(), id);
    return wishPublic(wishById(id));
  }

  /**
   * Compute the thumbnail or 3D mesh and store it next to the file (empty file = does not exist).
   * @param {Record<string, any>} wish
   * @param {string} full path of the file
   * @param {'thumb'|'mesh'} kind
   * @param {string} cache target file
   * @param {string} meta file for triangle count and dimensions, or the sentence why there is no view
   * @returns {Promise<void>}
   */
  async function buildPreview(wish, full, kind, cache, meta) {
    if (kind === 'thumb') { fs.writeFileSync(cache, (wish.file_kind === '3mf' ? tmfThumb(fs.readFileSync(full)) : null) || Buffer.alloc(0)); return; }
    // in a worker thread (lib/library/mesh-job.js); a file that is too large keeps the sentence why
    const mesh = await readMesh(full, wish.file_kind).catch((/** @type {any} */ e) => { if (e.tooLarge) return { triangles: null, note: e.message }; throw e; });
    const { triangles, count, bbox, note } = /** @type {any} */ (mesh);
    fs.writeFileSync(meta, JSON.stringify(triangles ? { tris: count, bbox } : { note }));
    fs.writeFileSync(cache, triangles ? Buffer.from(triangles.buffer, triangles.byteOffset, triangles.byteLength) : Buffer.alloc(0));
  }

  /**
   * Ensure the preview: create only once and store next to the file – otherwise every call unpacks the whole
   * file again, and a guest could overload the server with repeated calls. Only one computation per wish at a time.
   * @param {number} id
   * @param {Record<string, any>} wish
   * @param {string} full
   * @param {'thumb'|'mesh'} kind
   * @returns {Promise<{ cache: string, meta: string }>}
   */
  async function ensurePreview(id, wish, full, kind) {
    const fileStat = fs.statSync(full);
    const cache = `${full}.${kind}.cache`, meta = `${full}.mesh.json`;
    const isFresh = (/** @type {string} */ f) => { try { return fs.statSync(f).mtimeMs >= fileStat.mtimeMs; } catch { return false; /* not yet created */ } };
    if (isFresh(cache)) return { cache, meta };
    if (previewBusy.has(id)) throw new HttpError(503, 'Die Vorschau entsteht noch. Gleich noch einmal versuchen');
    previewBusy.add(id);
    // in the shared queue with the checks; once there, the preview may already be finished by another call
    try { await inTurn(async () => { if (!isFresh(cache)) await buildPreview(wish, full, kind, cache, meta); }); } finally { previewBusy.delete(id); }
    return { cache, meta };
  }

  /**
   * Send the thumbnail (PNG) or 3D mesh (Float32 triangles, count and dimensions in the header).
   * @param {any} res
   * @param {number} id
   * @param {Record<string, any>} wish
   * @param {string} full
   * @param {'thumb'|'mesh'} kind
   * @returns {Promise<void>}
   */
  async function sendPreview(res, id, wish, full, kind) {
    const { cache, meta } = await ensurePreview(id, wish, full, kind);
    const out = fs.readFileSync(cache);
    if (kind === 'thumb') {
      if (!out.length) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(out); return;
    }
    /** @type {any} */
    let meshInfo = {};
    try { meshInfo = JSON.parse(fs.readFileSync(meta, 'utf8')); } catch { /* without triangle and dimension data */ }
    if (!out.length) throw new HttpError(422, meshInfo.note || 'Keine 3D-Ansicht für diese Datei');
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'X-Tris': String(meshInfo.tris || 0), 'X-Bbox': JSON.stringify(meshInfo.bbox || null) });
    res.end(out);
  }

  /**
   * Download the file.
   * @param {any} res
   * @param {any} me
   * @param {Record<string, any>} wish
   * @param {string} full
   * @returns {void}
   */
  function sendDownload(res, me, wish, full) {
    sendFileStream(res, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': attachmentHead(me, wish) }, full);
  }

  /**
   * File not scanned successfully ("fehler", "ungeprueft"): only the admin with explicit "trotzdem" (button with confirmation) –
   * this is logged; guests and workshop never (as agreed for EXT-1; audit run 5, A1-H2). Preview and download otherwise read the
   * file unchecked (parser, custom PC).
   * @param {any} me
   * @param {Record<string, any>} wish
   * @param {boolean} anyway
   * @returns {void}
   * @throws {HttpError} 409
   */
  function checkUntested(me, wish, anyway) {
    if (wish.file_state === CLEAN) return;
    if (!anyway) throw Object.assign(new HttpError(409, 'Die Datei wurde nicht erfolgreich auf Viren geprüft. Öffnen geht nur mit „trotzdem öffnen“'), UNCHECKED);
    if (!me || me.role !== 'admin') throw new HttpError(403, 'Nicht geprüfte Dateien öffnet nur der Admin');
    console.log(`Druckwunsch ${wish.id}: ungeprüfte Datei trotzdem geöffnet von ${me && me.name ? me.name : 'unknown'} (Prüfstand: ${wish.file_state || 'none'})`);
  }
  /**
   * File for the wish: download ('file'), thumbnail ('thumb') or 3D mesh ('mesh').
   * @param {any} res
   * @param {any} me
   * @param {number} id
   * @param {'file'|'thumb'|'mesh'} kind
   * @param {boolean} [anyway] explicitly open a file not scanned successfully (workshop only, logged)
   * @returns {Promise<void>}
   */
  async function sendFile(res, me, id, kind, anyway = false) {
    const wish = wishById(id);
    if (!wish) throw new HttpError(404, 'Nicht gefunden');
    if (!wishFileAllowed(wish)) throw new HttpError(409, wish && wish.file_state === 'checking' ? 'Datei wird noch geprüft' : 'Keine Datei');
    checkUntested(me, wish, anyway);
    const full = quarantineFile(wish);
    if (kind === 'file') sendDownload(res, me, wish, full);
    else await sendPreview(res, id, wish, full, kind);
  }

  /** Quarantine folder and photo of a deleted wish removed. @type {(id: number) => void} */
  const removeFiles = (id) => wishFilesRemove(DATA_DIR, id);

  return { upload, scan, toLibrary, sendFile, removeFiles, fromGateway: outGateway };
}
