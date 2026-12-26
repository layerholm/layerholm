// Routes /api/library/… of the model library: list, upload, folders, bulk actions, settings (storage location,
// linked folders, take-over), per model file, preview image, 3D mesh and sharing.
// Guests and "view only" users never see server paths (storage location, inbox folders, linked folders).
import { writeWhole } from '../core/write-failure.js';
import fs from 'node:fs';
import path from 'node:path';
import { sendFileStream } from '../http/routes-helper.js';
import { fileWithFallback, dropOldFiles } from './library-legacy.js';

const GUEST_HIDDEN_KEYS = new Set(['ext_path', 'lib_path', 'inbox_path', 'inbox', 'dir', 'default_dir', 'sources', 'job', 'src_id']);
/** Preview image from the browser: 3 MB at most */
const MAX_THUMB_BYTES = 3 * 1024 * 1024;
const PNG_SIGNATURE = 0x89504e47;
const PNG_MIN_BYTES = 8;

/** Remove server paths from a response (recursive). @param {any} value @returns {any} */
function stripForGuest(value) {
  if (Array.isArray(value)) return value.map(stripForGuest);
  if (!value || typeof value !== 'object' || Buffer.isBuffer(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([k]) => !GUEST_HIDDEN_KEYS.has(k)).map(([k, x]) => [k, stripForGuest(x)]));
}

/**
 * Deliver and save files of a model: model file, preview image, mesh.
 * Returns: sendModelFile, sendModelThumb, saveModelThumb, sendModelMesh.
 * @param {{ models: any, HttpError: import('./library.js').LibraryContext['HttpError'], dirOf: any,
 *   db: import('./library.js').LibraryContext['db'] }} deps what is needed from the main part
 */
