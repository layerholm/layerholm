// Linked folders of the model library: the files stay there, Layerholm only reads the folder in
// (again every 10 minutes, the first time 20 s after start): new files are added, changed ones are read again,
// vanished ones drop out of the library.
import fs from 'node:fs';
import { errorText } from '../util/util.js';
import path from 'node:path';
import { walkModels, isInside } from './library-paths.js';
import { cleanFolder } from './library-folders.js';
import { kindOf, nameOf, isTmfKind, MAX_TMF_READ_BYTES } from './library-models.js';
import { mustExist } from '../http/http-error.js';

const MINUTE_MS = 60000;
const SCAN_EVERY_MS = 10 * MINUTE_MS;
const FIRST_SCAN_AFTER_MS = 20000;
/** for this long after the last change a file counts as "may still be copying" */
export const SETTLE_MS = 20000;
/** after this many files (changed or not) briefly let other requests go first */
const YIELD_EVERY = 20;

/** Briefly let other requests go first. @returns {Promise<void>} */
const yieldToEventLoop = () => new Promise((r) => setImmediate(r));

/**
 * Linked folders. Starts the regular read-in when created.
 * @param {import('./library.js').LibraryContext} ctx
 * @param {{ readTmf: (id: number, full: string) => Promise<void> }} models
 * @returns {{ sources: () => object[], addSource: (body: Record<string, any>) => object, removeSource: (id: number) => object,
 *   existingSource: (id: number) => any, scanSource: (id: number) => Promise<void> }}
 */
