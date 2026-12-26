// Folders of the model library: paths like "Workshop/Project X/Parts", any depth. Folders with models follow
// from the models (column folder); empty folders are remembered by the setting lib_folders.

import { cutText } from '../../shared/cut-text.js';
/** maximum length of a folder name (one path part) */
const MAX_SEGMENT = 60;
const MAX_DEPTH = 15;
const MAX_PATH = 500;

/** Clean one path part: drop control characters and characters not allowed in file names, collapse whitespace, shorten. @param {unknown} s @returns {string} */
const cleanSegment = (s) => cutText(String(s || '').replace(/[\u0000-\u001f<>:"|?*]/g, ' ').replace(/\s+/g, ' ').trim(), MAX_SEGMENT);

/**
 * Clean a folder path (\ or / as separator, no "." or "..", at most 15 levels).
 * @param {unknown} s
 * @returns {string} '' = no folder
 */
export const cleanFolder = (s) => cutText(String(s || '').split(/[/\\]+/).map(cleanSegment).filter((x) => x && x !== '.' && x !== '..')
  .slice(0, MAX_DEPTH).join('/'), MAX_PATH);

/** Parent folder ('' = top level). @param {string} p @returns {string} */
const parentOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** Is folder f inside p (or equal to p)? @param {string|null} f @param {string} p @returns {boolean} */
const inFolder = (f, p) => f === p || String(f || '').startsWith(`${p}/`);

/**
 * Folders of the library: overview and create/rename/dissolve.
 * @param {import('./library.js').LibraryContext} ctx
 * @returns {{ folders: () => { name: string, n: number, total: number }[], folderAction: (body: Record<string, any>) => object }}
 */
export function createLibraryFolder({ db, HttpError, setting, setSetting }) {
  /** Remembered empty folders. @returns {string[]} */
  const emptyFolders = () => {
    const stored = setting('lib_folders');
    return Array.isArray(stored) ? stored.map(cleanFolder).filter(Boolean) : [];
  };

  /** All folders including parents; n = models directly inside, total = including subfolders. @returns {{ name: string, n: number, total: number }[]} */
  function folders() {
    const direct = new Map(db.prepare("SELECT folder, COUNT(*) AS n FROM models WHERE folder IS NOT NULL AND folder <> '' GROUP BY folder").all()
      .map((r) => [r.folder, r.n]));
    const all = new Set();
    for (const p of [...direct.keys(), ...emptyFolders()]) {
      for (let q = p; q; q = parentOf(q)) all.add(q);
    }
    const totalOf = (name) => [...direct.entries()].reduce((s, [f, n]) => s + (inFolder(f, name) ? n : 0), 0);
    return [...all].map((name) => ({ name, n: direct.get(name) || 0, total: totalOf(name) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
  }

  /**
   * Models in folders (without those that have no folder).
   * @returns {any[]} rows { id, folder }
   */
  const modelsWithFolder = () => db.prepare("SELECT id, folder FROM models WHERE folder IS NOT NULL AND folder <> ''").all();

  /** Rewrite all models of a folder (including subfolders) to a new folder prefix. @param {string} from @param {string} to @returns {void} */
  function renamePrefix(from, to) {
    for (const r of modelsWithFolder()) {
      if (!inFolder(r.folder, from)) continue;
      db.prepare('UPDATE models SET folder = ? WHERE id = ?').run(to ? to + r.folder.slice(from.length) : (r.folder.slice(from.length + 1) || null), r.id);
    }
  }

  /**
   * Create an empty folder (is remembered in lib_folders).
   * @param {Record<string, any>} body { name, parent? }
   * @param {string[]} savedFolders
   * @returns {object}
   */
  function createFolder(body, savedFolders) {
    const folder = cleanFolder(body.parent ? `${body.parent}/${body.name}` : body.name);
    if (!folder) throw new HttpError(400, 'Name fehlt');
    if (!savedFolders.includes(folder)) savedFolders.push(folder);
    setSetting('lib_folders', [...new Set(savedFolders)]);
    return { ok: true, folder, folders: folders() };
  }

  /**
   * Rename a folder (only the last path part); models and subfolders follow.
   * @param {string} from
   * @param {unknown} newName
   * @param {string[]} savedFolders
   * @returns {object}
   */
  function renameFolder(from, newName, savedFolders) {
    if (/[/\\]/.test(String(newName || ''))) throw new HttpError(400, 'Ein Ordnername darf keinen Schrägstrich enthalten. Nimm zum Beispiel einen Bindestrich.');
    const leaf = cleanSegment(newName);
    if (!leaf) throw new HttpError(400, 'Name fehlt');
    const to = parentOf(from) ? `${parentOf(from)}/${leaf}` : leaf;
    renamePrefix(from, to);
    const renamed = savedFolders.map((x) => (inFolder(x, from) ? to + x.slice(from.length) : x));
    setSetting('lib_folders', [...new Set(renamed)]);
    return { ok: true, folder: to, folders: folders() };
  }

  /**
   * Dissolve a folder: models (also from subfolders) move to the parent folder, nothing is deleted.
   * @param {string} from
   * @param {string[]} savedFolders
   * @returns {object}
   */
  function deleteFolder(from, savedFolders) {
    const up = parentOf(from);
    for (const r of modelsWithFolder()) {
      if (inFolder(r.folder, from)) db.prepare('UPDATE models SET folder = ? WHERE id = ?').run(up || null, r.id);
    }
    setSetting('lib_folders', savedFolders.filter((x) => !inFolder(x, from)));
    return { ok: true, folder: up, folders: folders() };
  }

  /**
   * Create, rename or dissolve a folder.
   * @param {Record<string, any>} body { action: 'create'|'rename'|'delete', from, name, parent }
   * @returns {object}
   */
  function folderAction(body) {
    const savedFolders = emptyFolders();
    if (body.action === 'create') return createFolder(body, savedFolders);
    const from = cleanFolder(body.from);
    if (!from) throw new HttpError(400, 'Ordner fehlt');
    if (body.action === 'rename') return renameFolder(from, body.name, savedFolders);
    if (body.action === 'delete') return deleteFolder(from, savedFolders);
    throw new HttpError(400, 'Unbekannte Aktion');
  }

  return { folders, folderAction };
}