function createModelFileRoutes(deps) {
  const { models, HttpError, dirOf, db } = deps;
  /** Download the model file. @param {any} res @param {number} id @returns {void} */
  function sendModelFile(res, id) {
    const model = models.existingModel(id);
    const full = models.fullOf(model);
    let stat;
    try { stat = fs.statSync(full); } catch { throw new HttpError(404, 'Datei nicht gefunden (verknüpfter Ordner nicht erreichbar?)'); }
    sendFileStream(res, { 'Content-Type': 'application/octet-stream', 'Content-Length': stat.size,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(model.file)}` }, full);
  }

  /** Send the preview image (404 without an image). @param {any} res @param {number} id @returns {void} */
  function sendModelThumb(res, id) {
    const file = fileWithFallback(dirOf(id), 'preview.png');
    if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    sendFileStream(res, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' }, file);
  }

  /** Save a preview image from the app (rendered in the browser), real PNGs only. @param {any} req @param {number} id @returns {Promise<void>} */
  async function saveModelThumb(req, id) {
    if (!models.row(id)) throw new HttpError(404, 'Nicht gefunden');
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_THUMB_BYTES) throw new HttpError(413, 'Bild zu groß');
      chunks.push(chunk);
    }
    const png = Buffer.concat(chunks);
    if (png.length < PNG_MIN_BYTES || png.readUInt32BE(0) !== PNG_SIGNATURE) throw new HttpError(400, 'Kein PNG');
    fs.mkdirSync(dirOf(id), { recursive: true });
    writeWhole(path.join(dirOf(id), 'preview.png'), png);
    dropOldFiles(dirOf(id), 'preview.png');
    db.prepare('UPDATE models SET thumb = 1 WHERE id = ?').run(id);
  }

  /** Send the 3D mesh (thinned triangles, count in the header). @param {any} res @param {number} id @returns {Promise<void>} */
  async function sendModelMesh(res, id) {
    let file;
    try { file = await models.meshFile(id); } catch (e) {
      if (e.status) throw e;
      throw new HttpError(422, e.tooLarge ? e.message : `3D-Ansicht nicht möglich: ${e.message}`);
    }
    if (!file) throw new HttpError(422, 'Für diese Datei gibt es keine 3D-Ansicht (STEP, SCAD, F3D oder ohne Netz)');
    sendFileStream(res, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Tris': String(models.row(id).tris || '') }, file);
  }

  return { sendModelFile, sendModelThumb, saveModelThumb, sendModelMesh };
}

/**
 * Routes of the library.
 * @param {import('./library.js').LibraryContext} ctx
 * @param {{ models: any, folder: any, storageJobs: any, sources: any, inbox: { INBOX: string } }} parts
 * @returns {{ handle: (req: any, res: any, parts: string[], url: URL, send0?: Function) => Promise<boolean> }}
 */
export function createLibraryRoutes(ctx, { models, folder, storageJobs, sources, inbox }) {
  const { db, HttpError, send, readBody, statsFor, slicedPath, DATA_DIR, store: storage, dirOf, platform } = ctx;
  const { INBOX } = inbox;

  /** Settings: storage location with free space, platform, inbox folders, linked folders, running task. @returns {object} */
  function settingsView() {
    let free = null, total = null;
    try { const s = fs.statfsSync(storage.dir); free = s.bavail * s.bsize; total = s.blocks * s.bsize; } catch { /* unknown */ }
    return { dir: storage.dir, default_dir: path.join(DATA_DIR, 'library'), free, total, platform, inbox: INBOX, sources: sources.sources(), job: storageJobs.jobView() };
  }

  /** Overview: filtered models, usage, inbox folders (only when the library is on), storage location, task. @param {URL} url @returns {object} */
  function libraryOverview(url) {
    const on = ctx.libraryOn();
    return { items: models.list(url.searchParams.get('q') || '', url.searchParams.get('tag') || ''), ...models.usage(),
      inbox: on ? 'Bibliothek' : null, inbox_path: on ? INBOX : null, lib_path: storage.dir, job: storageJobs.jobView() };
  }

  /**
   * Routes without a model number: list, upload, folders, bulk actions, settings.
   * @param {any} req
   * @param {any} res
   * @param {string} action
   * @param {URL} url
   * @param {Function} reply
   * @returns {Promise<boolean>}
   */
  async function handleCollectionRoutes(req, res, action, url, reply) {
    const method = req.method;
    if (method === 'GET' && !action) { reply(res, 200, libraryOverview(url)); return true; }
    if (method === 'POST' && action === 'upload') { reply(res, 201, await models.upload(req, url)); return true; }
    if (method === 'GET' && action === 'new') { reply(res, 200, { new: db.prepare('SELECT COUNT(*) AS n FROM models WHERE is_new = 1').get().n }); return true; }
    if (method === 'POST' && action === 'folders') { reply(res, 200, folder.folderAction(await readBody(req))); return true; }
    if (method === 'POST' && action === 'batch') { reply(res, 200, models.batch(await readBody(req))); return true; }
    if (action === 'settings' && method === 'GET') { reply(res, 200, settingsView()); return true; }
    if (action === 'job' && method === 'GET') { reply(res, 200, { job: storageJobs.jobView() }); return true; }
    if (action === 'relocate' && method === 'POST') { reply(res, 200, storageJobs.relocate(await readBody(req))); return true; }
    if (action === 'import' && method === 'POST') { reply(res, 200, storageJobs.importFolder(await readBody(req))); return true; }
    return false;
  }

  /**
   * Linked folders: library/sources (POST), library/sources/<id> (DELETE), library/sources/<id>/scan (POST).
   * @param {any} req
   * @param {any} res
   * @param {string|undefined} sourcePart
   * @param {string|undefined} sub
   * @param {Function} reply
   * @returns {Promise<boolean>}
   */
  async function handleSourceRoutes(req, res, sourcePart, sub, reply) {
    const method = req.method;
    if (!sourcePart && method === 'POST') { reply(res, 201, sources.addSource(await readBody(req))); return true; }
    const sourceId = /^\d+$/.test(sourcePart || '') ? Number(sourcePart) : null;
    if (sourceId && !sub && method === 'DELETE') { reply(res, 200, sources.removeSource(sourceId)); return true; }
    if (sourceId && sub === 'scan' && method === 'POST') {
      sources.existingSource(sourceId);
      await sources.scanSource(sourceId); reply(res, 200, { ok: true, sources: sources.sources() }); return true;
    }
    return false;
  }

  const { sendModelFile, sendModelThumb, saveModelThumb, sendModelMesh } = createModelFileRoutes({ models, HttpError, dirOf, db });

  /** One model with print statistics and whether a sliced version exists. @param {number} id @returns {object} */
  function modelDetails(id) {
    const model = models.existingModel(id);
    return { ...models.publicModel(model), stats: statsFor(model.name, model.file),
      sliced: ['3mf', 'gcode.3mf'].includes(model.kind) && slicedPath(models.fullOf(model)) };
  }

  /**
   * Routes of a model: library/<id>[/file|thumb|mesh|share].
   * @param {any} req
   * @param {any} res
   * @param {number} id
   * @param {string|undefined} sub
   * @param {Function} reply
   * @returns {Promise<boolean>}
   */
  async function handleModelRoutes(req, res, id, sub, reply) {
    const method = req.method;
    if (method === 'GET' && !sub) { reply(res, 200, modelDetails(id)); return true; }
    if (method === 'PUT' && !sub) { reply(res, 200, models.save(id, await readBody(req))); return true; }
    if (method === 'DELETE' && !sub) { reply(res, 200, models.remove(id)); return true; }
    if (method === 'POST' && sub === 'share') { reply(res, 200, models.share(id)); return true; }
    if (method === 'GET' && sub === 'file') { sendModelFile(res, id); return true; }
    if (method === 'GET' && sub === 'thumb') { sendModelThumb(res, id); return true; }
    if (method === 'PUT' && sub === 'thumb') { await saveModelThumb(req, id); reply(res, 200, { ok: true }); return true; }
    if (method === 'GET' && sub === 'mesh') { await sendModelMesh(res, id); return true; }
    return false;
  }

  /**
   * Routes /api/library/…
   * @param {any} req
   * @param {any} res
   * @param {string[]} parts path parts after /api/
   * @param {URL} url
   * @param {Function} [sendWith] reply function (default: send); for guests server paths are filtered out
   * @returns {Promise<boolean>} true if answered
   */
  async function handle(req, res, parts, url, sendWith = send) {
    const [resource, action, sub, subSub] = parts;
    if (resource !== 'library') return false;
    const withoutPaths = req.me && req.me.role === 'view'; // no server paths for "view only" (a11c-x2)
    const reply = (response, code, body) => sendWith(response, code, withoutPaths ? stripForGuest(body) : body);
    if (await handleCollectionRoutes(req, res, action, url, reply)) return true;
    if (action === 'sources' && await handleSourceRoutes(req, res, sub, subSub, reply)) return true;
    const id = action && /^\d+$/.test(action) ? Number(action) : null;
    if (!id) return false;
    return handleModelRoutes(req, res, id, sub, reply);
  }

  return { handle };
}