export function createLibrarySources(ctx, { readTmf }) {
  const { db, HttpError, store: storage, dirOf } = ctx;
  /** Folders that are being read in right now (never twice at the same time) */
  const scanning = new Set();
  const sources = () => db.prepare('SELECT * FROM lib_sources ORDER BY id').all();
  /** Record an error with the folder. @param {number} id @param {string} message @returns {void} */
  const markSourceError = (id, message) => {
    db.prepare('UPDATE lib_sources SET last_error = ?, last_scan = ? WHERE id = ?').run(message, new Date().toISOString(), id);
  };
  /** Remove a model together with its cache folder (the file in the linked folder stays). @param {number} modelId @returns {void} */
  const dropModel = (modelId) => {
    fs.rmSync(dirOf(modelId), { recursive: true, force: true });
    db.prepare('DELETE FROM models WHERE id = ?').run(modelId);
  };

  /**
   * Link a folder (it must contain neither the library nor another linked folder) and read it in right away.
   * @param {Record<string, any>} body { path, folder? }
   * @returns {object}
   */
  function addSource(body) {
    const p = ctx.checkPath(body.path);
    if (isInside(p, storage.dir) || isInside(storage.dir, p)) throw new HttpError(400, 'Dieser Ordner ist (oder enthält) die Bibliothek selbst');
    for (const s of sources()) if (isInside(p, s.path) || isInside(s.path, p)) throw new HttpError(400, `Überschneidet sich mit dem schon verknüpften Ordner ${s.path}`);
    const id = Number(db.prepare('INSERT INTO lib_sources (path, folder) VALUES (?, ?)').run(p, cleanFolder(body.folder) || null).lastInsertRowid);
    scanSource(id).catch((e) => console.error('Bibliothek (verknüpft):', errorText(e)));
    return { ok: true, id, sources: sources() };
  }

  /** Remove the link: its models disappear from the library, the files stay in the folder. @param {number} id @returns {object} */
  function removeSource(id) {
    const s = existingSource(id);
    for (const m of db.prepare('SELECT id FROM models WHERE src_id = ?').all(id)) dropModel(m.id);
    db.prepare('DELETE FROM lib_sources WHERE id = ?').run(id);
    return { ok: true, sources: sources() };
  }

  /**
   * Changed file: discard the cache, remember size and time (dimensions are determined again).
   * @param {number} modelId
   * @param {fs.Stats} stat
   * @returns {void}
   */
  function refreshChangedModel(modelId, stat) {
    fs.rmSync(path.join(dirOf(modelId), 'netz.bin'), { force: true });
    db.prepare('UPDATE models SET size = ?, ext_mtime = ?, tris = NULL, bbox = NULL WHERE id = ?').run(stat.size, stat.mtimeMs, modelId);
  }

  /**
   * Enter or refresh one file of a linked folder.
   * @param {Record<string, any>} source linked folder
   * @param {import('./library-paths.js').FoundFile} file
   * @param {Record<string, any>|undefined} existing previous model for this file
   * @returns {Promise<boolean>} false = nothing (yet) to do
   */
  async function syncSourceFile(source, file, existing) {
    let stat;
    try { stat = await fs.promises.stat(file.full); } catch { return false; /* gone meanwhile, clean up on the next pass */ }
    if (existing && existing.size === stat.size && existing.ext_mtime === stat.mtimeMs) return false;
    if (!existing && Math.abs(Date.now() - stat.mtimeMs) < SETTLE_MS) return false; // may still be copying
    const kind = kindOf(file.name);
    let modelId;
    if (existing) {
      modelId = existing.id;
      refreshChangedModel(modelId, stat);
    } else {
      const folder = cleanFolder([source.folder, file.rel].filter(Boolean).join('/')) || null;
      modelId = Number(db.prepare('INSERT INTO models (name, file, kind, tags, folder, ext_path, src_id, ext_mtime, size) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(nameOf(file.name), file.name, kind, '', folder, file.full, source.id, stat.mtimeMs, stat.size).lastInsertRowid);
    }
    if (isTmfKind(kind) && stat.size < MAX_TMF_READ_BYTES) await readTmf(modelId, file.full);
    return true;
  }

  /**
   * Compare the folder with the library: enter new/changed files, remove vanished ones.
   * @param {Record<string, any>} source
   * @returns {Promise<void>}
   */
  async function syncSource(source) {
    const files = (await walkModels(source.path)).filter((f) => kindOf(f.name));
    const known = new Map(db.prepare('SELECT id, ext_path, size, ext_mtime FROM models WHERE src_id = ?').all(source.id).map((r) => [r.ext_path, r]));
    const seen = new Set();
    let looked = 0;
    for (const file of files) {
      seen.add(file.full);
      // Leave room after every YIELD_EVERY files, counting all of them, also unchanged ones: otherwise with ten thousand
      // unchanged files all requests would stall at once every 10 minutes
      if (++looked % YIELD_EVERY === 0) await yieldToEventLoop();
      await syncSourceFile(source, file, known.get(file.full));
    }
    for (const [fullPath, model] of known) if (!seen.has(fullPath)) dropModel(model.id);
    db.prepare('UPDATE lib_sources SET files = ?, last_scan = ?, last_error = NULL WHERE id = ?').run(files.length, new Date().toISOString(), source.id);
  }

  /** Read in a linked folder (never twice at the same time); errors are stored with the folder afterwards. @param {number} id @returns {Promise<void>} */
  async function scanSource(id) {
    const source = db.prepare('SELECT * FROM lib_sources WHERE id = ?').get(id);
    if (!source || scanning.has(id)) return;
    scanning.add(id);
    try {
      // asynchronous: an unreachable network drive can take long before the error message
      try { await fs.promises.readdir(source.path); } catch (e) { markSourceError(id, `nicht erreichbar: ${e.message}`); return; }
      await syncSource(source);
    } catch (e) {
      markSourceError(id, e.message);
    } finally { scanning.delete(id); }
  }

  /** Read in all linked folders (only when the library is on). @returns {void} */
  function scanAllSources() {
    if (!ctx.libraryOn()) return;
    // scanSource stores errors itself with the folder (last_error), nothing left to do here
    for (const s of sources()) scanSource(s.id).catch(() => { /* already recorded with the folder */ });
  }
  setInterval(scanAllSources, SCAN_EVERY_MS).unref();
  setTimeout(scanAllSources, FIRST_SCAN_AFTER_MS).unref();

  /**
   * The linked folder with this number.
   * @param {number} id
   * @returns {any}
   * @throws {HttpError} 404 if unknown
   */
  function existingSource(id) {
    return mustExist(db.prepare('SELECT * FROM lib_sources WHERE id = ?').get(id), 'Nicht gefunden');
  }

  return { sources, addSource, removeSource, scanSource, existingSource };
}
