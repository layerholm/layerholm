// Inbox folders of the model library: files that someone puts into the network-drive folder "Bibliothek" or loosely into the
// library folder are taken over (moved); subfolders become folders in the library.
// What cannot be taken over is renamed to "….fehler" so it does not fail again on every pass.
import { REJECTED_SUFFIX } from '../util/user-file-names.js';
import fs from 'node:fs';
import { errorText } from '../util/util.js';
import path from 'node:path';
import { walkModels } from './library-paths.js';
import { kindOf, nameOf, MAX_FILE } from './library-models.js';
import { SETTLE_MS } from './library-sources.js';
import { inboxFolderMode } from '../printing/queue.js';

/** look every 10 s (only reads directories, costs almost nothing); a file is in after about 10-20 s */
const POLL_EVERY_MS = 10000;
const INBOX_MAX_FILES = 5000;

/**
 * Inbox folders. Starts the regular scan when created.
 * @param {import('./library.js').LibraryContext} ctx
 * @param {{ insertModel: Function, finish: Function }} models
 * @returns {{ INBOX: string }}
 */
export function createLibraryInbox(ctx, { insertModel, finish }) {
  const { SHARE_DIR, safeName, store: storage } = ctx;
  const INBOX = path.join(SHARE_DIR, 'Bibliothek');
  let busy = false;
  /** file → size at the last pass */
  const seenSize = new Map();

  /**
   * Files in both inboxes. In the library folder itself the numbered folders belong to the app and are skipped.
   * @returns {Promise<Array<import('./library-paths.js').FoundFile & { root: string, isLib: boolean }>>}
   */
  async function inboxFiles() {
    const files = [];
    /** @type {Array<[string, boolean]>} */
    const roots = [[INBOX, false], [storage.dir, true]];
    for (const [root, isLib] of roots) {
      for (const f of await walkModels(root, isLib ? (n) => /^\d+$/.test(n) : null, INBOX_MAX_FILES)) files.push({ ...f, root, isLib });
    }
    return files;
  }

  /**
   * Fully copied? Only when the file is 20 s old AND its size stayed the same since the last pass,
   * because Explorer keeps the old modification date when copying, so the age alone is not enough.
   * @param {{ full: string }} file
   * @param {fs.Stats} stat
   * @returns {boolean}
   */
  function isSettled(file, stat) {
    if (!stat.isFile() || Math.abs(Date.now() - stat.mtimeMs) < SETTLE_MS) return false; // may still be copying
    const previousSize = seenSize.get(file.full);
    seenSize.set(file.full, stat.size);
    if (previousSize !== stat.size) return false;
    seenSize.delete(file.full);
    return true;
  }

  /**
   * Take over one file from the inbox folder. It throws on errors (the file then becomes "….fehler");
   * if only space is missing, it stays and is taken over later.
   * @param {import('./library-paths.js').FoundFile & { isLib: boolean }} file
   * @param {string} relPath for the message
   * @returns {Promise<void>}
   */
  async function takeInboxFile(file, relPath) {
    const stat = fs.statSync(file.full);
    if (!isSettled(file, stat)) return;
    const name = safeName(file.name);
    const kind = kindOf(name);
    if (!kind) throw new Error('keine Modelldatei (STL, 3MF, OBJ, STEP, SCAD, F3D)');
    if (stat.size > MAX_FILE) throw new Error('größer als 1 GB');
    if (!ctx.canWrite(stat.size)) return;
    const id = insertModel({ name: nameOf(name), file: name, kind, tags: '', folder: file.rel });
    const model = await finish(id, name, kind, null, file.full);
    console.log(`Bibliothek: ${relPath} aus ${file.isLib ? 'dem Bibliotheksordner' : 'dem Netzlaufwerk'} übernommen (${model.name})`);
  }

  /**
   * Process one file of the inbox folder; if that fails, it becomes "….fehler".
   * @param {import('./library-paths.js').FoundFile & { isLib: boolean }} file
   * @returns {Promise<void>}
   */
  async function processInboxFile(file) {
    if (file.name.startsWith('.') || file.name.toLowerCase().endsWith(REJECTED_SUFFIX)) return;
    if (file.isLib && !kindOf(file.name)) return; // leave foreign files in the library folder alone
    const relPath = file.rel ? `${file.rel}/${file.name}` : file.name;
    try {
      await takeInboxFile(file, relPath);
    } catch (e) {
      console.log('Bibliothek (Ordner):', relPath, errorText(e));
      try { fs.renameSync(file.full, `${file.full}${REJECTED_SUFFIX}`); } catch { /* ignore: next pass tries again */ }
    }
  }

  /** One pass over both inboxes (never two at the same time, only when the library is on). @returns {Promise<void>} */
  async function inboxTick() {
    if (busy || !ctx.libraryOn()) return;
    busy = true;
    try {
      const mode = inboxFolderMode(process.env); // open for the share, only app and group with PRINTFILES_PRIVATE=1
      try { fs.mkdirSync(INBOX, { recursive: true, mode }); fs.chmodSync(INBOX, mode); } catch { /* rights do not matter, the folder just has to exist */ }
      for (const file of await inboxFiles()) await processInboxFile(file);
    } finally { busy = false; }
  }
  setInterval(() => { inboxTick().catch((e) => console.log('Bibliothek (Ordner):', errorText(e))); }, POLL_EVERY_MS).unref();

  return { INBOX };
}
