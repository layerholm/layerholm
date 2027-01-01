// Storage location of the model library and background tasks with progress:
// - Take over: copy files from a folder into the library (subfolders become library folders)
// - Relocate: copy all model folders (1, 2, 3 …) to a new storage location, switch over, delete the old ones
// Only one such task runs at a time; the UI asks for progress through library/job.
import { writeCause } from '../core/write-failure.js';
import fs from 'node:fs';
import { errorText } from '../util/util.js';
import path from 'node:path';
import { walkModels, isInside } from './library-paths.js';
import { cleanFolder } from './library-folders.js';
import { legacyNamesOf } from './library-legacy.js';
import { kindOf, nameOf, MAX_FILE } from './library-models.js';
import { plainError } from '../util/plain-error.js';

/** Reserve that must stay free at the new storage location after the move */
const RELOCATE_RESERVE_BYTES = 200 * 1024 * 1024;
/** when taking over, after this many files briefly let other requests go first */
const IMPORT_YIELD_EVERY = 20;
/** the progress shows at most this many errors */
const ERRORS_SHOWN = 20;
const MB = 1048576;

/**
 * @typedef {{ kind: string, label: string, done: number, total: number, errors: string[], running: boolean, started_at: string,
 *   finished_at?: string, error?: string }} LibraryJob
 */

/** The numbered folders (1, 2, 3 …) of the library. @param {string} dir @returns {string[]} */
function modelDirNames(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && /^\d+$/.test(d.name)).map((d) => d.name);
  } catch { return []; } // folder is missing: nothing to move
}

/** Size of all files of a folder. @param {string} dir @returns {Promise<number>} */
async function folderBytes(dir) {
  let bytes = 0;
  for (const f of await walkModels(dir)) {
    try { bytes += fs.statSync(f.full).size; } catch { /* deleted meanwhile: does not count */ }
  }
  return bytes;
}

/**
 * Check the space before the move; if the free space at the target cannot be determined, the move happens anyway.
 * @param {string} from old storage location
 * @param {string[]} ids model folders
 * @param {string} dst new storage location
 * @returns {Promise<void>}
 */
async function checkRelocateSpace(from, ids, dst) {
  let need = 0;
  for (const id of ids) need += await folderBytes(path.join(from, id));
  let stat;
  try { stat = fs.statfsSync(dst); } catch { return; } // free space unknown (e.g. network drive): do not block
  if (stat.bavail * stat.bsize < need + RELOCATE_RESERVE_BYTES) throw new Error(`Zu wenig Platz am neuen Ort (gebraucht: ${Math.round(need / MB)} MB)`);
}

/**
 * Storage location, take over and relocate.
 * @param {import('./library.js').LibraryContext} ctx
 * @param {{ insertModel: Function, finish: Function }} models
 * @returns {{ jobView: () => object|null, importFolder: (body: Record<string, any>) => object, relocate: (body: Record<string, any>) => object }}
 */
