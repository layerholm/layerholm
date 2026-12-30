// Models of the library: entry in the table models, file under <storage location>/<id>/ (linked models: the file stays
// in the linked folder, ext_path), preview image preview.png, thinned 3D mesh netz.bin as cache.
import { brokenModelFile } from './model-check.js';
import { copyWhole, writeWhole } from '../core/write-failure.js';
import { copyIntoShareNoted } from '../guests/share-copy.js';
import fs from 'node:fs';
import { errorText } from '../util/util.js';
import path from 'node:path';
import { tmfThumb, tmfMeta } from './model-meshes.js';
import { readMesh } from './mesh-job.js';
import { cleanFolder } from './library-folders.js';
import { writeFileDropOld } from './library-legacy.js';
import { requestInFile } from '../http/routes-helper.js';
import { cutText } from '../../shared/cut-text.js';

/** File kinds of the library and their display names */
export const KINDS = { stl: 'STL', '3mf': '3MF', obj: 'OBJ', step: 'STEP', stp: 'STEP', 'gcode.3mf': 'Druckdatei', scad: 'OpenSCAD', f3d: 'Fusion' };
/** 1 GB per file */
export const MAX_FILE = 1024 * 1024 * 1024;
const MAX_TAG_LENGTH = 30;
const MAX_TAGS = 20;
const MAX_BATCH = 5000;

/** @typedef {'stl'|'3mf'|'obj'|'step'|'stp'|'gcode.3mf'|'scad'|'f3d'} ModelKind */

/**
 * File kind by extension (".gcode.3mf" counts as its own kind).
 * @param {string} name file name
 * @returns {ModelKind|null} null if the library does not know the file
 */
export const kindOf = (name) => {
  const n = name.toLowerCase();
  if (n.endsWith('.gcode.3mf')) return 'gcode.3mf';
  const ext = n.split('.').pop();
  return KINDS[ext] ? /** @type {ModelKind} */ (ext) : null;
};

/** Does this kind have a 3MF archive (preview image, origin)? @param {string} kind @returns {boolean} */
export const isTmfKind = (kind) => kind === '3mf' || kind === 'gcode.3mf';

/**
 * Clean tags: lower case, no duplicates, at most 20 of 30 characters each, as "a,b,c".
 * @param {unknown} tags list or comma-separated text
 * @returns {string}
 */
const cleanTags = (tags) => [...new Set((Array.isArray(tags) ? tags : String(tags || '').split(','))
  .map((x) => cutText(String(x).trim().toLowerCase(), MAX_TAG_LENGTH)).filter(Boolean))].slice(0, MAX_TAGS).join(',');

/** Display name from the file name (extension dropped, _ as space). @param {string} file @returns {string} */
export const nameOf = (file) => file.replace(/(\.gcode)?\.(stl|3mf|obj|step|stp|scad|f3d)$/i, '').replace(/[_]+/g, ' ').trim() || file;

/** Move; rename does not work across drive boundaries, so copy and delete the source then. @param {string} srcFile @param {string} full @returns {void} */
function moveFile(srcFile, full) {
  try { fs.renameSync(srcFile, full); } catch { copyWhole(srcFile, full); fs.unlinkSync(srcFile); }
}

/** Extension of the half file while an upload runs (only afterwards it gets its name) */
const PART = '.part';

/**
 * At start: remove models whose upload a crash or power loss interrupted: entry without size, in the folder
 * only the half file (….part). Before, an entry "new" with a half file under the real name stayed (test run 9, BT9-05).
 * Only at start: then no upload is running yet.
 * @param {import('../core/types.js').Db} db
 * @param {(id: number) => string} dirOf folder of a model
 * @returns {number} removed entries
 */
function halfUploadsClearAway(db, dirOf) {
  let n = 0;
  for (const m of db.prepare("SELECT id, file FROM models WHERE size = 0 AND COALESCE(ext_path, '') = ''").all()) {
    const full = path.join(dirOf(m.id), m.file);
    if (fs.existsSync(full) || !fs.existsSync(full + PART)) continue;
    fs.rmSync(dirOf(m.id), { recursive: true, force: true });
    db.prepare('DELETE FROM models WHERE id = ?').run(m.id);
    n++;
  }
  if (n) console.log(`Bibliothek: ${n} abgebrochene(r) Upload(s) entfernt`);
  return n;
}