export function createLibraryStorage(ctx, { insertModel, finish }) {
  const { HttpError, safeName, storage, setSetting, APP_DIR, store } = ctx;
  /** @type {LibraryJob|null} */
  let job = null;
  /** Progress of the running or last task (only the last errors). @returns {object|null} */
  const jobView = () => (job ? { ...job, errors: job.errors.slice(-ERRORS_SHOWN) } : null);

  /**
   * Start a task in the background (never two at once); end and errors show in the progress afterwards.
   * @param {string} kind
   * @param {string} label
   * @param {(job: LibraryJob) => Promise<void>} work
   * @returns {object} progress
   */
  function startJob(kind, label, work) {
    if (job && job.running) throw new HttpError(409, `Es läuft schon: ${job.label}`);
    job = { kind, label, done: 0, total: 0, errors: [], running: true, started_at: new Date().toISOString() };
    const current = job;
    work(current).then(() => {
      current.running = false;
      current.finished_at = new Date().toISOString();
      console.log(`Bibliothek: ${current.label} fertig (${current.done}/${current.total}${current.errors.length ? `, ${current.errors.length} Fehler` : ''})`);
    }).catch((e) => {
      current.running = false; current.error = plainError(e.message); current.finished_at = new Date().toISOString();
      console.error(`Bibliothek: ${current.label} –`, errorText(e));
    });
    return jobView();
  }

  /**
   * Copy one file when taking over (a subfolder becomes a library folder under base).
   * @param {import('./library-paths.js').FoundFile} f
   * @param {string} base target folder in the library
   * @returns {Promise<void>}
   */
  async function importOneFile(f, base) {
    const st = fs.statSync(f.full);
    if (st.size > MAX_FILE) throw new Error('größer als 1 GB');
    if (!ctx.canWrite(st.size)) throw new Error('Speicher fast voll');
    const file = safeName(f.name), kind = kindOf(file);
    const id = insertModel({ name: nameOf(file), file, kind, tags: '', folder: [base, f.rel].filter(Boolean).join('/') });
    await finish(id, file, kind, null, f.full, true);
  }

  /**
   * Take over: copy files from a folder into the library, subfolders = folders.
   * @param {Record<string, any>} body { path, folder? }
   * @returns {object} progress
   */
  function importFolder(body) {
    const src = ctx.checkPath(body.path);
    if (isInside(src, store.dir) || isInside(store.dir, src)) throw new HttpError(400, 'Dieser Ordner ist (oder enthält) die Bibliothek selbst');
    const base = cleanFolder(body.folder);
    return startJob('import', `Übernehmen aus ${src}`, async (j) => {
      const files = (await walkModels(src)).filter((f) => kindOf(f.name));
      j.total = files.length;
      for (const f of files) {
        try { await importOneFile(f, base); } catch (e) { j.errors.push(`${f.rel ? `${f.rel}/` : ''}${f.name}: ${plainError(e.message)}`); }
        j.done++;
        if (j.done % IMPORT_YIELD_EVERY === 0) await new Promise((r) => setImmediate(r));
      }
    });
  }

  /** Windows start/uninstall: point installation.json at the new storage location. @param {string} dst @returns {void} */
  function updateInstallationJson(dst) {
    const infoFile = path.join(APP_DIR, 'installation.json');
    try {
      const info = JSON.parse(fs.readFileSync(infoFile, 'utf8').replace(/^﻿/, ''));
      // New key library; the old key (written by versions before R32) goes away, otherwise start-windows.ps1 (old key wins) would read the stale path
      info.library = dst;
      for (const old of legacyNamesOf('json-key', 'library')) delete info[old];
      fs.writeFileSync(infoFile, JSON.stringify(info, null, 2));
    } catch { /* no Windows installation */ }
  }

  /** Adopt a new storage location (setting, environment, storage overview, Windows installation.json). @param {string} dst @returns {void} */
  function switchLibraryDir(dst) {
    store.dir = dst;
    process.env.LIBRARY_DIR = dst;
    setSetting('lib_dir', dst);
    try { storage.setDir && storage.setDir('library', dst); } catch { /* storage overview is display only */ }
    if (APP_DIR) updateInstallationJson(dst);
  }

  /**
   * Relocate: copy all model folders (1, 2, 3 …), check, switch over, delete the old ones.
   * @param {Record<string, any>} body { path }
   * @returns {object} progress
   */
  function relocate(body) {
    const dst = ctx.checkPath(body.path, { write: true });
    if (isInside(dst, store.dir) || isInside(store.dir, dst)) throw new HttpError(400, 'Der neue Ort liegt in der alten Bibliothek (oder umgekehrt)');
    const clash = fs.readdirSync(dst).filter((n) => /^\d+$/.test(n));
    if (clash.length) throw new HttpError(400, `Im Zielordner liegen schon Modell-Ordner (${clash.slice(0, 3).join(', ')} …). Wähle einen leeren Ordner`);
    const from = store.dir;
    return startJob('relocate', `Umziehen nach ${dst}`, async (j) => {
      const ids = modelDirNames(from);
      await checkRelocateSpace(from, ids, dst);
      j.total = ids.length;
      try {
        for (const id of ids) { await fs.promises.cp(path.join(from, id), path.join(dst, id), { recursive: true, errorOnExist: false, force: true }); j.done++; }
      } catch (e) { // the half copy goes (the target had no model folders before), otherwise a second attempt is refused
        for (const id of ids) fs.rmSync(path.join(dst, id), { recursive: true, force: true });
        throw new Error(`Umzug abgebrochen, die Bibliothek bleibt am alten Ort: ${writeCause(e)}`);
      }
      switchLibraryDir(dst);
      // remove old model folders (other files there stay)
      for (const id of ids) fs.rmSync(path.join(from, id), { recursive: true, force: true });
    });
  }

  return { jobView, importFolder, relocate };
}