/**
 * Store a file: from the upload stream, from an inbox folder (move) or when taking over (copy).
 * An upload that is empty or cut off is refused.
 * @param {string} full target
 * @param {any} req
 * @param {string|null} srcFile
 * @param {boolean} copy
 * @param {any} HttpError error class for requestInFile
 * @param {{ place: (bytes: number, fresh?: boolean) => boolean, kind: string }} check space check during the upload (BT9-06), kind
 * @returns {Promise<void>}
 */
async function storeModelFile(full, req, srcFile, copy, HttpError, { place, kind }) {
  if (srcFile && !copy) return moveFile(srcFile, full);
  // first as ….part, then rename: a half file never carries the real name (BT9-05)
  if (srcFile) await fs.promises.copyFile(srcFile, full + PART);
  else await requestInFile(req, full + PART, MAX_FILE, HttpError, place);
  const broken = req && brokenModelFile(full + PART, kind);
  if (broken) throw new HttpError(400, broken);
  fs.renameSync(full + PART, full);
}

/** Do not search larger 3MF files for preview image and origin: the whole file would sit in memory otherwise (A9d-02) */
export const MAX_TMF_READ_BYTES = 200 * 1024 * 1024;
/** Chain of 3MF evaluations: never two in memory at once (A9d-02: three 1 GB uploads filled the container) */
let tmfChain = /** @type {Promise<unknown>} */ (Promise.resolve());
/**
 * Read and evaluate a 3MF, one after another and only up to MAX_TMF_READ_BYTES.
 * @param {string} full path of the 3MF
 * @returns {Promise<{ png: Buffer|null, meta: any }|null>} null = too large, stays without an image
 */
export async function tmfRead(full) {
  if ((await fs.promises.stat(full)).size >= MAX_TMF_READ_BYTES) return null;
  /** @returns {Promise<{ png: Buffer|null, meta: any }>} */
  const run = async () => { const buf = await fs.promises.readFile(full); return { png: tmfThumb(buf), meta: tmfMeta(buf) }; };
  const result = tmfChain.then(run, run);
  tmfChain = result;
  return result;
}

/**
 * Models: store files, read them out, edit, delete.
 * @param {import('./library.js').LibraryContext} ctx
 * @param {{ folders: () => object[] }} folders folders of the library (for the usage figures)
 * @returns access to models (row, fullOf, publicModel …), storing (upload, finish, importFile) and editing (save, remove, batch, share)
 */
export function createLibraryModels(ctx, { folders }) {
  const { db, HttpError, safeName, PRINTFILES_DIR, dirOf } = ctx;
  try { halfUploadsClearAway(db, dirOf); } catch (e) { console.log('Bibliothek: Aufräumen abgebrochener Uploads –', errorText(e)); }
  const row = (id) => db.prepare('SELECT * FROM models WHERE id = ?').get(id);
  const fullOf = (m) => m.ext_path || path.join(dirOf(m.id), m.file); // linked: the file lies elsewhere
  /**
   * Model for output: tags as a list, dimensions as numbers, kind as text, linked yes/no.
   * @param {Record<string, any>} m
   * @returns {Record<string, any>}
   */
  const publicModel = (m) => ({ ...m, tags: m.tags ? m.tags.split(',').map((x) => x.trim()).filter(Boolean) : [], bbox: m.bbox ? JSON.parse(m.bbox) : null,
    kind_label: KINDS[m.kind] || m.kind || '?', linked: !!m.ext_path });
  /** A model that must exist (otherwise 404). @param {number} id @returns {Record<string, any>} */
  const existingModel = (id) => { const model = row(id); if (!model) throw new HttpError(404, 'Nicht gefunden'); return model; };

  /**
   * Create a new entry (size, dimensions etc. follow in finish).
   * @param {{ name: string, file: string, kind: string|null, tags: string, folder: unknown }} m
   * @returns {number}
   */
  const insertModel = ({ name, file, kind, tags, folder }) => Number(db.prepare('INSERT INTO models (name, file, kind, tags, folder) VALUES (?, ?, ?, ?, ?)')
    .run(name, file, kind, tags, cleanFolder(folder) || null).lastInsertRowid);

  /**
   * List, newest first; filtered by tag and search text (name, file, tags, notes, creator, folder).
   * @param {string} [q]
   * @param {string} [tag]
   * @returns {Record<string, any>[]}
   */
  function list(q = '', tag = '') {
    const query = String(q).toLowerCase().trim();
    const haystack = (m) => `${m.name} ${m.file} ${m.tags.join(' ')} ${m.notes || ''} ${m.designer || ''} ${m.folder || ''}`.toLowerCase();
    return db.prepare('SELECT * FROM models ORDER BY created_at DESC, id DESC').all().map(publicModel)
      .filter((m) => (!tag || m.tags.includes(tag)) && (!query || haystack(m).includes(query)));
  }

  /** Usage: count, new ones, folders, bytes of own files, tags by frequency. @returns {object} */
  function usage() {
    let bytes = 0;
    for (const m of db.prepare('SELECT size FROM models WHERE ext_path IS NULL').all()) bytes += m.size || 0;
    const tags = new Map();
    for (const m of db.prepare('SELECT tags FROM models').all()) {
      for (const t of String(m.tags || '').split(',').map((x) => x.trim()).filter(Boolean)) tags.set(t, (tags.get(t) || 0) + 1);
    }
    return { count: db.prepare('SELECT COUNT(*) AS n FROM models').get().n, new: db.prepare('SELECT COUNT(*) AS n FROM models WHERE is_new = 1').get().n,
      folders: folders(), bytes, tags: [...tags.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ t, n })) };
  }

  /**
   * Upload: file as raw data, name/tags/folder in the address.
   * @param {any} req
   * @param {URL} url
   * @returns {Promise<object>} new model
   */
  async function upload(req, url) {
    const file = safeName(String(url.searchParams.get('name') || 'model.stl'));
    const kind = kindOf(file);
    if (!kind) throw new HttpError(400, 'Nur STL, 3MF, OBJ, STEP, SCAD oder F3D');
    const len = Number(req.headers['content-length']) || 0;
    if (len > MAX_FILE) throw new HttpError(413, 'Datei zu groß (höchstens 1 GB)');
    if (!ctx.canWrite(len)) {
      throw new HttpError(507, 'Speicher fast voll. Datei nicht gespeichert. Einstellungen › Speicherplatz ansehen oder die Festplatte vergrößern.');
    }
    const id = insertModel({ name: nameOf(file), file, kind, tags: cleanTags(url.searchParams.get('tags')), folder: url.searchParams.get('folder') });
    return finish(id, file, kind, req);
  }

  /**
   * Origin (MakerWorld): title as name, creator, license, profile; tag "makerworld".
   * @param {number} id
   * @param {Partial<import('./model-meshes.js').TmfMeta>} md
   * @returns {void}
   */
  function saveOrigin(id, md) {
    if (!md.designer && !md.license && !md.profile_id) return;
    const current = row(id);
    const tags = cleanTags([...String(current.tags || '').split(','), ...(md.profile_id ? ['makerworld'] : [])]);
    db.prepare('UPDATE models SET name = ?, designer = ?, license = ?, profile = ?, mw_profile_id = ?, tags = ? WHERE id = ?')
      .run(md.title || current.name, md.designer, md.license, md.profile, md.profile_id, tags, id);
  }

  /**
   * Take over preview image and origin from a 3MF. Reading and writing are asynchronous: a 3MF can be several
   * hundred MB and sit on a share, and synchronously the server stood still that long.
   * @param {number} id
   * @param {string} full
   * @returns {Promise<void>}
   */
  async function readTmf(id, full) {
    try {
      const t = await tmfRead(full); // A9d-02: at most MAX_TMF_READ_BYTES, one at a time
      if (!t) return;
      if (t.png) {
        await fs.promises.mkdir(dirOf(id), { recursive: true });
        await writeFileDropOld(dirOf(id), 'preview.png', t.png);
        db.prepare('UPDATE models SET thumb = 1 WHERE id = ?').run(id);
      }
      saveOrigin(id, t.meta);
    } catch { /* unreadable or deleted meanwhile: the model stays without an image */ }
  }

    /**
   * Store the file and read it out (size, preview image/origin for 3MF, dimensions). If storing fails, the entry disappears.
   * @param {number} id
   * @param {string} file file name
   * @param {string|null} kind
   * @param {any} req upload stream (or null)
   * @param {string|null} [srcFile] existing file instead of an upload
   * @param {boolean} [copy] copy srcFile instead of moving it
   * @returns {Promise<object>} model
   */
  async function finish(id, file, kind, req, srcFile = null, copy = false) {
    const dir = dirOf(id);
    fs.mkdirSync(dir, { recursive: true });
    const full = path.join(dir, file);
    try {
      await storeModelFile(full, req, srcFile, copy, HttpError, { place: ctx.canWrite, kind: String(kind) });
    } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); db.prepare('DELETE FROM models WHERE id = ?').run(id); throw e; }
    const size = fs.statSync(full).size;
    db.prepare('UPDATE models SET size = ? WHERE id = ?').run(size, id);
    if (isTmfKind(kind)) await readTmf(id, full);
    // dimensions right away, in a worker thread; a file too large for the 3D view stays without (lib/library/mesh-job.js)
    try { await meshFile(id); } catch (e) { console.log('Bibliothek: Netz nicht gelesen –', file, errorText(e)); }
    return publicModel(row(id));
  }

  /**
   * Cache the (thinned) mesh as a file; triangles and dimensions into the table. Reading runs in a worker thread.
   * @param {number} id
   * @returns {Promise<string|null>} path of the cache; null if the file has no mesh
   */
  async function meshFile(id) {
    const m = existingModel(id);
    const cache = path.join(dirOf(id), 'netz.bin');
    if (fs.existsSync(cache)) return cache;
    const mesh = await readMesh(fullOf(m), m.kind);
    if (!mesh.triangles || !row(id)) return null; // no mesh, or deleted meanwhile
    db.prepare('UPDATE models SET tris = ?, bbox = ? WHERE id = ?').run(mesh.count, JSON.stringify(mesh.bbox), id);
    fs.mkdirSync(dirOf(id), { recursive: true });
    writeWhole(cache, Buffer.from(mesh.triangles.buffer, mesh.triangles.byteOffset, mesh.triangles.byteLength));
    return cache;
  }

  /**
   * Change name, tags, notes, source, folder; afterwards the model counts as viewed.
   * @param {number} id
   * @param {Record<string, any>} body
   * @returns {object}
   */
  function save(id, body) {
    const m = existingModel(id);
    const name = cutText(String(body.name ?? m.name).trim(), 120);
    if (!name) throw new HttpError(400, 'Gib dem Modell einen Namen');
    /** Value of the request. */
    const sent = (/** @type {string} */ key) => (key in body ? body[key] : m[key]) ?? ''; // null clears, a missing field stays
    const src = cutText(String(sent('source_url')).trim(), 500);
    if (src && !/^https?:\/\//i.test(src)) throw new HttpError(400, 'Quelle als Link angeben (https://…)');
    const folder = 'folder' in body ? cleanFolder(body.folder) || null : m.folder;
    const notes = cutText(String(sent('notes')).trim(), 2000) || null;
    db.prepare('UPDATE models SET name = ?, tags = ?, notes = ?, source_url = ?, folder = ?, is_new = 0 WHERE id = ?')
      .run(name, cleanTags(sent('tags')), notes, src || null, folder, id);
    return publicModel(row(id));
  }

  /** Delete the file in the linked folder (if it is already gone, that is fine). @param {string} extPath @returns {void} */
  function removeLinkedFile(extPath) {
    try { fs.unlinkSync(extPath); } catch (e) {
      if (e.code !== 'ENOENT') throw new HttpError(500, `Datei im verknüpften Ordner nicht löschbar: ${e.message}`);
    }
  }

  /**
   * Delete: own file with its folder; for linked models also the file in the linked folder
   * (otherwise it would come back on the next read-in).
   * @param {number} id
   * @returns {{ ok: true }}
   */
  function remove(id) {
    const m = existingModel(id);
    if (m.ext_path) removeLinkedFile(m.ext_path);
    fs.rmSync(dirOf(id), { recursive: true, force: true });
    db.prepare('DELETE FROM models WHERE id = ?').run(id);
    return { ok: true };
  }

  /**
   * Apply one action of the multi-selection to one model.
   * @param {Record<string, any>} m model
   * @param {Record<string, any>} body { action, folder?, tag? }
   * @returns {void}
   */
  function applyBatchAction(m, body) {
    const id = m.id;
    if (body.action === 'move') db.prepare('UPDATE models SET folder = ?, is_new = 0 WHERE id = ?').run(cleanFolder(body.folder) || null, id);
    else if (body.action === 'tag') {
      db.prepare('UPDATE models SET tags = ? WHERE id = ?').run(cleanTags([...String(m.tags || '').split(','), ...String(body.tag || '').split(',')]), id);
    } else if (body.action === 'untag') {
      const drop = new Set(cleanTags(body.tag).split(','));
      db.prepare('UPDATE models SET tags = ? WHERE id = ?').run(cleanTags(String(m.tags || '').split(',').filter((t) => !drop.has(t.trim().toLowerCase()))), id);
    } else if (body.action === 'seen') db.prepare('UPDATE models SET is_new = 0 WHERE id = ?').run(id);
    else if (body.action === 'delete') remove(id);
    else throw new HttpError(400, 'Unbekannte Aktion');
  }

  /**
   * Multi-selection: move, set/remove tag, mark as viewed, delete.
   * @param {Record<string, any>} body { ids, action, … }
   * @returns {{ ok: true, n: number }} n = models processed
   */
  function batch(body) {
    const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter((x) => Number.isInteger(x) && x > 0).slice(0, MAX_BATCH);
    if (!ids.length) throw new HttpError(400, 'Nichts ausgewählt');
    let n = 0;
    for (const id of ids) {
      const m = row(id);
      if (!m) continue;
      applyBatchAction(m, body);
      n++;
    }
    return { ok: true, n };
  }

  /** Put in the share (print files), open it there in Bambu Studio / Orca and slice. @param {number} id @returns {ReturnType<typeof copyIntoShareNoted>} */
  function share(id) {
    const m = existingModel(id);
    fs.mkdirSync(PRINTFILES_DIR, { recursive: true });
    return copyIntoShareNoted(db, fullOf(m), PRINTFILES_DIR, safeName(m.file));
  }

  /**
   * Copy a file from outside (e.g. a checked guest upload) into the library.
   * @param {string} full
   * @param {string} name
   * @param {{ folder?: string|null, tags?: string, title?: string|null }} [options]
   * @returns {Promise<object>} new model
   */
  async function importFile(full, name, { folder = null, tags = '', title = null } = {}) {
    const file = safeName(name), kind = kindOf(file);
    if (!kind) throw new HttpError(400, 'Keine Modelldatei');
    const id = insertModel({ name: title || nameOf(file), file, kind, tags: cleanTags(tags), folder });
    return finish(id, file, kind, null, full, true);
  }

  /** Path and file name of a model (for queue and print wishes). @param {number} id @returns {{ full: string, file: string }|null} */
  const fileOf = (id) => { const m = row(id); return m ? { full: fullOf(m), file: m.file } : null; };

  return { row, fullOf, publicModel, existingModel, insertModel, list, usage, upload, readTmf, finish, meshFile, save, remove, batch, share, importFile, fileOf };
}
